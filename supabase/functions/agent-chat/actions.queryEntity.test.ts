// AC-CUA-002 (supports) — Slice C, C5d. The agent's own `tasks` read (query_entity) must exclude
// tombstoned rows (a ClickUp-native delete, C3) the same way listTasks/getTask/listMyTasks do
// (C5/C5b/C5c) — an internal hard filter (`tombstoned_at is null`), applied BEFORE any user/model-
// supplied filter, never surfaced as a whitelisted column. A non-task entity control case proves
// the filter never leaks onto other entities.
//
// Deno-native test (no import — assertions are plain `if`/`throw`, no network dependency).
// Verify: deno test --config supabase/functions/agent-chat/deno.json supabase/functions/agent-chat/actions.queryEntity.test.ts

import { runQueryEntity } from './actions.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import type { DeputyContext, ReadQueryBuilder } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

function assertEquals<T>(actual: T, expected: T, msg?: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(msg ?? `expected ${e}, got ${a}`);
  }
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

/** Records every builder call in order as ["method", ...args] so a test can assert call ORDER. */
function mockCtx(rows: unknown[]): { ctx: DeputyContext; trace: unknown[][] } {
  const trace: unknown[][] = [];
  const terminal = (): PromiseLike<{ data: unknown[] | null; error: unknown }> =>
    Promise.resolve({ data: rows, error: null });

  function makeBuilder(): ReadQueryBuilder {
    const builder: ReadQueryBuilder = {
      is(column: string, value: null) {
        trace.push(['is', column, value]);
        return builder;
      },
      eq(column: string, value: string | number) {
        trace.push(['eq', column, value]);
        return builder;
      },
      in(column: string, values: string[]) {
        trace.push(['in', column, values]);
        return builder;
      },
      neq(column: string, value: string | number) { trace.push(['neq', column, value]); return builder; },
      lt(column: string, value: string | number) { trace.push(['lt', column, value]); return builder; },
      lte(column: string, value: string | number) { trace.push(['lte', column, value]); return builder; },
      gt(column: string, value: string | number) { trace.push(['gt', column, value]); return builder; },
      gte(column: string, value: string | number) { trace.push(['gte', column, value]); return builder; },
      order(column: string, options: { ascending: boolean }) { trace.push(['order', column, options]); return builder; },
      then: terminal().then.bind(terminal()),
      range(from: number, to: number) { trace.push(['range', from, to]); return terminal(); },
      limit(n: number) {
        trace.push(['limit', n]);
        return terminal();
      },
    };
    return builder;
  }

  const supabase = {
    from(table: string) {
      trace.push(['from', table]);
      return {
        select(columns: string) {
          trace.push(['select', columns]);
          return makeBuilder();
        },
      };
    },
  };

  const ctx = { jwt: 'j', userId: 'u', orgId: 'o', supabase } as unknown as DeputyContext;
  return { ctx, trace };
}

// runQueryEntity races a 5s setTimeout (READ_TIMEOUT_MS) that is never cleared on the fast-path
// resolution — a pre-existing characteristic of actions.ts, out of this task's scope. Disable the
// resource/op sanitizers on every test below so this real, non-flaky assertion isn't drowned by
// that unrelated timer leak.

Deno.test({
  name: 'AC-CUA-002 query_entity(tasks) applies the internal tombstoned_at is null filter BEFORE the terminal read',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { ctx, trace } = mockCtx([{ id: 't1', name: 'Live task' }]);
    // tasks carries a requiredFilter (project_id, compose-view's R3 rule) — supply it so the read
    // proceeds; the internal tombstone filter is what's under test here, not the requiredFilter gate.
    const res = (await runQueryEntity(
      { entity: 'tasks', columns: ['id', 'name', 'project_id'], filter: { column: 'project_id', op: 'eq', value: 'p1' } },
      ctx,
    )) as { rowCount: number; rows: unknown[] };
    assertEquals(res.rowCount, 1);

    const isCallIndex = trace.findIndex((c) => c[0] === 'is');
    assert(isCallIndex !== -1, 'expected an .is() call in the builder trace');
    assertEquals(trace[isCallIndex], ['is', 'tombstoned_at', null]);
    const limitCallIndex = trace.findIndex((c) => c[0] === 'limit');
    assert(limitCallIndex > isCallIndex, 'expected .is() to precede .limit() (applied before the terminal read)');
  },
});

Deno.test({
  name: 'AC-CUA-002 query_entity(tasks) with a user filter still applies the internal filter first, then the user eq',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { ctx, trace } = mockCtx([{ id: 't1', project_id: 'p1' }]);
    await runQueryEntity(
      { entity: 'tasks', columns: ['id', 'project_id'], filter: { column: 'project_id', op: 'eq', value: 'p1' } },
      ctx,
    );
    const isIdx = trace.findIndex((c) => c[0] === 'is');
    const eqIdx = trace.findIndex((c) => c[0] === 'eq');
    assert(isIdx !== -1, 'expected the internal .is() filter to be applied');
    assert(eqIdx > isIdx, 'expected the internal filter to precede the user-supplied .eq() filter');
    assertEquals(trace[eqIdx], ['eq', 'project_id', 'p1']);
  },
});

Deno.test({
  name: 'AC-CUA-002 control: a non-task entity (projects) never gets the internal filter — no leak',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const { ctx, trace } = mockCtx([{ id: 'p1', name: 'Acme Tower' }]);
    const res = (await runQueryEntity({ entity: 'projects', columns: ['id', 'name'] }, ctx)) as {
      rowCount: number;
      rows: unknown[];
    };
    assertEquals(res.rowCount, 1);
    const isCall = trace.find((c) => c[0] === 'is');
    assert(isCall === undefined, `expected no .is() call for a non-task entity, got ${JSON.stringify(isCall)}`);
  },
});

Deno.test({
  name: 'query_entity applies the catalog visibility rule: a role-hinted entity is refused for a role outside the hint',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const entry = CATALOG.entities.find((e) => e.key === 'projects')!;
    const before = entry.readRoles;
    entry.readRoles = ['Admin'];
    try {
      const refused = mockCtx([{ id: 'p1' }]);
      refused.ctx.role = 'Engineer';
      const res = (await runQueryEntity({ entity: 'projects', columns: ['id'] }, refused.ctx)) as { error?: string; code?: string };
      assertEquals(res.code, 'NOT_AVAILABLE_FOR_ROLE');
      assert(!refused.trace.some((c) => c[0] === 'from'), 'a refused entity must not open a read');
      const allowed = mockCtx([{ id: 'p1' }]);
      allowed.ctx.role = 'Admin';
      const ok = (await runQueryEntity({ entity: 'projects', columns: ['id'] }, allowed.ctx)) as { rowCount?: number };
      assertEquals(ok.rowCount, 1);
    } finally {
      entry.readRoles = before;
    }
  },
});

// REQ-26 (#3803): a read that stops at its row limit says so. The read asks for one row more than it returns;
// that extra row is the proof that the list was cut. The answer then carries `truncated: true` and a note, so the
// model does not report a cut list as "all of them".
Deno.test({
  name: 'REQ-26 query_entity marks a plain read as truncated when more rows exist than it returns',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const filter = { column: 'project_id', op: 'eq' as const, value: 'p1' };
    const many = Array.from({ length: 51 }, (_, n) => ({ id: `t${n}` }));
    const { ctx, trace } = mockCtx(many);
    const cut = (await runQueryEntity({ entity: 'tasks', columns: ['id'], filter }, ctx)) as { rowCount: number; rows: unknown[]; truncated?: boolean; note?: string };
    assertEquals(cut.rows.length, 50);
    assertEquals(cut.rowCount, 50);
    assertEquals(cut.truncated, true);
    assert(typeof cut.note === 'string' && cut.note.length > 0, 'expected a note that says the list is cut');
    assertEquals(trace.find((c) => c[0] === 'limit'), ['limit', 51]);

    const { ctx: fewCtx } = mockCtx([{ id: 'a' }, { id: 'b' }]);
    const whole = (await runQueryEntity({ entity: 'tasks', columns: ['id'], filter }, fewCtx)) as { rows: unknown[]; truncated?: boolean };
    assertEquals(whole.rows.length, 2);
    assertEquals(whole.truncated, undefined);

    const { ctx: limitedCtx } = mockCtx([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    const limited = (await runQueryEntity({ entity: 'tasks', columns: ['id'], filter, limit: 2 }, limitedCtx)) as { rows: unknown[]; truncated?: boolean };
    assertEquals(limited.rows.length, 2);
    assertEquals(limited.truncated, true);
  },
});
