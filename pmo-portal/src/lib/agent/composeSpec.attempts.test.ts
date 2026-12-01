/**
 * AC-AIO-007 (compose side) — composeSpec surfaces its transport attempts (#1532 S1 retry
 * observability, spec posthog-ai-retries-cost.spec.md FR-AIO-004).
 *
 * Vitest against the shipped composeSpec (same import pattern as composeSpec.test.ts):
 * the real compile loop, the ModelClient mocked. No live LLM calls in CI.
 */
import { it, expect, vi } from 'vitest';
import { composeSpec, ComposeSpecError } from '../../../../supabase/functions/compose-view/composeSpec';
import type { ComposeSpecDeps } from '../../../../supabase/functions/compose-view/composeSpec';
import type { ModelAttempt, ModelResponse } from '../../../../supabase/functions/compose-view/../_shared/modelClient';
import type { CompositionSpec } from '../viewspec/types';

const VALID_SPEC: CompositionSpec = {
  version: 1,
  panels: [
    {
      id: 'p1',
      primitive: 'KPITile',
      querySpec: {
        entity: 'projects',
        select: ['id'],
        aggregate: { fn: 'count', column: 'id', alias: 'count' },
      },
    },
  ],
};

/** Invalid spec: unknown entity → UNKNOWN_ENTITY from compileCompositionSpec (triggers repair). */
const INVALID_SPEC: CompositionSpec = {
  version: 1,
  panels: [
    { id: 'p2', primitive: 'KPITile', querySpec: { entity: 'secret_salaries' as never, select: ['id'] } },
  ],
};

const toolCallResponse = (spec: CompositionSpec, opts: { usage?: ModelResponse['usage']; attempts?: ModelAttempt[] } = {}): ModelResponse => ({
  finish_reason: 'tool_calls',
  message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'compose_view', arguments: JSON.stringify(spec) } }] },
  usage: opts.usage ?? { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  model: 'test/model',
  ...(opts.attempts ? { attempts: opts.attempts } : {}),
});

const DEPS = (client: ComposeSpecDeps['modelClient']): ComposeSpecDeps => ({ modelClient: client, userId: 'user-1', model: 'test/model' });

it('AC-AIO-007 a compose whose model call retried returns the failed attempts for the handler to emit', async () => {
  // The transport client retries internally: the first RESPONSE arrives carrying its failed
  // attempts, then compile rejects the spec once and the repair call succeeds cleanly.
  const create = vi.fn()
    .mockResolvedValueOnce(toolCallResponse(INVALID_SPEC, {
      attempts: [{ ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 410 }],
    }))
    .mockResolvedValueOnce(toolCallResponse(VALID_SPEC));
  const result = await composeSpec('show projects', 'org-1', DEPS({ create }));
  expect(result.repairAttempts).toBe(1);
  expect(result.attempts).toHaveLength(1);
  expect(result.attempts?.[0]).toMatchObject({ errorCode: 'RATE_LIMITED', httpStatus: 429 });
});

it('AC-AIO-007 a clean compose returns no attempts property at all (absent, never [])', async () => {
  const create = vi.fn().mockResolvedValue(toolCallResponse(VALID_SPEC));
  const result = await composeSpec('show projects', 'org-1', DEPS({ create }));
  expect(result.attempts).toBeUndefined();
});

it('AC-AIO-007 a compose that exhausted repair carries repairAttempts = 2 and the transport attempts on the error', async () => {
  const create = vi.fn().mockResolvedValue(toolCallResponse(INVALID_SPEC));
  let err: ComposeSpecError;
  try {
    await composeSpec('show projects', 'org-1', DEPS({ create }));
    throw new Error('composeSpec should have rejected');
  } catch (e) {
    err = e as ComposeSpecError;
  }
  expect(err).toBeInstanceOf(ComposeSpecError);
  expect(err.code).toBe('REPAIR_EXHAUSTED');
  expect(err.repairAttempts).toBe(2); // the repair budget (MAX_REPAIR_ATTEMPTS) is fully consumed
  expect(err.attempts).toBeUndefined(); // no transport failures — repairs are not transport attempts
});

it('AC-AIO-007 an upstream model failure surfaces the thrown attempts on the ComposeSpecError', async () => {
  const attempts: ModelAttempt[] = [
    { ok: false, errorCode: 'NETWORK', latencyMs: 200 },
    { ok: false, errorCode: 'NETWORK', latencyMs: 300 },
  ];
  const create = vi.fn().mockRejectedValue(Object.assign(new Error('OpenRouter request failed'), { attempts }));
  let err: ComposeSpecError;
  try {
    await composeSpec('show projects', 'org-1', DEPS({ create }));
    throw new Error('composeSpec should have rejected');
  } catch (e) {
    err = e as ComposeSpecError;
  }
  expect(err).toBeInstanceOf(ComposeSpecError);
  expect(err.code).toBe('UPSTREAM_ERROR');
  expect(err.attempts).toEqual(attempts);
  expect(err.transportExhausted).toBe(true); // the failing call burned its own retry budget
});

it('AC-AIO-007 a later non-transport failure keeps the earlier call\'s failed attempts (FR-AIO-004)', async () => {
  // Call #1 retried on 429 and returned an invalid spec; the repair call then failed without any
  // transport attempt (malformed payload). Call #1's wasted attempt must still be surfaced.
  const create = vi.fn()
    .mockResolvedValueOnce(toolCallResponse(INVALID_SPEC, {
      attempts: [{ ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 350 }],
    }))
    .mockRejectedValueOnce(new Error('Model did not return a compose_view tool call'));
  let err: ComposeSpecError;
  try {
    await composeSpec('show projects', 'org-1', DEPS({ create }));
    throw new Error('composeSpec should have rejected');
  } catch (e) {
    err = e as ComposeSpecError;
  }
  expect(err.code).toBe('UPSTREAM_ERROR');
  expect(err.attempts).toEqual([{ ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 350 }]);
  // The terminal failure was NOT a transport failure: the handler still owes a terminal event.
  expect(err.transportExhausted).toBe(false);
});

it('AC-AIO-007 a repair call that burns its retry budget carries both calls\' attempts', async () => {
  const first: ModelAttempt[] = [{ ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 100 }];
  const second: ModelAttempt[] = [
    { ok: false, errorCode: 'UPSTREAM_ERROR', httpStatus: 503, latencyMs: 200 },
    { ok: false, errorCode: 'UPSTREAM_ERROR', httpStatus: 503, latencyMs: 210 },
    { ok: false, errorCode: 'UPSTREAM_ERROR', httpStatus: 503, latencyMs: 220 },
  ];
  const create = vi.fn()
    .mockResolvedValueOnce(toolCallResponse(INVALID_SPEC, { attempts: first }))
    .mockRejectedValueOnce(Object.assign(new Error('OpenRouter request failed: 503'), { attempts: second }));
  let err: ComposeSpecError;
  try {
    await composeSpec('show projects', 'org-1', DEPS({ create }));
    throw new Error('composeSpec should have rejected');
  } catch (e) {
    err = e as ComposeSpecError;
  }
  expect(err.attempts).toEqual([...first, ...second]);
  expect(err.transportExhausted).toBe(true);
});

it('AC-AIO-005 a null total_cost from the provider is not a reported price', async () => {
  const create = vi.fn().mockResolvedValue(toolCallResponse(VALID_SPEC, {
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, total_cost: null as unknown as number },
  }));
  const result = await composeSpec('show projects', 'org-1', DEPS({ create }));
  expect(result.providerCost).toBeUndefined();
});
