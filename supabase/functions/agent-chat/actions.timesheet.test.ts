import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actAction } from './actAction.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const sheet = '11111111-1111-4111-8111-111111111111';
const project = '22222222-2222-4222-8222-222222222222';
const id = '33333333-3333-4333-8333-333333333333';
const work = '44444444-4444-4444-8444-444444444444';
const args = { timesheet: sheet, weekStart: '2026-12-21', entries: [{ project_id: project, entry_date: '2026-12-21', hours: 7 }] };
const row = { id, project_id: project, entry_date: '2026-12-21', hours: 8, notes: 'keep', work_order_id: work, discipline_id: null };
function context(rows: unknown[] = [row], calls: unknown[] = []) {
  return { userId: 'user', orgId: 'org', role: 'Engineer', featureSwitches: {}, supabase: {
    from: (table: string) => ({ select: () => { const q = { eq: () => q, limit: () => q, maybeSingle: async () => ({ data: table === 'timesheets' ? { id: sheet } : null, error: null }), then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve) }; return q; } }),
    rpc: async (name: string, payload: unknown) => { calls.push([name, payload]); return { data: sheet, error: null }; },
  } } as unknown as DeputyContext;
}
Deno.test('timesheet prepare preserves the existing cell and its preimage', async () => {
  const calls: unknown[] = [];
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args }, context([row], calls));
  if (!prepared.ok) throw new Error('prepare refused');
  const result = await actAction.run(prepared.value, context([row], calls));
  assertEquals((result as {ok?: boolean}).ok, true);
  assertEquals(calls, [['save_timesheet_week', { p_timesheet_id: sheet, p_week_start_date: '2026-12-21', p_upserts: [{ ...args.entries[0], notes: 'keep', id, work_order_id: work, discipline_id: null, original_work_order_id: work, original_discipline_id: null, original_hours: 8, original_notes: 'keep' }] }]]);
});

Deno.test('duplicate requests and ambiguous siblings are refused', async () => {
  const duplicate = { ...args, entries: [args.entries[0], args.entries[0]] };
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args: duplicate }, context())).ok, false);
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args }, context([row, { ...row, id: work }]))).ok, false);
});
Deno.test('an absent cell stays id-less and new sheets pass an explicit null id', async () => {
  const calls: unknown[] = [];
  for (const input of [args, { weekStart: args.weekStart, entries: args.entries }]) {
    const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], calls));
    if (!prepared.ok) throw new Error('prepare refused');
    await actAction.run(prepared.value, context([], calls));
  }
  assertEquals(calls, [
    ['save_timesheet_week', { p_timesheet_id: sheet, p_week_start_date: args.weekStart, p_upserts: args.entries }],
    ['save_timesheet_week', { p_timesheet_id: null, p_week_start_date: args.weekStart, p_upserts: args.entries }],
  ]);
});
Deno.test('forged replay cannot delete, insert with id, reattribute, or smuggle fields', async () => {
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args }, context());
  if (!prepared.ok) throw new Error('prepare refused');
  const v = prepared.value as { name: string; args: { entries: Record<string, unknown>[] } };
  for (const patch of [{ delete: true }, { is_new: true }, { work_order_id: null }, { original_hours: '8' }, { unexpected: true }]) {
    const replay = { ...v, args: { ...v.args, entries: [{ ...v.args.entries[0], ...patch }] } };
    assertEquals(actAction.validatePrepared!(replay).ok, false, JSON.stringify(patch));
  }
  assertEquals(actAction.validate!({ name: 'save_timesheet_week', args: { ...args, entries: [{ ...args.entries[0], id }] } }).ok, false);
});
Deno.test('unreadable sheet or cells and mismatched cells fail closed', async () => {
  const badSheet = { ...context(), supabase: { from: () => ({ select: () => { const q = { eq: () => q, maybeSingle: async () => ({ data: null, error: { message: 'denied' } }) }; return q; } }) } } as unknown as DeputyContext;
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args }, badSheet)).ok, false);
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args }, context([{ ...row, project_id: work }]))).ok, false);
  const badCells = { ...context(), supabase: { from: (table: string) => ({ select: () => { const q = { eq: () => q, limit: () => q, maybeSingle: async () => ({ data: { id: sheet }, error: null }), then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: table } }).then(resolve) }; return q; } }) } } as unknown as DeputyContext;
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args }, badCells)).ok, false);
});
Deno.test('explicit notes replace old notes and null old notes survive omission', async () => {
  for (const [input, stored, expected] of [['new', 'old', 'new'], [undefined, null, null]] as const) {
    const calls: unknown[] = [];
    const cell = { ...args.entries[0], ...(input === undefined ? {} : { notes: input }) };
    const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: { ...args, entries: [cell] } }, context([{ ...row, notes: stored }], calls));
    if (!prepared.ok) throw new Error('prepare refused');
    await actAction.run(prepared.value, context([], calls));
    const payload = (calls[0] as [string, { p_upserts: { notes: unknown }[] }])[1];
    assertEquals(payload.p_upserts[0].notes, expected);
  }
});
Deno.test('sheet and cells are resolved with caller scope and requested keys', async () => {
  const filters: unknown[] = [];
  const ctx = { ...context(), supabase: { from: (table: string) => ({ select: () => { const q = { eq: (key: string, value: unknown) => { filters.push([table, key, value]); return q; }, limit: () => q, maybeSingle: async () => ({ data: { id: sheet }, error: null }), then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [row], error: null }).then(resolve) }; return q; } }) } } as unknown as DeputyContext;
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args }, ctx)).ok, true);
  assertEquals(filters, [['timesheets', 'id', sheet], ['timesheets', 'org_id', 'org'], ['timesheets', 'user_id', 'user'], ['timesheets', 'status', 'Draft'], ['timesheets', 'week_start_date', args.weekStart], ['timesheet_entries', 'timesheet_id', sheet], ['timesheet_entries', 'project_id', project], ['timesheet_entries', 'entry_date', args.weekStart]]);
});
Deno.test('stale write is refused once without rereading or retrying', async () => {
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args }, context());
  if (!prepared.ok) throw new Error('prepare refused');
  let calls = 0;
  const ctx = { ...context(), supabase: { rpc: async () => { calls++; return { data: null, error: { code: '40001', message: 'timesheet entry changed; reload the week' } }; } } } as unknown as DeputyContext;
  const result = await actAction.run(prepared.value, ctx) as { refused?: boolean; code?: string };
  assertEquals([result.refused, result.code, calls], [true, '40001', 1]);
});

Deno.test('a large draft batches same-day matches without missing a sibling or guessing after a failed batch', async () => {
  const entries = Array.from({ length: 51 }, (_, i) => ({
    ...args.entries[0], project_id: project.slice(0, -4) + String(i).padStart(4, '0'),
  }));
  const input = { name: 'save_timesheet_week', args: { ...args, entries } };
  for (const mode of ['ok', 'ambiguous', 'failed']) {
    const batches: string[][] = [];
    const ctx = { ...context(), supabase: { from: (table: string) => ({ select: () => {
      let ids: string[] = [];
      const q = {
        eq(key: string, value: string) { if (key === 'project_id') ids = [value]; return q; },
        in(key: string, values: string[]) { assertEquals(key, 'project_id'); ids = values; return q; },
        limit() { return q; },
        maybeSingle: async () => ({ data: { id: sheet }, error: null }),
        then(resolve: (v: unknown) => unknown) {
          assertEquals(table, 'timesheet_entries');
          batches.push(ids);
          const last = ids.includes(entries[50].project_id);
          const cell = { ...row, project_id: entries[50].project_id };
          const data = !last ? [] : mode === 'ambiguous' ? [cell, { ...cell, id: work }] : [cell];
          return Promise.resolve({ data, error: last && mode === 'failed' ? { message: 'offline' } : null }).then(resolve);
        },
      };
      return q;
    } }) } } as unknown as DeputyContext;
    const prepared = await actAction.prepare!(input, ctx);
    assertEquals(batches.map(batch => batch.length), [50, 1]);
    assertEquals(prepared.ok, mode === 'ok');
    if (prepared.ok) {
      const cells = (prepared.value as { args: { entries: Record<string, unknown>[] } }).args.entries;
      assertEquals(cells[50].id, id);
      assertEquals(cells.slice(0, 50), entries.slice(0, 50));
    }
  }
});
