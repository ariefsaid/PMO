import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => {
  const queue: Array<{ data: unknown; error: unknown }> = [];
  const tagQueue: Array<{ data: unknown; error: unknown }> = [];
  const builder: Record<string, unknown> = {};
  for (const n of ['select', 'not', 'order', 'range']) builder[n] = () => builder;
  builder.then = (resolve: (v: unknown) => unknown) => resolve(tagQueue.shift() ?? { data: [], error: null });
  const from = vi.fn(() => builder);
  const rpc = vi.fn(async () => queue.shift() ?? { data: null, error: null });
  return { rpc, queue, from, tagQueue };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));

import { getProjectConsumption, getStockAtRisk, getStockLedgerAll, getStockLedgerPage, getStockOnHand, getStockOnHandPage } from './stockReports';

const row = (seq: number) => ({ seq, id: `id${seq}`, document_id: 'd', document_number: 'R-1', document_status: 'Posted', kind: 'receive', posted_at: 't', occurred_on: '2026-10-01', posted_by: 'u', actor_name: 'A', item_id: 'i', item_code: 'C', item_name: 'N', unit_code: 'bag', warehouse_id: 'w', warehouse_code: 'W', project_id: null, project_name: null, boq_item_id: null, boq_item_code: null, qty_delta: '1', qty_after: '1' });

const onHandRow = (itemId: string) => ({ item_id: itemId, item_code: 'C', item_name: 'N', unit_code: 'bag', whole_only: true, warehouse_id: 'w', warehouse_code: 'W', warehouse_name: 'Wh', warehouse_kind: 'site', qty_on_hand: '70' });

beforeEach(() => { h.queue.length = 0; h.tagQueue.length = 0; h.rpc.mockClear(); h.from.mockClear(); });

describe('stockReports DAL', () => {
  it('2879 the page read sends the filters as the server names them and maps the page, its tag word and the summary', async () => {
    h.queue.push({ data: {
      rows: [{ ...onHandRow('i1'), tag_name: 'Client supplied', vendor_name: 'V', value_on_hand: '350', avg_cost: '5' }, onHandRow('i2')],
      page: 2, total: 40, all_total: 90, items: 30, warehouses: 3, central: 12, total_value: '1200.5', tags: ['Client supplied'], shared_names: ['Site'],
    }, error: null });
    const page = await getStockOnHandPage({ warehouseId: 'w', includeZero: true, search: 'cem', tag: 'Client supplied', page: 3, pageSize: 25 });
    expect(h.rpc).toHaveBeenCalledWith('get_stock_on_hand_page', { p_warehouse_id: 'w', p_include_zero: true, p_search: 'cem', p_tag: 'Client supplied', p_page: 3, p_page_size: 25 });
    expect(page).toMatchObject({ page: 2, total: 40, allTotal: 90, items: 30, warehouses: 3, central: 12, totalValue: '1200.5', tags: ['Client supplied'], sharedNames: ['Site'] });
    expect(page.rows[0]).toMatchObject({ tagName: 'Client supplied', vendorName: 'V', valueOnHand: '350', avgCost: '5' });
    expect('tagName' in page.rows[1]).toBe(false);
    expect(h.from).not.toHaveBeenCalled();   // the tag word arrives with the page: no second read
  });

  it('3179 the page read sends the type and the below-level view, and maps the site count and each row\'s level', async () => {
    h.queue.push({ data: { rows: [{ ...onHandRow('i1'), reorder_level: '100', reorder_quantity: null }, onHandRow('i2')], page: 1, total: 2, all_total: 2, items: 2, warehouses: 1, central: 0, site: 2, tags: [], shared_names: [] }, error: null });
    const page = await getStockOnHandPage({ kind: 'site', below: true, page: 1, pageSize: 25 });
    expect(h.rpc).toHaveBeenCalledWith('get_stock_on_hand_page', { p_kind: 'site', p_below: true, p_page: 1, p_page_size: 25 });
    expect(page.site).toBe(2);
    expect(page.rows[0]).toMatchObject({ reorderLevel: '100', reorderQuantity: null });
    expect('reorderLevel' in page.rows[1]).toBe(false);
    h.queue.push({ data: { rows: [], total: 0 }, error: null });
    expect('site' in (await getStockOnHandPage({ page: 1, pageSize: 25 }))).toBe(false);   // a server without the count: not known, never 0
  });

  it('reads the stock page using the supplied session client', async () => {
    const scoped = { rpc: vi.fn().mockResolvedValue({ data: { rows: [] }, error: null }) };
    await getStockOnHandPage({ page: 1, pageSize: 25 }, scoped as never);
    expect(scoped.rpc).toHaveBeenCalledWith('get_stock_on_hand_page', expect.objectContaining({ p_page: 1, p_page_size: 25 }));
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('2879 a reader the server sends no cost to gets no value keys and no total value; a failed read throws', async () => {
    h.queue.push({ data: { rows: [onHandRow('i')], page: 1, total: 1, all_total: 1, items: 1, warehouses: 1, central: 0, total_value: null, tags: [], shared_names: [] }, error: null });
    const page = await getStockOnHandPage({ page: 1, pageSize: 25 });
    expect('totalValue' in page).toBe(false);
    expect('valueOnHand' in page.rows[0]).toBe(false);
    h.queue.push({ data: null, error: { message: 'boom', code: 'P0001' } });
    await expect(getStockOnHandPage({ page: 1, pageSize: 25 })).rejects.toBeInstanceOf(AppError);
  });

  it('FR-STK-040 on hand maps rows to camelCase and omits cost keys the server omitted', async () => {
    h.queue.push({ data: [onHandRow('i')], error: null });
    const rows = await getStockOnHand({ warehouseId: 'w' });
    expect(h.rpc).toHaveBeenCalledWith('get_stock_on_hand', { p_warehouse_id: 'w' });
    expect(rows[0]).toMatchObject({ itemCode: 'C', qtyOnHand: '70', wholeOnly: true });
    expect('valueOnHand' in rows[0]).toBe(false);
  });

  it('FR-SSW-010 on hand marks a tagged item with the organisation’s tag and leaves an ordinary item unmarked', async () => {
    h.queue.push({ data: [onHandRow('i1'), onHandRow('i2')], error: null });
    h.tagQueue.push({ data: [{ id: 'i1', tag: { name: 'Client supplied' } }], error: null });
    const rows = await getStockOnHand({});
    expect(rows[0].tagName).toBe('Client supplied');
    expect('tagName' in rows[1]).toBe(false);
  });

  it('FR-SSW-010 the tag read starts with the balance read, not after it (speed #3014: the screen waited for one before asking for the other)', async () => {
    let release!: (v: { data: unknown; error: unknown }) => void;
    h.rpc.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    h.tagQueue.push({ data: [{ id: 'i1', tag: { name: 'Client supplied' } }], error: null });
    const pending = getStockOnHand({});
    expect(h.from).toHaveBeenCalledWith('stock_items');
    release({ data: [onHandRow('i1')], error: null });
    expect((await pending)[0].tagName).toBe('Client supplied');
  });

  it('FR-SSW-010 an empty balance read marks nothing, and a failed balance read still throws its own error', async () => {
    h.queue.push({ data: [], error: null });
    expect(await getStockOnHand({})).toEqual([]);
    h.tagQueue.push({ data: null, error: { message: 'tags down' } });
    h.queue.push({ data: null, error: { message: 'boom', code: 'P0001' } });
    await expect(getStockOnHand({})).rejects.toMatchObject({ message: expect.stringContaining('boom') });
  });

  it('FR-STK-041 the trace page marks the configured tag and leaves an ordinary row unmarked', async () => {
    h.queue.push({ data: { rows: [row(2), { ...row(1), item_id: 'i-plain' }], next_before_seq: null }, error: null });
    h.tagQueue.push({ data: [{ id: 'i', tag: { name: 'Client supplied' } }], error: null });
    const page = await getStockLedgerPage({});
    expect(page.rows[0].tagName).toBe('Client supplied');
    expect('tagName' in page.rows[1]).toBe(false);
  });

  it('FR-STK-041 the trace follows next_before_seq until null and returns every page once', async () => {
    h.queue.push({ data: { rows: [row(9), row(8)], next_before_seq: 8 }, error: null });
    h.queue.push({ data: { rows: [row(7), row(6)], next_before_seq: 6 }, error: null });
    h.queue.push({ data: { rows: [row(5)], next_before_seq: null }, error: null });
    const all = await getStockLedgerAll({ itemId: 'i' });
    expect(all.map((r) => r.seq)).toEqual([9, 8, 7, 6, 5]);
    expect(h.rpc).toHaveBeenCalledTimes(3);
    expect(h.rpc.mock.calls[1]).toEqual(['get_stock_ledger', expect.objectContaining({ p_before_seq: 8, p_item_id: 'i' })]);
  });

  it('a page carries its cursor', async () => {
    h.queue.push({ data: { rows: [row(3)], next_before_seq: 3 }, error: null });
    const p = await getStockLedgerPage({ projectId: 'p', limit: 50 });
    expect(p.nextBeforeSeq).toBe(3);
    expect(h.rpc.mock.calls[0]).toEqual(['get_stock_ledger', { p_project_id: 'p', p_limit: 50 }]);
  });

  it('FR-STK-044 the trace throws STK_TOO_MANY at the page cap instead of truncating', async () => {
    for (let i = 0; i < 5; i++) h.queue.push({ data: { rows: [row(100 - i)], next_before_seq: 100 - i }, error: null });
    await expect(getStockLedgerAll({}, { maxPages: 3 })).rejects.toMatchObject({ code: 'STK_TOO_MANY' });
  });

  it('FR-STK-044 a failed report RPC throws; it never resolves to an empty array', async () => {
    h.queue.push({ data: null, error: { message: 'boom', code: '500' } });
    await expect(getStockOnHand({})).rejects.toBeInstanceOf(AppError);
  });

  it('FR-STK-042 the consumption report calls the RPC with the range and keeps every quantity a string', async () => {
    h.queue.push({ data: {
      project_id: 'p', from: '2026-09-01', to: '2026-11-30',
      months: [{ month: '2026-10-01', boq_item_id: 'b', boq_item_code: 'W-1', boq_description: 'Slab', item_id: 'i', item_code: 'CEM', item_name: 'Cement', unit_code: 'bag', issued: '45', returned: '3', net_consumed: '42', issued_by: ['A'], net_value: '420.00' }],
      allowances: [{ id: 'a', boq_item_id: 'b', boq_item_code: 'W-1', boq_description: 'Slab', item_id: 'i', item_code: 'CEM', item_name: 'Cement', unit_code: 'bag', planned_quantity: '40', net_to_date: '42', variance: '2', over_allowance: true }],
      unplanned: [{ boq_item_id: 'b2', boq_item_code: 'W-2', boq_description: 'Edge', item_id: 'i2', item_code: 'RB', item_name: 'Rebar', unit_code: 'kg', net_to_date: '120.5' }],
    }, error: null });
    const r = await getProjectConsumption('p', '2026-09-01', '2026-11-30');
    expect(h.rpc).toHaveBeenCalledWith('get_project_consumption', { p_project_id: 'p', p_from: '2026-09-01', p_to: '2026-11-30' });
    expect(r.months[0]).toMatchObject({ month: '2026-10-01', boqItemCode: 'W-1', itemCode: 'CEM', issued: '45', returned: '3', netConsumed: '42', issuedBy: ['A'], netValue: '420.00' });
    expect(r.allowances[0]).toMatchObject({ id: 'a', plannedQuantity: '40', netToDate: '42', variance: '2', overAllowance: true });
    expect(r.unplanned[0]).toMatchObject({ boqItemCode: 'W-2', itemCode: 'RB', netToDate: '120.5' });
  });

  it('AC-STK-020 consumption rows carry no value key when the server omitted it', async () => {
    h.queue.push({ data: { project_id: 'p', from: 'a', to: 'b', months: [{ month: '2026-10-01', boq_item_id: 'b', item_id: 'i', issued: '1', returned: '0', net_consumed: '1', issued_by: [] }], allowances: [], unplanned: [] }, error: null });
    const r = await getProjectConsumption('p', 'a', 'b');
    expect('netValue' in r.months[0]).toBe(false);
  });

  it('AC-IMC-003 material issued in Odoo with no work item is mapped, with its value only when the server sent it', async () => {
    h.queue.push({ data: { project_id: 'p', from: 'a', to: 'b', months: [], allowances: [], unplanned: [], erp_unattributed: [
      { picking_ref: 'WH/OUT/8000', posting_date: '2026-11-14', tie_state: 'no-document', quantity: '1', stock_document_id: null, value: '50.00' },
      { picking_ref: 'WH/OUT/9002', posting_date: '2026-11-14', tie_state: 'ambiguous', quantity: '2', stock_document_id: 'd2' },
    ] }, error: null });
    const r = await getProjectConsumption('p', 'a', 'b');
    expect(r.erpUnattributed).toEqual([
      { pickingRef: 'WH/OUT/8000', postingDate: '2026-11-14', tieState: 'no-document', quantity: '1', stockDocumentId: null, value: '50.00' },
      { pickingRef: 'WH/OUT/9002', postingDate: '2026-11-14', tieState: 'ambiguous', quantity: '2', stockDocumentId: 'd2' },
    ]);
  });

  it('FR-STK-044 a failed consumption report throws; it never resolves to an empty report', async () => {
    h.queue.push({ data: null, error: { message: 'STK_NOT_FOUND: the project is not in your organisation', code: 'P0001' } });
    await expect(getProjectConsumption('p', 'a', 'b')).rejects.toBeInstanceOf(AppError);
    h.queue.push({ data: null, error: null });
    await expect(getProjectConsumption('p', 'a', 'b')).rejects.toBeInstanceOf(AppError);
  });

  it('AC-SAR-201 at risk maps location rows to camelCase and omits money keys the server omitted', async () => {
    h.queue.push({ data: [
      { warehouse_id: 'w1', warehouse_code: 'SITE-A', warehouse_name: 'Site A', warehouse_kind: 'site', project_id: 'p', project_name: 'Proj', stock_value: '3000.00', cover_value: '2500.00', at_risk: '500.00' },
      { warehouse_id: 'w2', warehouse_code: 'SITE-C', warehouse_name: 'Site C', warehouse_kind: 'site', project_id: null, project_name: null },
    ], error: null });
    const rows = await getStockAtRisk();
    expect(h.rpc).toHaveBeenCalledWith('get_stock_at_risk');
    expect(rows[0]).toEqual({ warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', projectId: 'p', projectName: 'Proj', stockValue: '3000.00', coverValue: '2500.00', atRisk: '500.00' });
    expect('stockValue' in rows[1]).toBe(false);
    expect('coverValue' in rows[1]).toBe(false);
    expect('atRisk' in rows[1]).toBe(false);
  });

  it('AC-SAR-201 a failed at-risk read throws; it never resolves to an empty array', async () => {
    h.queue.push({ data: null, error: { message: 'boom', code: '500' } });
    await expect(getStockAtRisk()).rejects.toBeInstanceOf(AppError);
  });

  it('NFR-STK-007 the report DAL never turns a quantity into a JS number', () => {
    expect(readFileSync('src/lib/db/stockReports.ts', 'utf8')).not.toMatch(/parseFloat|Number\(/);
  });
});
