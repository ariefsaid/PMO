import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1.0.0';
import { emitAiAttemptFailures, emitAiGeneration } from './posthogAi.ts';
import { sanitizeServerProps, SERVER_EVENT_ALLOWLIST } from './posthogServer.ts';

/**
 * AC-AIO-005 / AC-AIO-006 — the $ai_generation allowlist and the cost rule (#1532 S1,
 * spec posthog-ai-retries-cost.spec.md). `emitAiGeneration` is the shipped emitter: with a
 * project key set and fetch mocked, the captured request body IS the wire payload (already
 * sanitized — unknown keys never reach it). Strict-mode throwing is asserted through
 * `sanitizeServerProps` directly.
 */

const base = {
  traceId: 'run-1', spanId: 'span-1', model: 'deepseek/deepseek-v4.1-flash-1017',
  inputTokens: 10, outputTokens: 5, latencySeconds: 0.5,
  isError: false, httpStatus: 200, action: 'chat' as const, orgId: 'org-1',
};

/** Runs the shipped emitter once and returns the sanitized wire properties. */
function wireProps(p: Partial<Parameters<typeof emitAiGeneration>[1]>): Record<string, unknown> {
  let captured: Record<string, unknown> = {};
  const originalFetch = globalThis.fetch;
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_test');
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    captured = JSON.parse(String(init.body)).properties as Record<string, unknown>;
    return { ok: true } as Response;
  }) as never;
  try {
    void emitAiGeneration('agent-chat', { ...base, ...p } as Parameters<typeof emitAiGeneration>[1]);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('POSTHOG_PROJECT_KEY');
  }
  return captured;
}

Deno.test('AC-AIO-005 usage without a provider cost omits $ai_total_cost_usd entirely (never 0)', () => {
  const props = wireProps({ costUsd: undefined });
  assertEquals('$ai_total_cost_usd' in props, false);
  assertEquals('$ai_cost_passthrough' in props, false);
  assertEquals(props.$ai_input_tokens, 10);
  assertEquals(props.$ai_output_tokens, 5);
});

Deno.test('AC-AIO-005 a provider-reported cost is kept and marked as passthrough', () => {
  const props = wireProps({ costUsd: 0.0021, costPassthrough: true });
  assertEquals(props.$ai_total_cost_usd, 0.0021);
  assertEquals(props.$ai_cost_passthrough, true);
});

Deno.test('AC-AIO-005 an explicitly reported zero cost stays zero (a real price, not a missing one)', () => {
  const props = wireProps({ costUsd: 0, costPassthrough: true });
  assertEquals(props.$ai_total_cost_usd, 0);
  assertEquals(props.$ai_cost_passthrough, true);
});

Deno.test('AC-AIO-006 attempt / repair_attempts / $ai_cost_passthrough are allowlisted on $ai_generation', () => {
  const allow = SERVER_EVENT_ALLOWLIST.$ai_generation;
  for (const key of ['attempt', 'repair_attempts', '$ai_cost_passthrough']) assert(allow.has(key), key);
  const props = wireProps({ costUsd: undefined, attempt: 3, repairAttempts: 2 });
  assertEquals(props.attempt, 3);
  assertEquals(props.repair_attempts, 2);
  const retryEvent = wireProps({ costUsd: undefined, isError: true, httpStatus: 429, errorCode: 'RATE_LIMITED', attempt: 1, inputTokens: 0, outputTokens: 0 });
  assertEquals(retryEvent.$ai_is_error, true);
  assertEquals(retryEvent.$ai_http_status, 429);
  assertEquals(retryEvent.error_code, 'RATE_LIMITED');
  assertEquals('$ai_total_cost_usd' in retryEvent, false);
});

Deno.test('AC-AIO-006 an unknown key is dropped in production mode and thrown in strict (test) mode', () => {
  const smuggled = { $ai_trace_id: 'run-1', prompt_text: 'SECRET CONTENT' };
  const safe = sanitizeServerProps('$ai_generation', smuggled, false);
  assertEquals('prompt_text' in safe, false);
  assertThrows(() => sanitizeServerProps('$ai_generation', smuggled, true), Error, 'prompt_text');
});

Deno.test('AC-AIO-006 the new keys are NOT allowlisted on the other AI events', () => {
  for (const event of ['$ai_span', '$ai_trace', 'ai_eval'] as const) {
    const allow = SERVER_EVENT_ALLOWLIST[event];
    for (const key of ['attempt', 'repair_attempts', '$ai_cost_passthrough']) {
      assertEquals(allow.has(key), false, `${event} should not carry ${key}`);
    }
  }
});

Deno.test('AC-AIO-001/002 per-attempt error generations share the run trace, ordinals 1..N, textless, status omitted when none', async () => {
  const captured: Record<string, unknown>[] = [];
  const originalFetch = globalThis.fetch;
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_test');
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    captured.push(JSON.parse(String(init.body)).properties as Record<string, unknown>);
    return { ok: true } as Response;
  }) as never;
  try {
    await emitAiAttemptFailures('agent-chat', {
      traceId: 'run-1', model: 'deepseek/deepseek-v4.1-flash-1017', action: 'chat', orgId: 'org-1',
    }, [
      { ok: false, errorCode: 'NETWORK', latencyMs: 100 },
      { ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 200 },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    Deno.env.delete('POSTHOG_PROJECT_KEY');
  }
  assertEquals(captured.length, 2);
  assertEquals(captured.map((p) => p.attempt), [1, 2]);
  assertEquals(captured.map((p) => p.error_code), ['NETWORK', 'RATE_LIMITED']);
  assertEquals('$ai_http_status' in captured[0], false);
  assertEquals(captured[1].$ai_http_status, 429);
  for (const p of captured) {
    assertEquals(p.$ai_trace_id, 'run-1');
    assertEquals(p.$ai_is_error, true);
    assertEquals(p.$ai_latency, p.attempt === 1 ? 0.1 : 0.2);
    for (const absent of ['$ai_input', '$ai_output_choices', '$ai_input_tokens', '$ai_output_tokens', '$ai_total_cost_usd']) {
      assertEquals(absent in p, false, absent);
    }
  }
});
