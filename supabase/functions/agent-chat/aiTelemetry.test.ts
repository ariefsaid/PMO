import { assert, assertEquals } from 'jsr:@std/assert@1.0.0';
import { createAiRunTelemetry } from './aiTelemetry.ts';
import { CATALOG } from './catalog/catalog.generated.ts';

type Sent = { event: string; properties: Record<string, unknown> };

/** Run one scripted telemetry session with PostHog stubbed; returns every event sent. */
async function session(toolMode: string | undefined, script: (ai: ReturnType<typeof createAiRunTelemetry>) => void): Promise<Sent[]> {
  const sent: Sent[] = [];
  const registered: Promise<unknown>[] = [];
  const originalFetch = globalThis.fetch;
  (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => registered.push(p) };
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_test');
  globalThis.fetch = (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return { ok: true } as Response; }) as never;
  try {
    const ai = createAiRunTelemetry({
      runId: 'run-1', action: 'chat', userId: 'user-1', modelClient: { create: async () => { throw new Error('no judge'); } } as never,
      model: 'not-a-judge-model', route: '/projects', ...(toolMode ? { toolMode } : {}),
    });
    ai.setOrg('org-1', { from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [{ lifecycle_state: 'live' }], error: null }) }) }) }) } as never);
    script(ai);
    await Promise.all([...registered]);
    for (let n = 0; n < 20; n++) await new Promise((r) => setTimeout(r, 0));
  } finally {
    Deno.env.delete('POSTHOG_PROJECT_KEY');
    delete (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;
    globalThis.fetch = originalFetch;
  }
  return sent;
}

const turn = (ai: ReturnType<typeof createAiRunTelemetry>, findResult: unknown, answer = 'Nothing came back.') => {
  ai.observe({ type: 'user', text: 'cement gudang secret question' });
  ai.observe({ type: 'tool', payload: { name: 'find', result: findResult } });
  ai.observe({ type: 'assistant', text: answer });
  ai.generation({ model: 'm', usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }, 100);
  ai.trace('completed');
};

Deno.test('FR-ACG-009 the generation and the trace carry the catalog version and the mode, and no question text', async () => {
  const sent = await session('new', (ai) => turn(ai, { results: [{ kind: 'record' }], matched: 1 }, 'Here you go.'));
  for (const name of ['$ai_generation', '$ai_trace']) {
    const e = sent.find((s) => s.event === name);
    assert(e, `${name} was sent`);
    assertEquals(e.properties.catalog_version, CATALOG.version);
    assertEquals(e.properties.tool_mode, 'new');
  }
  assertEquals(JSON.stringify(sent).includes('cement'), false);
});

Deno.test('FR-ACG-009 a turn without a mode records the catalog version and no mode', async () => {
  const sent = await session(undefined, (ai) => turn(ai, { results: [{ kind: 'record' }], matched: 1 }, 'Here you go.'));
  const e = sent.find((s) => s.event === '$ai_trace')!;
  assertEquals(e.properties.catalog_version, CATALOG.version);
  assertEquals(e.properties.tool_mode, undefined);
});

Deno.test('T5.4 a find that matched nothing records the coarse missing-tool event: module guess only, never text', async () => {
  const sent = await session('new', (ai) => turn(ai, { query: 'cement', results: [], matched: 0, language: 'en' }, 'I could not find that in the stock list.'));
  const events = sent.filter((s) => s.event === 'agent_missing_tool');
  assertEquals(events.length, 1);
  assertEquals(events[0].properties.module, 'stock');
  assertEquals(events[0].properties.source, 'missing');
  assertEquals(events[0].properties.route, '/projects');
  const wire = JSON.stringify(events);
  for (const text of ['cement', 'gudang', 'secret', 'could not find']) assertEquals(wire.includes(text), false, text);
});

Deno.test('T5.4 a find that matched, or an errored find, records no missing-tool event', async () => {
  for (const result of [{ results: [{ kind: 'record' }], matched: 1 }, { error: 'bad' }]) {
    const sent = await session('new', (ai) => turn(ai, result, 'Here you go.'));
    assertEquals(sent.filter((s) => s.event === 'agent_missing_tool').length, 0);
  }
});

Deno.test('T5.4 only the LAST find counts: a later find that matched clears an earlier empty one', async () => {
  const sent = await session('new', (ai) => {
    ai.observe({ type: 'user', text: 'q' });
    ai.observe({ type: 'tool', payload: { name: 'find', result: { results: [], matched: 0 } } });
    ai.observe({ type: 'tool', payload: { name: 'find', result: { results: [{ kind: 'guide' }], matched: 1 } } });
    ai.observe({ type: 'assistant', text: 'Done.' });
    ai.trace('completed');
  });
  assertEquals(sent.filter((s) => s.event === 'agent_missing_tool').length, 0);
});

// ── Retry + cost observability (spec posthog-ai-retries-cost.spec.md) ──────────────────

const sentOf = async (script: (ai: ReturnType<typeof createAiRunTelemetry>) => void) => await session('new', script);

Deno.test('AC-AIO-001 a clean run: generations + span + trace share the run trace id, attempt = 1, no text', async () => {
  const sent = await sentOf((ai) => {
    ai.observe({ type: 'user', text: 'cement gudang secret question' });
    ai.observe({ type: 'tool', payload: { name: 'find', result: { results: [{ kind: 'record' }], matched: 1 } } });
    ai.generation({ model: 'm', usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, total_cost: 0.01 } }, 100);
    ai.span('find', 30, false);
    ai.generation({ model: 'm', usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } }, 90);
    ai.trace('completed');
  });
  const gens = sent.filter((s) => s.event === '$ai_generation');
  const spans = sent.filter((s) => s.event === '$ai_span');
  const traces = sent.filter((s) => s.event === '$ai_trace');
  assertEquals(gens.length, 2);
  assertEquals(spans.length, 1);
  assertEquals(traces.length, 1);
  const traceId = traces[0].properties.$ai_trace_id;
  assertEquals(traceId, 'run-1');
  for (const g of [...gens, ...spans, ...traces]) assertEquals(g.properties.$ai_trace_id, traceId);
  assertEquals(spans[0].properties.$ai_span_name, 'find');
  assertEquals(spans[0].properties.$ai_is_error, false);
  assertEquals(gens.map((g) => g.properties.attempt), [1, 1]);
  assertEquals(gens[0].properties.$ai_input_tokens, 10);
  assertEquals(gens[0].properties.$ai_total_cost_usd, 0.01);
  assertEquals(gens[0].properties.$ai_cost_passthrough, true);
  const wire = JSON.stringify(sent);
  for (const leak of ['cement', 'gudang', 'secret']) assertEquals(wire.includes(leak), false, leak);
});

Deno.test('AC-AIO-002 a failed tool call emits an error span naming the tool, with no tool I/O text', async () => {
  const sent = await sentOf((ai) => {
    ai.observe({ type: 'user', text: 'q' });
    ai.span('query_entity', 40, true, { input: { entity: 'projects', SECRET: 'row text' }, output: { error: 'DENIED' } });
    ai.generation({ model: 'm', usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }, 50);
    ai.trace('completed');
  });
  const spans = sent.filter((s) => s.event === '$ai_span');
  assertEquals(spans.length, 1);
  assertEquals(spans[0].properties.$ai_span_name, 'query_entity');
  assertEquals(spans[0].properties.$ai_is_error, true);
  const wire = JSON.stringify(sent);
  for (const leak of ['row text', 'DENIED']) assertEquals(wire.includes(leak), false, leak);
});

Deno.test('AC-AIO-003 retries land in the same trace: one error generation per failed attempt, final carries the ordinal', async () => {
  const sent = await sentOf((ai) => {
    ai.observe({ type: 'user', text: 'retry question text' });
    ai.generation({
      model: 'm', usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
      attempts: [
        { ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 410 },
        { ok: false, errorCode: 'UPSTREAM_ERROR', httpStatus: 503, latencyMs: 900 },
      ],
    }, 1200);
    ai.trace('completed');
  });
  const gens = sent.filter((s) => s.event === '$ai_generation');
  assertEquals(gens.length, 3);
  const traceId = 'run-1';
  // The two failed attempts: textless, no tokens/cost, stable code + status + ordinal.
  const errs = gens.filter((g) => g.properties.$ai_is_error === true);
  assertEquals(errs.length, 2);
  assertEquals(errs.map((g) => g.properties.attempt), [1, 2]);
  assertEquals(errs.map((g) => g.properties.error_code), ['RATE_LIMITED', 'UPSTREAM_ERROR']);
  assertEquals(errs.map((g) => g.properties.$ai_http_status), [429, 503]);
  for (const e of errs) {
    assertEquals(e.properties.$ai_trace_id, traceId);
    assertEquals('$ai_total_cost_usd' in e.properties, false);
    assertEquals('$ai_input_tokens' in e.properties, false);
    assertEquals('$ai_input' in e.properties, false);
    assertEquals('$ai_output_choices' in e.properties, false);
  }
  // The final generation: success at ordinal 3, same trace id, real usage.
  const final = gens.find((g) => g.properties.$ai_is_error === false)!;
  assertEquals(final.properties.attempt, 3);
  assertEquals(final.properties.$ai_trace_id, traceId);
  assertEquals(final.properties.$ai_input_tokens, 7);
  assertEquals(Number(final.properties.$ai_latency) > 1, true);
  assertEquals(JSON.stringify(sent).includes('retry question text'), false);
});

Deno.test('AC-AIO-003 a burned retry budget: one error generation per attempt, with no phantom N+1', async () => {
  const sent = await sentOf((ai) => {
    ai.generation({
      model: 'm',
      attempts: [
        { ok: false, errorCode: 'NETWORK', latencyMs: 300 },
        { ok: false, errorCode: 'RATE_LIMITED', httpStatus: 429, latencyMs: 400 },
        { ok: false, errorCode: 'UPSTREAM_ERROR', httpStatus: 500, latencyMs: 500 },
      ],
    }, 0, { code: 'UPSTREAM_ERROR', status: 502 });
    ai.trace('errored', 'UPSTREAM_ERROR');
  });
  const gens = sent.filter((s) => s.event === '$ai_generation');
  // Exactly one event per failed attempt: a terminal (N+1)th zero-latency event would report an
  // impossible ordinal and re-create the instant-failure reading FR-AIO-002 forbids.
  assertEquals(gens.length, 3);
  assertEquals(gens.map((g) => g.properties.attempt), [1, 2, 3]);
  assertEquals(gens.map((g) => g.properties.error_code), ['NETWORK', 'RATE_LIMITED', 'UPSTREAM_ERROR']);
  assertEquals(gens.map((g) => g.properties.$ai_latency), [0.3, 0.4, 0.5]);
  assertEquals(gens.every((g) => g.properties.$ai_is_error === true), true);
  assertEquals(gens.every((g) => g.properties.$ai_trace_id === 'run-1'), true);
  const trace = sent.find((s) => s.event === '$ai_trace')!;
  assertEquals(trace.properties.$ai_is_error, true);
});

Deno.test('AC-AIO-003 a NETWORK attempt omits http status; the property is absent, not 0-posed as a provider status', async () => {
  const sent = await sentOf((ai) => {
    ai.generation({ model: 'm', attempts: [{ ok: false, errorCode: 'NETWORK', latencyMs: 250 }] }, 30);
  });
  const err = sent.find((s) => s.event === '$ai_generation')!;
  assertEquals(err.properties.error_code, 'NETWORK');
  assertEquals('$ai_http_status' in err.properties, false);
});

Deno.test('AC-AIO-003 an error generation reports no cached/reasoning tokens, never a zero claim', async () => {
  const sent = await sentOf((ai) => {
    ai.generation(
      { model: 'm', usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6, cached_tokens: 3, reasoning_tokens: 1 } },
      20, { code: 'UPSTREAM_ERROR', status: 502 },
    );
  });
  const err = sent.find((s) => s.event === '$ai_generation')!;
  assertEquals(err.properties.$ai_is_error, true);
  assertEquals('cached_tokens' in err.properties, false);
  assertEquals('reasoning_tokens' in err.properties, false);
  assertEquals('$ai_input_tokens' in err.properties, false);
});

Deno.test('AC-AIO-005 a JSON null provider cost is not a reported price: the cost property is omitted', async () => {
  const sent = await sentOf((ai) => {
    ai.generation(
      { model: 'm', usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3, total_cost: null as unknown as number } },
      40,
    );
  });
  const props = sent.find((s) => s.event === '$ai_generation')!.properties;
  assertEquals('$ai_total_cost_usd' in props, false);
  assertEquals('$ai_cost_passthrough' in props, false);
});

Deno.test('AC-AIO-005 a generation without a provider cost omits $ai_total_cost_usd and the passthrough flag', async () => {
  const sent = await sentOf((ai) => {
    ai.generation({ model: 'm', usage: { prompt_tokens: 9, completion_tokens: 2, total_tokens: 11 } }, 60);
  });
  const props = sent.find((s) => s.event === '$ai_generation')!.properties;
  assertEquals('$ai_total_cost_usd' in props, false);
  assertEquals('$ai_cost_passthrough' in props, false);
  assertEquals(props.$ai_input_tokens, 9);
});
