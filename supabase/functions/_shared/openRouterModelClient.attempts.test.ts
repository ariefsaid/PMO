import { assert, assertEquals } from 'jsr:@std/assert@1.0.0';
import { ModelTransportError, OpenRouterModelClient } from './openRouterModelClient.ts';
import type { ModelAttempt } from './modelClient.ts';

/**
 * AC-AIO-004 — the transport seam records every failed attempt (#1532 S1 retry observability,
 * spec posthog-ai-retries-cost.spec.md). Real shipped client, `globalThis.fetch` mocked
 * (check-edge-fn-test-binding pattern); `retryBaseDelayMs: 0` so retries don't slow the test.
 */

interface Recorded { init: RequestInit }
const okBody = (model = 'test/model') =>
  ({ model, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });

/** Runs one client.create against a scripted fetch; returns the result or thrown error + fetch log. */
async function run(script: Array<{ status?: number; throw?: boolean; body?: unknown }>) {
  const calls: Recorded[] = [];
  const originalFetch = globalThis.fetch;
  let step = 0;
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    calls.push({ init });
    const s = script[Math.min(step, script.length - 1)];
    step++;
    if (s.throw) throw new TypeError('connection refused');
    return new Response(typeof s.body === 'string' ? s.body : JSON.stringify(s.body ?? okBody()), { status: s.status ?? 200 });
  }) as never;
  try {
    const client = new OpenRouterModelClient({ apiKey: 'sk-test', fallbackModels: [], retryBaseDelayMs: 0 });
    const result = await client.create({ model: 'test/model', max_tokens: 8, messages: [{ role: 'user', content: 'q' }] });
    return { result, error: undefined as ModelTransportError | undefined, calls };
  } catch (err) {
    return { result: undefined, error: err as ModelTransportError, calls };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test('AC-AIO-004 a clean first-try call carries no attempts property', async () => {
  const { result, error } = await run([{ status: 200 }]);
  assert(!error);
  assertEquals(result!.attempts, undefined);
});

Deno.test('AC-AIO-004 a 429 then success records RATE_LIMITED and the final attempt ordinal is derivable', async () => {
  const { result, error } = await run([{ status: 429, body: 'rate limited' }, { status: 200 }]);
  assert(!error);
  const attempts: ModelAttempt[] = result!.attempts ?? [];
  assertEquals(attempts.length, 1);
  assertEquals(attempts[0].ok, false);
  assertEquals(attempts[0].errorCode, 'RATE_LIMITED');
  assertEquals(attempts[0].httpStatus, 429);
  assertEquals(typeof attempts[0].latencyMs, 'number');
});

Deno.test('AC-AIO-004 a 5xx then success records UPSTREAM_ERROR with the status', async () => {
  const { result, error } = await run([{ status: 503, body: 'nope' }, { status: 502, body: 'nope' }, { status: 200 }]);
  assert(!error);
  const attempts: ModelAttempt[] = result!.attempts ?? [];
  assertEquals(attempts.map((a) => [a.errorCode, a.httpStatus]), [['UPSTREAM_ERROR', 503], ['UPSTREAM_ERROR', 502]]);
});

Deno.test('AC-AIO-004 a network failure then success records NETWORK with no status', async () => {
  const { result, error } = await run([{ throw: true }, { status: 200 }]);
  assert(!error);
  const attempts: ModelAttempt[] = result!.attempts ?? [];
  assertEquals(attempts.length, 1);
  assertEquals(attempts[0].errorCode, 'NETWORK');
  assertEquals(attempts[0].httpStatus, undefined);
});

Deno.test('AC-AIO-004 every attempt failing throws ModelTransportError carrying the per-attempt record', async () => {
  const { error, calls } = await run([{ status: 429 }, { status: 500 }, { status: 503 }]);
  assert(error instanceof ModelTransportError);
  // Message unchanged: callers scrub/log the same text as before (behaviour preserved).
  assertEquals(error.message, 'OpenRouter request failed: 503');
  assertEquals(error.attempts.length, 3);
  assertEquals(error.attempts.map((a) => a.errorCode), ['RATE_LIMITED', 'UPSTREAM_ERROR', 'UPSTREAM_ERROR']);
  assertEquals(error.attempts[2].httpStatus, 503);
  assertEquals(calls.length, 3);
});

Deno.test('AC-AIO-004 a terminal non-transient status throws carrying that one attempt', async () => {
  const { error, calls } = await run([{ status: 401, body: 'bad key' }]);
  assert(error instanceof ModelTransportError);
  assertEquals(error.message, 'OpenRouter request failed: 401');
  assertEquals(error.attempts.length, 1);
  assertEquals(error.attempts[0].httpStatus, 401);
  assertEquals(error.attempts[0].errorCode, 'UPSTREAM_ERROR');
  assertEquals(calls.length, 1);
});

Deno.test('AC-AIO-004 repeated network failures burn the retry budget as NETWORK attempts', async () => {
  const { error, calls } = await run([{ throw: true }]);
  // The plain fetch failure is transient: 3 attempts, all recorded, then ModelTransportError.
  assert(error instanceof ModelTransportError);
  assertEquals(error.message, 'OpenRouter request failed');
  assertEquals(error.attempts.length, 3);
  assertEquals(error.attempts.every((a) => a.errorCode === 'NETWORK' && a.httpStatus === undefined), true);
  assertEquals(calls.length, 3);
});

Deno.test('AC-AIO-005 a JSON null usage.cost is not a reported price: total_cost stays absent', async () => {
  const body = {
    model: 'test/model',
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: null },
  };
  const { result, error } = await run([{ status: 200, body }]);
  assert(!error);
  assertEquals(result!.usage!.total_cost, undefined);
  assertEquals('total_cost' in result!.usage!, false);
});
