/**
 * T5.4 / T5.5 — the catalog turn's telemetry (FR-ACG-009, AC-ACG-038). Drives the SHIPPED handler with a scripted
 * model and a fake PostHog wire (`globalThis.fetch`). The catalog version and the tool-set mode ride the AI
 * generation and trace events as codes; no question or answer text leaves the server; a `find` that matched nothing
 * raises the one coarse `agent_missing_tool` event.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { agentChatHandler } from './handler.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { sanitizeServerProps } from '../_shared/posthogServer.ts';

type Wire = { event: string; properties: Record<string, unknown> };
const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, total_cost: 0.0001 };

async function run(toolMode: 'legacy' | 'both' | 'new' | undefined, script: unknown[], question: string) {
  const ph: Wire[] = [];
  const registered: Promise<unknown>[] = [];
  let i = 0;
  const create = async () => script[Math.min(i++, script.length - 1)] as never;
  const client = {
    from: (table: string) => table === 'profiles'
      ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Admin' }, error: null }) }) }) }
      : table === 'organizations'
        ? { select: () => ({ eq: () => ({ limit: async () => ({ data: [{ lifecycle_state: 'live' }], error: null }) }) }) }
        : table === 'agent_usage'
          ? { insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'u' }, error: null }) }) }) }
          : { select: () => ({ limit: async () => ({ data: [], error: null }) }) },
    rpc: async () => ({ data: null, error: null }),
  };
  (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => registered.push(p) };
  Deno.env.set('POSTHOG_PROJECT_KEY', 'phc_test');
  (globalThis as { fetch: unknown }).fetch = async (_u: string, init: RequestInit) => { ph.push(JSON.parse(String(init.body))); return { ok: true } as Response; };
  try {
    for await (const _ of agentChatHandler(
      { runId: 'run-s5', messages: [{ role: 'user', content: question }], context: { route: '/projects' } },
      { modelClient: { create } as never, model: 'test', supabase: client as never, userId: 'user-1', usage: { supabase: client as never }, verifyAnswer: false, ...(toolMode ? { toolMode } : {}) },
    )) { /* drain */ }
    await Promise.all([...registered]);
    for (let n = 0; n < 20; n++) await new Promise((r) => setTimeout(r, 0));
  } finally {
    Deno.env.delete('POSTHOG_PROJECT_KEY');
    delete (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;
    delete (globalThis as { fetch?: unknown }).fetch;
  }
  return ph;
}

const findCall = (query: string) => ({ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'find', arguments: JSON.stringify({ query }) } }] }, usage, model: 'test' });
const stop = (text: string) => ({ finish_reason: 'stop', message: { role: 'assistant', content: text }, usage, model: 'test' });

Deno.test('FR-ACG-009 generation and trace events carry the catalog version and the mode, and no text', async () => {
  const ph = await run('both', [stop('Plain answer.')], 'secret question about cement');
  for (const name of ['$ai_generation', '$ai_trace']) {
    const e = ph.find((x) => x.event === name);
    assert(e, `${name} sent`);
    assertEquals(e!.properties.catalog_version, CATALOG.version);
    assertEquals(e!.properties.tool_mode, 'both');
  }
  const wire = JSON.stringify(ph);
  assert(!wire.includes('cement') && !wire.includes('Plain answer'), 'no question or answer text on the wire');
});

Deno.test('FR-ACG-080 the mode on the event follows the request setting; unset is legacy', async () => {
  const modeOf = async (m: 'legacy' | 'new' | undefined) => (await run(m, [stop('ok')], 'hello')).find((x) => x.event === '$ai_generation')!.properties.tool_mode;
  assertEquals(await modeOf(undefined), 'legacy');
  assertEquals(await modeOf('new'), 'new');
});

Deno.test('FR-ACG-009 the allowlist takes the two codes and nothing like text beside them', () => {
  const ok = sanitizeServerProps('$ai_generation', { org_id: 'o', catalog_version: 'a7a91f050b79', tool_mode: 'new' }, true);
  assertEquals(ok.catalog_version, 'a7a91f050b79');
  let threw = false;
  try { sanitizeServerProps('$ai_generation', { org_id: 'o', catalog_text: 'x' }, true); } catch { threw = true; }
  assert(threw);
});

Deno.test('T5.4 a find that matches nothing raises exactly one coarse missing-tool event (module guess only)', async () => {
  const ph = await run('new', [findCall('zzqxv wwkyj'), stop('Sorry, I could not locate that.')], 'Where is my purchase order zzqxv?');
  const events = ph.filter((e) => e.event === 'agent_missing_tool');
  assertEquals(events.length, 1);
  assertEquals(events[0].properties.module, 'procurement');
  assertEquals(events[0].properties.source, 'missing');
  assertEquals(events[0].properties.route, '/projects');
  assert(!JSON.stringify(ph).includes('zzqxv'), 'the find query and the question never leave the server');
});

Deno.test('T5.4 a find that matches something raises no missing-tool event', async () => {
  const ph = await run('new', [findCall('projects'), stop('Here you go.')], 'show my projects');
  assertEquals(ph.filter((e) => e.event === 'agent_missing_tool').length, 0);
});
