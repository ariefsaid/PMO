/**
 * AC-ACG-012/013/032/034, FR-ACG-015 — the `find` tool itself.
 *
 * Binding rule: this suite calls `findAction.run` on the SHIPPED module. The context's supabase client
 * is a trap that throws on ANY property access: `find` must make no database call at all, and a tool
 * that quietly started reading rows would fail here rather than in review.
 */
import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { findAction } from './findAction.ts';
import { buildTools } from '../actionCatalog.ts';
import type { DeputyContext } from '../../../../pmo-portal/src/lib/agent/runtime/port.ts';
import type { FindReply } from './findTypes.ts';

function trapContext(over: Partial<DeputyContext> = {}): { ctx: DeputyContext; touched: () => string[] } {
  const touched: string[] = [];
  const supabase = new Proxy(
    {},
    {
      get(_target, prop) {
        touched.push(String(prop));
        throw new Error(`find must not touch the database (tried .${String(prop)})`);
      },
    },
  );
  return {
    ctx: { jwt: 'j', userId: 'u', orgId: 'o', supabase, role: 'Project Manager', featureSwitches: {}, language: 'en', ...over } as DeputyContext,
    touched: () => touched,
  };
}

const run = async (input: unknown, over: Partial<DeputyContext> = {}) => {
  const { ctx, touched } = trapContext(over);
  const reply = (await findAction.run(input, ctx)) as FindReply;
  return { reply, touched };
};

Deno.test('AC-ACG-013 find is a read-only tool that needs no confirmation', () => {
  assertEquals(findAction.name, 'find');
  assertEquals(findAction.confirm, false);
  const schema = findAction.inputSchema as { required: string[]; properties: Record<string, { enum?: string[]; minimum?: number; maximum?: number; maxLength?: number }> };
  assertEquals(schema.required, ['query']);
  assertEquals(schema.properties.kind.enum, ['record', 'action', 'guide']);
  assertEquals(schema.properties.limit.minimum, 1);
  assertEquals(schema.properties.limit.maximum, 8);
  assertEquals(schema.properties.query.maxLength, 200);
});

Deno.test('FR-ACG-015 find runs with no database call', async () => {
  const { reply, touched } = await run({ query: 'work orders' });
  assertEquals(touched(), [], 'the deputy client was never touched');
  assert(reply.results.length > 0, 'and it still found something');
});

Deno.test('AC-ACG-032 find answers a how-do-I question from the guide, with the page path', async () => {
  const { reply } = await run({ query: 'how do I request materials', kind: 'guide' });
  const guide = reply.results.find((r) => r.kind === 'guide' && r.path === 'material-requests/request-materials.md');
  assert(guide && guide.kind === 'guide');
  assert(guide.excerpt.length > 0);
  assertEquals(reply.language, 'en');
});

Deno.test('AC-ACG-033 find ranks the caller’s language first, English when the context has none', async () => {
  const { reply: id } = await run({ query: 'komitmen belanja' }, { language: 'id' });
  assertEquals(id.language, 'id');
  const idTerm = id.results.find((r) => r.kind === 'term' && r.key === 'committed_spend');
  assert(idTerm && idTerm.kind === 'term', `expected the Indonesian term, got ${id.results.map((r) => r.kind)}`);
  assertEquals(idTerm.language, 'id');
  assert(idTerm.text.startsWith('Komitmen belanja'), idTerm.text);

  const { reply: enTerm } = await run({ query: 'committed spend' }, { language: 'en' });
  const en = enTerm.results.find((r) => r.kind === 'term' && r.key === 'committed_spend');
  assert(en && en.kind === 'term');
  assertEquals(en.language, 'en');
  assert(en.text.startsWith('Committed spend'), en.text);

  // A context without a language is English (FR-ACG-054).
  const { reply: none } = await run({ query: 'work orders' }, { language: undefined });
  assertEquals(none.language, 'en');
});

Deno.test('AC-ACG-008 a plan switch that is off hides its entries from find’s results', async () => {
  const { reply } = await run({ query: 'stock items', limit: 8 }, { featureSwitches: { stock: false } });
  const stock = reply.results.filter((r) => r.kind === 'record' && r.key.startsWith('stock'));
  assertEquals(stock, []);
  assertEquals(reply.results.filter((r) => r.kind === 'action' && r.name === 'query_stock'), []);
});

Deno.test('AC-ACG-014 an empty query or a nonsense one returns no results and says so, never a suggestion', async () => {
  const { reply } = await run({ query: '   ' });
  assertEquals(reply.results, []);
  assert(typeof reply.note === 'string');
  const { reply: nonsense } = await run({ query: 'qqqq zzzz' });
  assertEquals(nonsense.results, []);
  assertEquals(nonsense.matched, 0);
});

Deno.test('bad input is clamped, not fatal: an over-long query is cut to 200 characters', async () => {
  const { reply } = await run({ query: 'material '.repeat(60), limit: 99 });
  assertEquals(reply.query.length, 200);
  assert(reply.results.length <= 8);
});

Deno.test('S5 registration: `find` is offered by the both and new modes only; legacy is unchanged', () => {
  const names = (mode?: 'legacy' | 'both' | 'new') => buildTools(true, null, mode).map((t) => t.function.name);
  assertEquals(names().includes('find'), false, 'the default mode is legacy');
  assertEquals(names('legacy').includes('find'), false);
  assertEquals(names('both').includes('find'), true);
  assertEquals(names('new').includes('find'), true);
  assertEquals(names('legacy').includes('query_entity'), true, 'the legacy registry is unchanged');
  assertEquals(names('both').includes('query_entity'), true);
  assertEquals(names('new').includes('query_entity'), false);
});
