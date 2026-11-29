import { assert, assertEquals } from 'jsr:@std/assert@1.0.0';
import { agentChatHandler } from './handler.ts';
import { runFind } from './catalog/findAction.ts';
import { sourcesFromCall, makeSourceCollector, MAX_SOURCES } from './answerSources.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import type { AgentEvent, DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const ROW_VALUE = 'SECRET_ROW_VALUE_4711';

/** A query builder that answers every chain with one row, so a `read` really runs and returns data. */
const chain = (): unknown => new Proxy({}, {
  get: (_t, prop) => prop === 'then'
    ? (resolve: (v: unknown) => void) => resolve({ data: [{ id: 'p1', name: ROW_VALUE }], error: null, count: 1 })
    : () => chain(),
});
const client = {
  from: (table: string) => table === 'profiles'
    ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Finance' }, error: null }) }) }) }
    : chain(),
  rpc: async () => ({ data: [], error: null }),
};

const call = (id: string, name: string, args: unknown) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const respond = (message: Record<string, unknown>, finish_reason: string) => ({ finish_reason, message: { role: 'assistant', content: null, ...message }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, model: 'test' }) as never;

async function drive(toolCalls: unknown[], language?: 'id'): Promise<AgentEvent[]> {
  const script = [respond({ tool_calls: toolCalls }, 'tool_calls'), respond({ content: 'Here is the answer.' }, 'stop')];
  let n = 0;
  const events: AgentEvent[] = [];
  for await (const e of agentChatHandler(
    { messages: [{ role: 'user', content: 'How do I do this?' }], ...(language ? { context: { language } } : {}) },
    { modelClient: { create: async () => script[n++] } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false, toolMode: 'new' },
  )) events.push(e);
  return events;
}

const QUERY = 'how do I create a project';
const guides = () => {
  const reply = runFind({ query: QUERY, kind: 'guide' }, { role: 'Finance', featureSwitches: null } as unknown as DeputyContext);
  const pages = reply.results.flatMap((r) => (r.kind === 'guide' ? [{ kind: 'guide' as const, key: r.path, title: r.title, path: r.path }] : []));
  assert(pages.length > 0, 'the live guide index has a page for this query');
  return pages;
};

Deno.test('AC-ACG-046 a turn with a find guide and a read yields the guide pages and the record type, and no row value', async () => {
  const pages = guides();
  const events = await drive([
    call('c1', 'find', { query: QUERY, kind: 'guide' }),
    call('c2', 'read', { entity: 'projects', limit: 5 }),
  ]);
  const answer = events.filter((e) => e.type === 'assistant').at(-1)!;
  assertEquals(answer.text, 'Here is the answer.');
  const entity = CATALOG.entities.find((e) => e.key === 'projects')!;
  assertEquals(answer.sources, [...pages, { kind: 'record', key: 'projects', title: entity.description.en }]);
  assert(events.some((e) => e.type === 'tool' && JSON.stringify(e.payload).includes(ROW_VALUE)), 'the read really returned the row to the model');
  assertEquals(JSON.stringify(answer).includes(ROW_VALUE), false, 'no row value on the answer event');
});

Deno.test('AC-ACG-046 record titles follow the language, and a turn with no source carries no sources field', async () => {
  const events = await drive([call('c1', 'read', { entity: 'projects', limit: 5 })], 'id');
  const answer = events.filter((e) => e.type === 'assistant').at(-1)!;
  assertEquals(answer.sources?.[0].title, CATALOG.entities.find((e) => e.key === 'projects')!.description.id);
  const none = await drive([call('c1', 'find', { query: 'projects', kind: 'record' })]); // records only: the live guide index now has pages matching 'projects'
  assertEquals('sources' in none.filter((e) => e.type === 'assistant').at(-1)!, false);
});

Deno.test('FR-ACG-085 sourcesFromCall ignores refused reads, unknown types, other tools and non-guide find results', () => {
  assertEquals(sourcesFromCall('read', { entity: 'projects' }, { error: 'nope' }, 'en'), []);
  assertEquals(sourcesFromCall('read', { entity: 'not_a_type' }, { rows: [] }, 'en'), []);
  assertEquals(sourcesFromCall('read', {}, { rows: [] }, 'en'), []);
  assertEquals(sourcesFromCall('act', { name: 'x' }, { ok: true }, 'en'), []);
  assertEquals(sourcesFromCall('find', {}, { results: [{ kind: 'record', key: 'projects', description: 'x' }], matched: 1 }, 'en'), []);
});

Deno.test('FR-ACG-085 the collector drops duplicates, keeps first-seen order and caps the list', () => {
  const c = makeSourceCollector('en');
  c.record('read', { entity: 'projects' }, { rows: [] });
  c.record('read', { entity: 'projects' }, { rows: [] });
  for (let i = 0; i < 20; i++) c.record('find', {}, { results: [{ kind: 'guide', title: `T${i}`, path: `/p${i}` }] });
  const sources = c.fields().sources!;
  assertEquals(sources.length, MAX_SOURCES);
  assertEquals(sources[0].key, 'projects');
  assertEquals(makeSourceCollector('en').fields(), {});
});
