import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildSitePayload } from './catalog/sitePayload.ts';
import { runStockDraft } from './catalog/customs/stockDraft.ts';
import { runExpenseClaim } from './catalog/customs/expenseClaim.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { buildPayload, runCatalogAction } from './catalog/actRunner.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import { actionVisible } from './catalog/visible.ts';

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

Deno.test('AC-ACG-030 expense draft reports a refused line insert', async () => {
  const calls: string[] = [];
  const ctx = { supabase: { from: (table: string) => ({ insert: () => ({ select: () => table === 'expense_claims' ? { single: async () => { calls.push(table); return { data: { id: 'claim' }, error: null }; } } : Promise.resolve().then(() => { calls.push(table); return { data: null, error: { message: 'refused' } }; }) }) }) } } as unknown as DeputyContext;
  const result = await runExpenseClaim({ title: 'Claim', purpose: 'Materials', project: 'project', budgetCategory: 'category', lines: [{ date: '2026-01-01', type: 'travel', description: 'Trip', amount: 1 }] }, ctx);
  assertEquals(result, { refused: true, message: 'refused' });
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
