import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildSitePayload } from './catalog/sitePayload.ts';
import { withStoredLineIds } from './catalog/siteLines.ts';
import { runStockDraft } from './catalog/customs/stockDraft.ts';
import { runExpenseClaim } from './catalog/customs/expenseClaim.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { buildPayload, runCatalogAction } from './catalog/actRunner.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { actionVisible } from './catalog/visible.ts';
import { actAction } from './actAction.ts';

Deno.test('AC-ACG-030 material request uses the app header and lines', () => {
  assertEquals(buildSitePayload('save_material_request_draft', { workOrder: 'wo', neededBy: '2026-01-01', lines: [{ item: 'item', quantity: 2, reason: 'needed' }] }, 'request-id'), {
    p_request_id: null, p_header: { work_order_id: 'wo', needed_by: '2026-01-01', to_warehouse_id: null, note: null },
    p_lines: [{ item_id: 'item', quantity: 2, over_plan_reason: 'needed' }], p_client_request_id: 'request-id',
  });
});

Deno.test('AC-ACG-030 catalog runner sends the generated material request payload to the RPC', async () => {
  const calls: unknown[] = [];
  const ctx = { supabase: { rpc: async (name: string, payload: unknown) => { calls.push([name, payload]); return { data: 'request', error: null }; } } } as unknown as DeputyContext;
  const action = CATALOG.actions.find((item) => item.name === 'save_material_request_draft')!;
  const args = { workOrder: 'wo', neededBy: '2026-01-01', lines: [{ item: 'item', quantity: 2, reason: 'needed' }] };
  assertEquals(await runCatalogAction(action, args, ctx, 'request-id'), { ok: true, id: 'request', link: '/material-requests/:id' });
  assertEquals(calls, [['mrq_save_draft', buildSitePayload(action.name, args, 'request-id')]]);
});

Deno.test('AC-ACG-030 stock create is a draft and uses the caller RPC', async () => {
  const calls: unknown[] = [];
  const ctx = { supabase: { rpc: async (name: string, payload: unknown) => { calls.push([name, payload]); return { data: 'doc', error: null }; } } } as unknown as DeputyContext;
  assertEquals(await runStockDraft({ kind: 'receive', warehouseId: 'wh', lines: [{ itemId: 'item', quantity: '2' }] }, ctx, 'req'), { ok: true, id: 'doc', link: '/stock/:id' });
  assertEquals(calls, [['create_stock_document', { p_header: { kind: 'receive', warehouse_id: 'wh' }, p_lines: [{ item_id: 'item', quantity: '2' }], p_post: false, p_client_request_id: 'req' }]]);
});

Deno.test('AC-ACG-030 expense draft says that the claim is saved when its lines are refused', async () => {
  const calls: string[] = [];
  const ctx = { supabase: { from: (table: string) => ({ insert: () => ({ select: () => table === 'expense_claims' ? { single: async () => { calls.push(table); return { data: { id: 'claim' }, error: null }; } } : Promise.resolve().then(() => { calls.push(table); return { data: null, error: { message: 'refused' } }; }) }) }) } } as unknown as DeputyContext;
  const result = await runExpenseClaim({ title: 'Claim', purpose: 'Materials', project: 'project', budgetCategory: 'category', lines: [{ date: '2026-01-01', type: 'travel', description: 'Trip', amount: 1 }] }, ctx);
  assertEquals(result, { partial: true, id: 'claim', link: '/expenses/:id', message: 'The claim was created without its lines (refused). Open the claim and add them there.' });
  assertEquals(calls, ['expense_claims', 'expense_claim_lines']);
});

Deno.test('AC-ACG-030 expense draft returns the created claim', async () => {
  const ctx = { supabase: { from: (table: string) => ({ insert: () => ({ select: () => table === 'expense_claims' ? { single: async () => ({ data: { id: 'claim' }, error: null }) } : Promise.resolve({ data: [], error: null }) }) }) } } as unknown as DeputyContext;
  const result = await runExpenseClaim({ title: 'Claim', lines: [{ date: '2026-01-01', type: 'Travel', description: 'Trip', amount: 1 }] }, ctx);
  assertEquals(result, { ok: true, id: 'claim', link: '/expenses/:id', message: 'Add receipt photos in the app.' });
});

Deno.test('AC-ACG-030 site report uses the app draft payload', () => {
  assertEquals(buildSitePayload('save_site_report_draft', { workOrder: 'wo', workDate: '2026-01-01', progress: [], idle: [], consumables: [] }, 'request-id'), {
    p: { id: null, client_request_id: 'request-id', work_order_id: 'wo', work_date: '2026-01-01', variant_id: null, start_time: null, end_time: null, weather_id: null, weather_note: null, note: null, progress: [], idle: [], consumables: [] },
  });
});

Deno.test('F2 the site report draft carries the foreman only when given', () => {
  const given = buildSitePayload('save_site_report_draft', { workOrder: 'wo', workDate: '2026-01-01', foreman: 'person', progress: [], idle: [], consumables: [] }, 'req') as { p: Record<string, unknown> };
  assertEquals(given.p.foreman_person_id, 'person');
  const absent = buildSitePayload('save_site_report_draft', { workOrder: 'wo', workDate: '2026-01-01', progress: [], idle: [], consumables: [] }, 'req') as { p: Record<string, unknown> };
  assertEquals('foreman_person_id' in absent.p, false);
});

Deno.test('#3952 a progress line carries its standard fields only when given: a key left out keeps the stored value, an empty one clears it', () => {
  const p = buildSitePayload('save_site_report_draft', { workOrder: 'wo', workDate: '2026-01-01', progress: [
    { id: 'a', subArea: 'Bengkel B', scopeOfWork: '', remark: 'Rain' },
    { id: 'b' },
  ], idle: [], consumables: [] }, 'req') as { p: { progress: Record<string, unknown>[] } };
  assertEquals(p.p.progress[0].sub_area, 'Bengkel B');
  assertEquals(p.p.progress[0].scope_of_work, null);
  assertEquals(p.p.progress[0].remark, 'Rain');
  assertEquals('sub_area' in p.p.progress[1] || 'scope_of_work' in p.p.progress[1] || 'remark' in p.p.progress[1] || 'extra' in p.p.progress[1], false);
});

Deno.test('#3952 a save by the assistant sends no column values, so the stored ones stay (a missing key keeps them)', () => {
  const stored = [
    { id: 'a', position: 1, work_order_line_id: 'item-1', description: null, removed: false, sub_stage: null },
    { id: 'b', position: 2, work_order_line_id: null, description: 'Help unload material', removed: false, sub_stage: 'Stage B', section_id: 'sec-1' },
  ];
  const merged = withStoredLineIds([{ workOrderLineId: 'item-1', quantity: '34' }], stored);
  const payload = buildSitePayload('save_site_report_draft', { workOrder: 'wo', workDate: '2026-01-01', report: 'r1', expectedRevision: 'rev', progress: merged!.lines, idle: [], consumables: [] }, 'req') as { p: { progress: Record<string, unknown>[] } };
  assertEquals(payload.p.progress.map((l) => l.id), ['a', 'b']);
  for (const line of payload.p.progress) for (const key of ['extra', 'sub_area', 'scope_of_work', 'remark']) assertEquals(key in line, false);
});

Deno.test('#3952 a really new line gets no id and carries no column values', () => {
  const stored = [{ id: 'a', position: 1, work_order_line_id: 'item-1', description: null, removed: false, sub_stage: null }];
  const merged = withStoredLineIds([{ workOrderLineId: 'item-1', quantity: '34' }, { workOrderLineId: 'item-2', quantity: '5' }], stored);
  const payload = buildSitePayload('save_site_report_draft', { workOrder: 'wo', workDate: '2026-01-01', report: 'r1', expectedRevision: 'rev', progress: merged!.lines, idle: [], consumables: [] }, 'req') as { p: { progress: Record<string, unknown>[] } };
  const fresh = payload.p.progress.find((l) => l.work_order_line_id === 'item-2')!;
  assertEquals('id' in fresh, false);
  assertEquals('extra' in fresh, false);
  assertEquals(payload.p.progress.find((l) => l.work_order_line_id === 'item-1')!.id, 'a');
});

Deno.test('AC-ACG-030 quantity change maps the app lines and approval id', () => {
  assertEquals(buildSitePayload('raise_quantity_change', { workOrder: 'wo', lines: [{ boqItemId: 'line', requestedQuantity: '2', reason: 'change' }] }, 'request-id'), {
    p_work_order_id: 'wo', p_client_request_id: 'request-id', p_lines: [{ boq_item_id: 'line', requested_quantity: '2', reason: 'change' }], p_note: null,
  });
});

Deno.test('AC-ACG-030 simple site entries match their app payloads', () => {
  const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ['submit_material_request', { request: 'id' }, { p_request_id: 'id', p_client_request_id: 'request-id' }],
    ['submit_site_report', { report: 'id' }, { p_report: 'id' }],
    ['create_incident', { incident_date: '2026-01-01', type: 'Near miss', severity: 'Low' }, { incident_date: '2026-01-01', type: 'Near miss', severity: 'Low' }],
    ['save_equipment_usage', { entry: { asset_id: 'asset', project_id: 'project', work_date: '2026-01-01', quantity: 1, unit: 'hours', kind: 'work' } }, { p_entry: { asset_id: 'asset', project_id: 'project', work_date: '2026-01-01', quantity: 1, unit: 'hours', kind: 'work' } }],
    ['submit_equipment_usage', { usage: 'id' }, { p_id: 'id', p_to: 'Submitted' }],
    ['submit_quantity_change', { request: 'id' }, { p_request_id: 'id' }],
    ['submit_expense_claim', { claim: 'id' }, { p_id: 'id', p_to: 'Submitted' }],
  ];
  for (const [name, input, expected] of cases) {
    const action = CATALOG.actions.find((entry) => entry.name === name)!;
    assertEquals(buildPayload(action, input, 'request-id'), expected, name);
  }
});

Deno.test('AC-ACG-029 quantity changes use the role group of the database RPCs', () => {
  for (const name of ['raise_quantity_change', 'submit_quantity_change']) {
    const action = CATALOG.actions.find((entry) => entry.name === name)!;
    assertEquals(actionVisible(action, { role: 'Engineer', switches: null }), false);
    for (const role of ['Admin', 'Executive', 'Project Manager', 'Finance']) assertEquals(actionVisible(action, { role, switches: null }), true);
  }
});

Deno.test('AC-ACG-030 stock edit uses save draft without a post flag', async () => {
  const calls: unknown[] = [];
  const ctx = { supabase: { rpc: async (name: string, payload: unknown) => { calls.push([name, payload]); return { data: null, error: null }; } } } as unknown as DeputyContext;
  assertEquals(await runStockDraft({ document: 'doc', kind: 'receive', warehouseId: 'wh', lines: [{ itemId: 'item', quantity: '2' }] }, ctx, 'req'), { ok: true, id: 'doc', link: '/stock/:id' });
  assertEquals(calls, [['save_stock_draft', { p_document_id: 'doc', p_header: { kind: 'receive', warehouse_id: 'wh' }, p_lines: [{ item_id: 'item', quantity: '2' }] }]]);
});

// #3570: changing an existing site report needs the stored revision; the database refuses one without it.
const REPORT = '11111111-1111-4111-8111-111111111111';
const WORK_ORDER = '22222222-2222-4222-8222-222222222222';
const siteArgs = { workOrder: WORK_ORDER, workDate: '2026-01-01', progress: [], idle: [], consumables: [] };
const readerCtx = (rows: Record<string, unknown>, rpcCalls: unknown[] = []) => ({
  role: 'Engineer', featureSwitches: {},
  supabase: {
    from: (table: string) => ({ select: () => { const q: Record<string, unknown> = { eq: () => q, maybeSingle: async () => ({ data: rows[table] ?? null, error: null }) }; return q; } }),
    rpc: async (name: string, payload: unknown) => { rpcCalls.push([name, payload]); return { data: null, error: { code: 'DS002', message: 'DSR_STALE: x' } }; },
  },
}) as unknown as DeputyContext;

Deno.test('#3570 the site report payload carries the revision only for an existing report', () => {
  const withRevision = buildSitePayload('save_site_report_draft', { ...siteArgs, report: REPORT, expectedRevision: 'rev-1' }, 'req') as { p: Record<string, unknown> };
  assertEquals(withRevision.p.expected_revision, 'rev-1');
  const create = buildSitePayload('save_site_report_draft', { ...siteArgs, expectedRevision: 'rev-1' }, 'req') as { p: Record<string, unknown> };
  assertEquals('expected_revision' in create.p, false);
});

Deno.test('#3570 preparing a change to an existing report reads the stored revision and ignores one the model supplied', async () => {
  const ctx = readerCtx({ daily_site_reports: { updated_at: '2026-01-01T10:00:00Z' }, work_orders: { title: 'WO' } });
  const prepared = await actAction.prepare!({ name: 'save_site_report_draft', args: { ...siteArgs, report: REPORT, expectedRevision: 'forged' } }, ctx);
  if (!prepared.ok) throw new Error('expected a prepared change');
  assertEquals((prepared.value as { args: Record<string, unknown> }).args.expectedRevision, '2026-01-01T10:00:00Z');
  assertEquals(actAction.validatePrepared!(prepared.value).ok, true);
});

Deno.test('#3570 a report whose revision cannot be read is not prepared, so no unguarded update is approved', async () => {
  const prepared = await actAction.prepare!({ name: 'save_site_report_draft', args: { ...siteArgs, report: REPORT } }, readerCtx({ work_orders: { title: 'WO' } }));
  assertEquals(prepared.ok, false);
});

Deno.test('#3570 creating a report carries no revision, even a supplied one', async () => {
  const prepared = await actAction.prepare!({ name: 'save_site_report_draft', args: { ...siteArgs, expectedRevision: 'forged' } }, readerCtx({ work_orders: { title: 'WO' } }));
  if (!prepared.ok) throw new Error('expected a prepared change');
  assertEquals('expectedRevision' in (prepared.value as { args: Record<string, unknown> }).args, false);
});

Deno.test('#3570 a stale refusal is reported as unsaved and is not replayed', async () => {
  const calls: unknown[] = [];
  const action = CATALOG.actions.find((item) => item.name === 'save_site_report_draft')!;
  const result = await runCatalogAction(action, { ...siteArgs, report: REPORT, expectedRevision: 'old' }, readerCtx({}, calls), 'req') as { refused?: boolean; message?: string; code?: string };
  assertEquals(result.refused, true);
  assertEquals(result.code, 'DS002');
  assertEquals(result.message?.includes('Nothing was saved'), true);
  assertEquals(calls.length, 1);
});

Deno.test('#3951 the site report payload carries the line id and the description, and an activity line has no item or quantity', () => {
  const payload = buildSitePayload('save_site_report_draft', { ...siteArgs, report: REPORT, progress: [
    { id: 'line-1', workOrderLineId: 'item-1', quantity: '34' }, { id: 'line-2', description: 'Help unload material' },
  ] }, 'req') as { p: { progress: Record<string, unknown>[] } };
  assertEquals(payload.p.progress[0], { id: 'line-1', work_order_line_id: 'item-1', sub_stage: null, quantity: '34' });
  assertEquals(payload.p.progress[1], { id: 'line-2', work_order_line_id: null, sub_stage: null, quantity: null, description: 'Help unload material' });
});

Deno.test('#3951 a line without an id takes the id of the stored line with the same item and stage, and an activity line is sent back with all its fields', () => {
  const stored = [
    { id: 'a', position: 1, work_order_line_id: 'item-1', description: null, removed: false },
    { id: 'b', position: 2, work_order_line_id: null, description: 'Help unload material', removed: false, sub_stage: 'Stage B', section_id: 'sec-1' },
    { id: 'c', position: 3, work_order_line_id: 'item-2', description: null, removed: true },
  ];
  const merged = withStoredLineIds([{ workOrderLineId: 'item-1', quantity: '34' }], stored);
  assertEquals(merged, { lines: [{ workOrderLineId: 'item-1', quantity: '34', id: 'a' }, { id: 'b', description: 'Help unload material', subStage: 'Stage B', sectionId: 'sec-1' }], removed: [] });
});

Deno.test('#3951 a position alone never gives an id: another item at the same position is a new line and the stored line is named as removed', () => {
  const stored = [{ id: 'a', position: 1, work_order_line_id: 'item-1', description: null, removed: false }];
  const out = withStoredLineIds([{ workOrderLineId: 'item-9', quantity: '5' }], stored);
  assertEquals(out?.lines, [{ workOrderLineId: 'item-9', quantity: '5' }]);
  assertEquals(out?.removed.map((l) => l.id), ['a']);
  assertEquals(withStoredLineIds([{ id: 'a', workOrderLineId: 'item-1', quantity: '5' }], stored), { lines: [{ id: 'a', workOrderLineId: 'item-1', quantity: '5' }], removed: [] });
});

Deno.test('#3951 two lines with the same item match in order only when both sides hold two', () => {
  const stored = [
    { id: 'a', position: 1, work_order_line_id: 'item-1', description: null, removed: false },
    { id: 'b', position: 2, work_order_line_id: 'item-1', description: null, removed: false },
  ];
  const two = withStoredLineIds([{ workOrderLineId: 'item-1', quantity: '1' }, { workOrderLineId: 'item-1', quantity: '2' }], stored);
  assertEquals(two?.lines.map((l) => l.id), ['a', 'b']);
  const one = withStoredLineIds([{ workOrderLineId: 'item-1', quantity: '1' }], stored);
  assertEquals(one?.lines, [{ workOrderLineId: 'item-1', quantity: '1' }]);
  assertEquals(one?.removed.map((l) => l.id), ['a', 'b']);
});

Deno.test('#3951 lines of the same item with another stage do not take each other\'s ids', () => {
  const stored = [{ id: 'a', position: 1, work_order_line_id: 'item-1', sub_stage: 'S1', description: null, removed: false }];
  const out = withStoredLineIds([{ workOrderLineId: 'item-1', subStage: 'S2', quantity: '1' }], stored);
  assertEquals(out?.lines, [{ workOrderLineId: 'item-1', subStage: 'S2', quantity: '1' }]);
});

Deno.test('#3951 the assistant adds no line without a contract item or a quantity', () => {
  assertEquals(withStoredLineIds([{ description: 'Pasang klem', quantity: '3' }], []), null);
  assertEquals(withStoredLineIds([{ workOrderLineId: 'item-1' }], []), null);
});

Deno.test('#3951 preparing a change to a report with lines sends the stored line ids', async () => {
  const ITEM = '33333333-3333-4333-8333-333333333333';
  const LINE = '44444444-4444-4444-8444-444444444444';
  const stored = [{ id: LINE, position: 1, work_order_line_id: ITEM, description: null, removed: false }];
  const ctx = {
    role: 'Engineer', featureSwitches: {},
    supabase: { from: (table: string) => ({ select: () => {
      const q: Record<string, unknown> = {
        eq: () => q,
        order: () => ({ limit: async () => ({ data: table === 'dsr_progress_lines' ? stored : null, error: null }) }),
        maybeSingle: async () => ({ data: table === 'daily_site_reports' ? { updated_at: '2026-01-01T10:00:00Z' } : { title: 'WO' }, error: null }),
      };
      return q;
    } }) },
  } as unknown as DeputyContext;
  const prepared = await actAction.prepare!({ name: 'save_site_report_draft', args: { ...siteArgs, report: REPORT, progress: [{ workOrderLineId: ITEM, quantity: '34' }] } }, ctx);
  if (!prepared.ok) throw new Error('expected a prepared change');
  assertEquals((prepared.value as { args: { progress: unknown[] } }).args.progress, [{ workOrderLineId: ITEM, quantity: '34', id: LINE }]);
});

Deno.test('#3951 the text the person approves names each stored line the save will remove, in both languages', async () => {
  const ITEM = '33333333-3333-4333-8333-333333333333';
  const OTHER = '55555555-5555-4555-8555-555555555555';
  const stored = [
    { id: '44444444-4444-4444-8444-444444444444', position: 1, work_order_line_id: ITEM, description: null, removed: false, work_order_lines: { boq_items: { item_code: 'A1', description: 'Steel pipe' } } },
    { id: '66666666-6666-4666-8666-666666666666', position: 2, work_order_line_id: OTHER, description: null, removed: false, work_order_lines: { boq_items: { item_code: 'B2', description: 'Cable' } } },
  ];
  const ctxFor = (language: string) => ({
    role: 'Engineer', featureSwitches: {}, language,
    supabase: { from: (table: string) => ({ select: () => {
      const q: Record<string, unknown> = {
        eq: () => q,
        order: () => ({ limit: async () => ({ data: table === 'dsr_progress_lines' ? stored : null, error: null }) }),
        maybeSingle: async () => ({ data: table === 'daily_site_reports' ? { updated_at: '2026-01-01T10:00:00Z' } : { title: 'WO', name: 'P' }, error: null }),
      };
      return q;
    } }) },
  }) as unknown as DeputyContext;
  const input = { name: 'save_site_report_draft', args: { ...siteArgs, report: REPORT, progress: [{ workOrderLineId: ITEM, quantity: '34' }] } };
  const en = await actAction.prepare!(input, ctxFor('en'));
  const id = await actAction.prepare!(input, ctxFor('id'));
  if (!en.ok || !id.ok) throw new Error('expected a prepared change');
  assertEquals(en.summary?.endsWith(' Lines that will be removed: B2 · Cable.'), true);
  assertEquals(id.summary?.endsWith(' Baris yang dihapus: B2 · Cable.'), true);
});
