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
