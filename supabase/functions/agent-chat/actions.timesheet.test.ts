import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actAction } from './actAction.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const sheet = '11111111-1111-4111-8111-111111111111';
const project = '22222222-2222-4222-8222-222222222222';
const id = '33333333-3333-4333-8333-333333333333';
const work = '44444444-4444-4444-8444-444444444444';
const args = { timesheet: sheet, weekStart: '2026-12-21', entries: [{ project_id: project, entry_date: '2026-12-21', hours: 7 }] };
const row = { id, project_id: project, entry_date: '2026-12-21', hours: 8, notes: 'keep', work_order_id: work, discipline_id: null };
const workOrderRow = { id: work, org_id: 'org', project_id: project, status: 'Issued', wo_number: 'WO-20261221-001', title: 'Piling' };
type ContextOptions = {
  workOrders?: unknown[];
  workOrderError?: unknown;
  ignoreWorkOrderFilters?: boolean;
  language?: 'en' | 'id';
  workOrderFilters?: unknown[];
};
function context(rows: unknown[] = [row], calls: unknown[] = [], options: ContextOptions = {}) {
  return { userId: 'user', orgId: 'org', role: 'Engineer', language: options.language ?? 'en', featureSwitches: {}, supabase: {
    from: (table: string) => {
      if (table === 'work_orders') return { select: () => {
        const filters: Record<string, unknown> = {};
        const q = {
          eq: (key: string, value: unknown) => { filters[key] = value; options.workOrderFilters?.push([table, key, value]); return q; },
          limit: () => q,
          maybeSingle: async () => {
            if (options.workOrderError) return { data: null, error: options.workOrderError };
            const candidates = options.workOrders ?? [workOrderRow];
            const found = candidates.find((candidate) => {
              if (!candidate || typeof candidate !== 'object') return false;
              const item = candidate as Record<string, unknown>;
              return options.ignoreWorkOrderFilters || (item.id === filters.id && item.project_id === filters.project_id && item.org_id === filters.org_id);
            }) ?? null;
            return { data: found, error: null };
          },
        };
        return q;
      } };
      return { select: () => { const q = { eq: () => q, in: () => q, limit: () => q, maybeSingle: async () => ({ data: table === 'timesheets' ? { id: sheet } : null, error: null }), then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve) }; return q; } };
    },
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
Deno.test('an explicit work order on a new cell is validated, prepared, confirmed and sent to the RPC', async () => {
  const calls: unknown[] = [];
  const entry = { ...args.entries[0], work_order_id: work };
  const input = { ...args, entries: [entry] };
  assertEquals(actAction.validate!({ name: 'save_timesheet_week', args: input }).ok, true);
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], calls));
  if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
  assertEquals(actAction.validatePrepared!(prepared.value).ok, true);
  const result = await actAction.run(prepared.value, context([], calls));
  assertEquals((result as {ok?: boolean}).ok, true);
  assertEquals(calls, [['save_timesheet_week', { p_timesheet_id: sheet, p_week_start_date: args.weekStart, p_upserts: [entry] }]]);
});

Deno.test('a new cell without a work order keeps the legacy payload and reports the exact 3024 refusal', async () => {
  const calls: unknown[] = [];
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args }, context([], calls));
  if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
  const refused = { ...context(), supabase: { rpc: async () => ({ data: null, error: { code: '23514', message: 'Pilih SPK. Proyek ini memakai SPK.' } }) } } as unknown as DeputyContext;
  const result = await actAction.run(prepared.value, refused);
  assertEquals(result, { refused: true, code: '23514', message: 'Pilih SPK. Proyek ini memakai SPK.' });
  const sent: unknown[] = [];
  const ok = await actAction.run(prepared.value, context([], sent));
  assertEquals((ok as {ok?: boolean}).ok, true);
  assertEquals(sent, [['save_timesheet_week', { p_timesheet_id: sheet, p_week_start_date: args.weekStart, p_upserts: args.entries }]]);
});

Deno.test('an explicit work order cannot reattribute an existing cell or silently replace legacy time', async () => {
  const mismatch = { ...args, entries: [{ ...args.entries[0], work_order_id: id }] };
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args: mismatch }, context([row]))).ok, false);
  const legacy = { ...row, work_order_id: null };
  const attributing = { ...args, entries: [{ ...args.entries[0], work_order_id: work }] };
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args: attributing }, context([legacy]))).ok, false);
  const matching = { ...args, entries: [{ ...args.entries[0], work_order_id: work.toUpperCase() }] };
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: matching }, context([row]));
  if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
  const value = prepared.value as { args: { entries: Record<string, unknown>[] } };
  assertEquals([value.args.entries[0].id, value.args.entries[0].work_order_id, value.args.entries[0].original_work_order_id], [id, work, work]);
  assertEquals(actAction.validatePrepared!(prepared.value).ok, true);
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args: attributing }, context([row, { ...row, id: work }]))).ok, false);
  assertEquals((await actAction.prepare!({ name: 'save_timesheet_week', args: attributing }, context([{ ...row, work_order_id: work, id: work }, { ...row, id: sheet }]))).ok, false);
});

Deno.test('raw prepared preimage and insertion fields are refused on a new attributed cell', async () => {
  const entry = { ...args.entries[0], work_order_id: work };
  const input = { name: 'save_timesheet_week', args: { ...args, entries: [entry] } };
  for (const patch of [{ is_new: true }, { discipline_id: null }, { id }, { original_work_order_id: work }, { original_hours: 7 }, { original_notes: null }, { delete: true }]) {
    assertEquals(actAction.validate!({ name: 'save_timesheet_week', args: { ...args, entries: [{ ...entry, ...patch }] } }).ok, false, JSON.stringify(patch));
    assertEquals(actAction.validatePrepared!({ name: 'save_timesheet_week', args: { ...args, entries: [{ ...entry, ...patch }] } }).ok, false, JSON.stringify(patch));
  }
  for (const bad of [{ ...args.entries[0], work_order_id: 'not-a-uuid' }, { ...args.entries[0], work_order_id: null }, { ...args.entries[0], work_order_id: '' }]) {
    assertEquals(actAction.validate!({ name: 'save_timesheet_week', args: { ...args, entries: [bad] } }).ok, false);
    assertEquals(actAction.validatePrepared!({ name: 'save_timesheet_week', args: { ...args, entries: [bad] } }).ok, false);
  }
  assertEquals(actAction.validate!(input).ok, true);
  assertEquals(actAction.validatePrepared!(input).ok, true);
  assertEquals(actAction.validate!({ name: 'save_timesheet_week', args: { weekStart: args.weekStart, entries: [entry] } }).ok, true);
  assertEquals(actAction.validatePrepared!({ name: 'save_timesheet_week', args: { weekStart: args.weekStart, entries: [entry] } }).ok, true);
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
  for (const patch of [{ delete: true }, { is_new: true }, { work_order_id: null }, { work_order_id: id }, { original_work_order_id: id }, { original_hours: '8' }, { unexpected: true }]) {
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
Deno.test('confirmed timesheet summaries show the server-resolved work order by short reference in both languages', async () => {
  const input = { ...args, entries: [{ ...args.entries[0], work_order_id: work }] };
  for (const [language, expected] of [
    ['en', 'Save timesheet week 2026-12-21 · SPK: WO-20261221-001 2026-12-21'],
    ['id', 'Simpan lembar waktu minggu 2026-12-21 · SPK: WO-20261221-001 2026-12-21'],
  ] as const) {
    const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], [], { language }));
    if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
    assertEquals(prepared.summary, expected);
    assertEquals(prepared.summary.length <= 120, true);
  }
});

Deno.test('an explicit new work order is looked up under id, project and caller org', async () => {
  const filters: unknown[] = [];
  const input = { ...args, entries: [{ ...args.entries[0], work_order_id: work }] };
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], [], { workOrderFilters: filters }));
  assertEquals(prepared.ok, true);
  assertEquals(filters, [
    ['work_orders', 'id', work],
    ['work_orders', 'project_id', project],
    ['work_orders', 'org_id', 'org'],
  ]);
});

Deno.test('different work order choices are associated with their dates in the summary', async () => {
  const project2 = '55555555-5555-4555-8555-555555555555';
  const work2 = '66666666-6666-4666-8666-666666666666';
  const entries = [
    { ...args.entries[0], work_order_id: work },
    { ...args.entries[0], project_id: project2, entry_date: '2026-12-22', work_order_id: work2 },
  ];
  const workOrders = [workOrderRow, { id: work2, org_id: 'org', project_id: project2, status: 'Issued', wo_number: 'WO-20261222-002', title: 'Rebar' }];
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: { ...args, entries } }, context([], [], { workOrders }));
  if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
  assertEquals(prepared.summary, 'Save timesheet week 2026-12-21 · SPK: WO-20261221-001 2026-12-21; WO-20261222-002 2026-12-22');
  assertEquals(prepared.summary.length <= 120, true);
});

Deno.test('a draft work order falls back to its title, while a short number keeps a long title out of the chip', async () => {
  const input = { ...args, entries: [{ ...args.entries[0], work_order_id: work }] };
  const draft = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], [], {
    workOrders: [{ ...workOrderRow, status: 'Draft', wo_number: null, title: 'Piling works' }],
  }));
  if (!draft.ok) throw new Error(`prepare refused: ${draft.error.error}`);
  assertEquals(draft.summary, 'Save timesheet week 2026-12-21 · SPK: Piling works 2026-12-21');
  const numbered = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], [], {
    workOrders: [{ ...workOrderRow, title: 'A very long work order title '.repeat(10) }],
  }));
  if (!numbered.ok) throw new Error(`prepare refused: ${numbered.error.error}`);
  assertEquals(numbered.summary, 'Save timesheet week 2026-12-21 · SPK: WO-20261221-001 2026-12-21');
});

Deno.test('a new sheet resolves its explicit work order before approval too', async () => {
  const input = { weekStart: args.weekStart, entries: [{ ...args.entries[0], work_order_id: work }] };
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], [], { language: 'id' }));
  if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
  assertEquals(prepared.summary, 'Simpan lembar waktu minggu 2026-12-21 · SPK: WO-20261221-001 2026-12-21');
});

Deno.test('work order lookup failures and unusable orders refuse in the caller language with the Timesheets route', async () => {
  for (const [language, expected] of [
    ['en', 'Unable to confirm this work order. Open Timesheets (/timesheets) to enter it there.'],
    ['id', 'Tidak dapat memastikan SPK ini. Buka Lembar waktu (/timesheets) untuk mengisinya di sana.'],
  ] as const) {
    const input = { ...args, entries: [{ ...args.entries[0], work_order_id: work }] };
    const cases: ContextOptions[] = [
      { language, workOrderError: { message: 'offline' } },
      { language, workOrders: [{ ...workOrderRow, status: 'Cancelled' }] },
      { language, workOrders: [{ ...workOrderRow, org_id: 'other-org' }] },
      { language, workOrders: [{ ...workOrderRow, project_id: '55555555-5555-4555-8555-555555555555' }] },
      { language, ignoreWorkOrderFilters: true, workOrders: [{ ...workOrderRow, org_id: 'other-org' }] },
      { language, ignoreWorkOrderFilters: true, workOrders: [{ ...workOrderRow, project_id: '55555555-5555-4555-8555-555555555555' }] },
      { language, ignoreWorkOrderFilters: true, workOrders: [{ status: 'Issued', title: 'Unbound order' }] },
      { language, workOrders: [{ ...workOrderRow, id: '66666666-6666-4666-8666-666666666666' }] },
    ];
    for (const options of cases) {
      const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: input }, context([], [], options));
      assertEquals(prepared.ok, false, JSON.stringify(options));
      if (!prepared.ok) assertEquals(prepared.error.error, expected);
    }
  }
});

Deno.test('unrepresentable work order choices refuse safely in both languages', async () => {
  const project2 = '55555555-5555-4555-8555-555555555555';
  const work2 = '66666666-6666-4666-8666-666666666666';
  for (const [language, expected] of [
    ['en', 'The work order choices cannot be shown fully here. Open Timesheets (/timesheets) to enter them there.'],
    ['id', 'Pilihan SPK tidak dapat ditampilkan lengkap di sini. Buka Lembar waktu (/timesheets) untuk mengisinya di sana.'],
  ] as const) {
    const longInput = { ...args, entries: [{ ...args.entries[0], work_order_id: work }] };
    const longTitle = await actAction.prepare!({ name: 'save_timesheet_week', args: longInput }, context([], [], {
      language, workOrders: [{ ...workOrderRow, wo_number: null, title: 'Very long work order title '.repeat(8) }],
    }));
    assertEquals(longTitle.ok, false);
    if (!longTitle.ok) assertEquals(longTitle.error.error, expected);

    const sameDay = { ...args, entries: [
      { ...args.entries[0], work_order_id: work },
      { ...args.entries[0], project_id: project2, work_order_id: work2 },
    ] };
    const workOrders = [workOrderRow, { id: work2, org_id: 'org', project_id: project2, status: 'Issued', wo_number: 'WO-2', title: 'Rebar' }];
    const ambiguous = await actAction.prepare!({ name: 'save_timesheet_week', args: sameDay }, context([], [], { language, workOrders }));
    assertEquals(ambiguous.ok, false);
    if (!ambiguous.ok) assertEquals(ambiguous.error.error, expected);

    const duplicateLabels = { ...args, entries: [
      { ...args.entries[0], work_order_id: work },
      { ...args.entries[0], entry_date: '2026-12-22', work_order_id: work2 },
    ] };
    const unnumbered = [
      { ...workOrderRow, wo_number: null, title: 'Same title' },
      { id: work2, org_id: 'org', project_id: project, status: 'Issued', wo_number: null, title: 'Same title' },
    ];
    const duplicate = await actAction.prepare!({ name: 'save_timesheet_week', args: duplicateLabels }, context([], [], { language, workOrders: unnumbered }));
    assertEquals(duplicate.ok, false);
    if (!duplicate.ok) assertEquals(duplicate.error.error, expected);
  }
});

Deno.test('an existing cell with matching explicit work order keeps legacy confirmation and needs no lookup', async () => {
  const matching = { ...args, entries: [{ ...args.entries[0], work_order_id: work.toUpperCase() }] };
  const prepared = await actAction.prepare!({ name: 'save_timesheet_week', args: matching }, context([row], [], { workOrderError: { message: 'lookup must not run' } }));
  if (!prepared.ok) throw new Error(`prepare refused: ${prepared.error.error}`);
  assertEquals(prepared.summary, 'Save timesheet week 2026-12-21');
});
