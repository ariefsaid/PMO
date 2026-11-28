/**
 * T5.6 — `sources` on the final answer (AC-ACG-046, FR-ACG-085). Drives the SHIPPED handler in `new` mode with a
 * scripted model: one `find` for a guide page, one `read` of `projects`, then the answer. The answer event lists
 * the guide and the record type, and carries no row value and no record title.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { agentChatHandler } from './handler.ts';
import { runFind } from './catalog/findAction.ts';
import { makeSourceCollector, MAX_SOURCES } from './answerSources.ts';
import type { AgentEvent } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const ROW_VALUE = 'SECRET-ROW-VALUE-7731';

/** A chainable, awaitable stand-in for the query builder: every method returns the chain, awaiting yields the rows. */
function chain(rows: unknown[]): unknown {
  const proxy: unknown = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: rows, error: null, count: rows.length });
      return () => proxy;
    },
    apply() { return proxy; },
  });
  return proxy;
}

function client() {
  return {
    from: (table: string) => table === 'profiles'
      ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Admin' }, error: null }) }) }) }
      : chain([{ id: 'p1', name: ROW_VALUE, status: 'Ongoing Project' }]),
    rpc: async () => ({ data: [], error: null }),
  };
}

const call = (id: string, name: string, args: unknown) => ({
  finish_reason: 'tool_calls',
  message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, model: 'test',
});
const stop = (text: string) => ({ finish_reason: 'stop', message: { role: 'assistant', content: text }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, model: 'test' });

async function run(script: unknown[], toolMode: 'legacy' | 'both' | 'new', language?: 'id') {
  let i = 0;
  const events: AgentEvent[] = [];
  const create = async () => script[Math.min(i++, script.length - 1)] as never;
  for await (const e of agentChatHandler(
    { messages: [{ role: 'user', content: 'How do I record attendance, and list my projects' }], ...(language ? { context: { language } } : {}) },
    { modelClient: { create } as never, model: 'test', supabase: client() as never, userId: 'user-1', verifyAnswer: false, toolMode },
  )) events.push(e);
  return events;
}

Deno.test('AC-ACG-046 a turn with a find (guide) and a read yields one source per page and record type, and no row values', async () => {
  const events = await run([
    call('c1', 'find', { query: 'record daily attendance', kind: 'guide' }),
    call('c2', 'read', { entity: 'projects', limit: 5 }),
    stop('Here is how, and your projects.'),
  ], 'new');
  const answer = events.filter((e) => e.type === 'assistant').at(-1)!;
  assertEquals(answer.text, 'Here is how, and your projects.');
  const sources = (answer as { sources?: { kind: string; key: string; title: string; path?: string }[] }).sources!;
  // one source per guide PAGE (several sections of one page collapse), plus the one record type read
  const found = runFind({ query: 'record daily attendance', kind: 'guide' }, { role: 'Admin', featureSwitches: null, language: 'en' } as never);
  const pages = new Set(found.results.map((r) => (r as { path: string }).path));
  assert(found.results.length > pages.size, 'fixture: the search returns several sections of one page');
  assertEquals(sources.filter((s) => s.kind === 'guide').length, pages.size);
  assertEquals(sources.filter((s) => s.kind === 'record').length, 1);
  assertEquals(sources.length, pages.size + 1);
  const guide = sources.find((s) => s.kind === 'guide')!;
  assert(guide.title.length > 0 && guide.path && guide.key === guide.path);
  assertEquals(sources.find((s) => s.kind === 'record')!.key, 'projects');
  assert(!JSON.stringify(answer).includes(ROW_VALUE), 'row value leaked into the answer event');
});

Deno.test('a turn that used neither tool carries no sources field', async () => {
  const events = await run([stop('Hello.')], 'new');
  const answer = events.filter((e) => e.type === 'assistant').at(-1)!;
  assertEquals('sources' in answer, false);
});

Deno.test('a refused or failed call adds no source', () => {
  const c = makeSourceCollector('en');
  c.record('read', { entity: 'projects' }, { error: 'FEATURE_OFF' });
  c.record('read', { entity: 'projects' }, null);
  c.record('read', { entity: 42 }, { rows: [] });
  c.record('find', {}, { results: [{ kind: 'record', key: 'projects' }] });
  c.record('query_entity', { entity: 'projects' }, { rows: [] });
  assertEquals(c.fields(), {});
});

Deno.test('sources are de-duplicated, ordered by first use and capped', () => {
  const c = makeSourceCollector('en');
  c.record('read', { entity: 'projects' }, { rows: [] });
  c.record('read', { entity: 'projects' }, { rows: [] });
  c.record('read', { entity: 'tasks' }, { rows: [] });
  assertEquals(c.fields().sources!.map((s) => s.key), ['projects', 'tasks']);
  const many = makeSourceCollector('en');
  for (let i = 0; i < MAX_SOURCES + 5; i++) many.record('find', {}, { results: [{ kind: 'guide', title: `T${i}`, path: `p${i}.md` }] });
  assertEquals(many.fields().sources!.length, MAX_SOURCES);
});

Deno.test('the record title comes in the user language', () => {
  const en = makeSourceCollector('en'); en.record('read', { entity: 'projects' }, { rows: [] });
  const id = makeSourceCollector('id'); id.record('read', { entity: 'projects' }, { rows: [] });
  assert(en.fields().sources![0].title !== id.fields().sources![0].title);
});

Deno.test('FR-ACG-080 legacy mode does not dispatch find (unknown action), so it yields no sources', async () => {
  const events = await run([call('c1', 'find', { query: 'x' }), stop('Done.')], 'legacy');
  const answer = events.filter((e) => e.type === 'assistant').at(-1)!;
  assertEquals('sources' in answer, false);
  assertEquals(events.some((e) => e.type === 'tool' && (e.payload as { name?: string }).name === 'find'), false);
});

Deno.test('FR-ACG-080 new mode refuses a legacy tool the turn was not offered', async () => {
  const events = await run([call('c1', 'query_entity', { entity: 'projects' }), stop('Done.')], 'new');
  assertEquals(events.some((e) => e.type === 'tool' && (e.payload as { name?: string }).name === 'query_entity'), false);
});
