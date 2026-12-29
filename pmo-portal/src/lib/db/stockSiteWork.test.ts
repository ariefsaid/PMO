import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const queue: Array<{ data: unknown; error: unknown }> = [];
  const rpc = vi.fn(async () => queue.shift() ?? { data: null, error: null });
  const upload = vi.fn();
  const remove = vi.fn();
  const insert = vi.fn();
  const deleteRow = vi.fn();
  const pages: unknown[][] = [];
  const range = vi.fn();
  const select = vi.fn(); const eq = vi.fn(); const inFilter = vi.fn(); const from = vi.fn();
  const errors: unknown[] = [];
  const query: Record<string, unknown> = {};
  Object.assign(query, { select: (v: string) => { select(v); return query; }, order: () => query, is: () => query, eq: (k: string, v: unknown) => { eq(k, v); return query; }, in: (k: string, v: unknown) => { inFilter(k, v); return query; },
    range: (a: number, b: number) => { range(a, b); return query; },
    limit: () => query, then: (resolve: (value: unknown) => void) => resolve({ data: pages.shift() ?? [], error: errors.shift() ?? null }) });
  return { rpc, queue, upload, remove, insert, deleteRow, query, pages, range, select, eq, inFilter, from, errors };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, storage: { from: () => ({ upload: h.upload, remove: h.remove }) }, from: (name: string) => { h.from(name); return { ...h.query, insert: h.insert, delete: h.deleteRow }; } } }));

import { listWorkOrderMovements, archiveStockDocumentFile, getWorkOrderMaterialCompletion, getWorkOrderStockBalance, uploadStockDocumentFile, listStockTags, listStockDocumentFiles, deleteStockDocumentFile } from './stockSiteWork';

beforeEach(() => { h.queue.length = 0; h.rpc.mockClear(); h.upload.mockReset(); h.remove.mockReset(); h.insert.mockReset(); h.deleteRow.mockReset(); h.pages.length = 0; h.errors.length = 0; h.range.mockClear(); h.select.mockClear(); h.eq.mockClear(); h.inFilter.mockClear(); h.from.mockClear(); });

const row = (extra: Record<string, unknown> = {}) => ({
  work_order_id: 'wo1', item_id: 'i', item_code: 'FREE', item_name: 'Valve', unit_code: 'pc', warehouse_id: 'w', warehouse_code: 'YARD1', warehouse_kind: 'yard',
  tag_id: 't', tag_name: 'Owner supplied', zero_cost: true, received_qty: '6', moved_out_qty: '4', issued_qty: '0', on_site_qty: '2', ...extra,
});

describe('stockSiteWork DAL', () => {
  it('reads caller-visible mixed movement quantities for one work order without selecting price fields', async () => {
    h.pages.push([{ id: 'd1', number: 'S-1', kind: 'transfer', occurred_on: '2026-11-20', warehouse_id: 'w1', to_warehouse_id: 'w2' }, { id: 'd2', number: 'S-2', kind: 'return', occurred_on: '2026-11-21', warehouse_id: 'w1', to_warehouse_id: null }, { id: 'd3', number: 'OTHER', kind: 'issue', occurred_on: '2026-11-19', warehouse_id: 'other', to_warehouse_id: null }]);
    h.pages.push([{ id: 'a', document_id: 'd1', quantity: 6, counted_quantity: null }, { id: 'b', document_id: 'd2', quantity: 2, counted_quantity: null }]);
    expect(await listWorkOrderMovements('wo1', 'i1', 'w1')).toEqual([
      { id: 'b', documentNumber: 'S-2', occurredOn: '2026-11-21', kind: 'return', quantity: '2' },
      { id: 'a', documentNumber: 'S-1', occurredOn: '2026-11-20', kind: 'transfer', quantity: '-6' },
    ]);
    expect(h.from.mock.calls.map(([name]) => name)).toEqual(['stock_documents', 'stock_document_lines']);
    expect(h.eq).toHaveBeenCalledWith('work_order_id', 'wo1');
    expect(h.eq).toHaveBeenCalledWith('item_id', 'i1');
    expect(h.inFilter).toHaveBeenCalledWith('document_id', ['d1', 'd2']);
    expect(h.select.mock.calls.flat().join(' ')).not.toMatch(/value|cost/);
  });
  it('#3866 a movement of a transfer that names a visible request carries both numbers, from one read of those transfers', async () => {
    const doc = (id: string, two_step_id: string | null) => ({ id, number: id, kind: 'transfer', occurred_on: '2026-11-20', warehouse_id: 'w9', to_warehouse_id: 'w1', two_step_id });
    h.pages.push([doc('d1', 't1'), doc('d2', 't2'), doc('d3', null)]);
    h.pages.push(['d1', 'd2', 'd3'].map((id) => ({ id, document_id: id, quantity: 4, counted_quantity: null })));
    h.pages.push([{ id: 't1', number: 'TRF-0012', request: { number: 'MR-0031' } }, { id: 't2', number: 'TRF-0013', request: null }]); // t2: the request is hidden from the reader
    const rows = await listWorkOrderMovements('wo1', 'i1', 'w1');
    expect(h.from.mock.calls.map(([name]) => name)).toEqual(['stock_documents', 'stock_document_lines', 'stock_transfers']);
    expect(h.inFilter).toHaveBeenLastCalledWith('id', ['t1', 't2']);
    expect(rows.find((r) => r.id === 'd1')).toMatchObject({ transferNumber: 'TRF-0012', requestNumber: 'MR-0031' });
    for (const id of ['d2', 'd3']) expect(rows.find((r) => r.id === id)).not.toHaveProperty('requestNumber');
  });
  it('classifies both linked work-order transfer documents and keeps ordinary issues and returns', async () => {
    const doc = (id: string, kind: string, wo_transfer_id: string | null, warehouse_id = 'w1') => ({ id, number: id, kind, wo_transfer_id, warehouse_id, to_warehouse_id: null, occurred_on: '2026-11-20' });
    h.pages.push([doc('out', 'return', 'tx'), doc('in', 'issue', 'tx'), doc('return', 'return', null), doc('issue', 'issue', null), doc('elsewhere', 'issue', 'tx', 'w2')]);
    h.pages.push(['out', 'in', 'return', 'issue'].map((id) => ({ id, document_id: id, quantity: 3, counted_quantity: null })));
    const rows = await listWorkOrderMovements('wo1', 'i1', 'w1');
    expect(Object.fromEntries(rows.map((row) => [row.id, row.kind]))).toEqual({ out: 'woTransferOut', in: 'woTransferIn', return: 'return', issue: 'issue' });
    expect(h.inFilter).toHaveBeenCalledWith('document_id', ['out', 'in', 'return', 'issue']);
  });
  it('propagates a denied movement read so the screen does not claim it is empty', async () => {
    h.errors.push({ message: 'denied', code: '42501' });
    await expect(listWorkOrderMovements('wo1', 'i1', 'w1')).rejects.toBeTruthy();
  });
  it('signs movements by the canonical posted stock direction, counts and corrections', async () => {
    const doc = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({
      id, number: id, kind, occurred_on: '2026-11-20', warehouse_id: 'w1', to_warehouse_id: null, wo_transfer_id: null, ...extra,
    });
    h.pages.push([
      doc('transfer-out', 'transfer', { to_warehouse_id: 'w2' }),
      doc('transfer-in', 'transfer', { warehouse_id: 'w2', to_warehouse_id: 'w1' }),
      doc('issue', 'issue'),
      doc('return', 'return'),
      doc('adjustment', 'adjustment'),
      doc('count', 'count'),
      doc('receive', 'receive'),
    ]);
    h.pages.push([
      { id: 't-out', document_id: 'transfer-out', quantity: 6, counted_quantity: null, direction: null, expected_quantity: null },
      { id: 't-in', document_id: 'transfer-in', quantity: 4, counted_quantity: null, direction: null, expected_quantity: null },
      { id: 'iss', document_id: 'issue', quantity: 2.5, counted_quantity: null, direction: null, expected_quantity: null },
      { id: 'ret', document_id: 'return', quantity: 1.125, counted_quantity: null, direction: null, expected_quantity: null },
      { id: 'adj-in', document_id: 'adjustment', quantity: 5, counted_quantity: null, direction: 'in', expected_quantity: null },
      { id: 'adj-out', document_id: 'adjustment', quantity: 3, counted_quantity: null, direction: 'out', expected_quantity: null },
      { id: 'count-up', document_id: 'count', quantity: null, counted_quantity: 8, direction: null, expected_quantity: 5 },
      { id: 'count-down', document_id: 'count', quantity: null, counted_quantity: 3, direction: null, expected_quantity: 5 },
      { id: 'count-zero', document_id: 'count', quantity: null, counted_quantity: 5, direction: null, expected_quantity: 5 },
      { id: 'count-unknown', document_id: 'count', quantity: null, counted_quantity: 8, direction: null, expected_quantity: null },
      { id: 'recv-part', document_id: 'receive', quantity: 6, counted_quantity: null, direction: null, expected_quantity: null, qty_rejected: 2 },
      { id: 'recv-none', document_id: 'receive', quantity: 3, counted_quantity: null, direction: null, expected_quantity: null, qty_rejected: 3 },
    ]);
    const rows = await listWorkOrderMovements('wo1', 'i1', 'w1');
    expect(Object.fromEntries(rows.map((row) => [row.id, row.quantity]))).toEqual({
      't-out': '-6', 't-in': '4', iss: '-2.5', ret: '1.125', 'adj-in': '5', 'adj-out': '-3', 'count-up': '3', 'count-down': '-2', 'recv-part': '4',
    });
    expect(rows.some((row) => row.id === 'count-zero' || row.id === 'count-unknown' || row.id === 'recv-none')).toBe(false);
  });
  it('signs both halves of a work-order transfer from that work order’s side', async () => {
    const doc = (id: string, kind: string) => ({
      id, number: id, kind, occurred_on: '2026-11-20', warehouse_id: 'w1', to_warehouse_id: null, wo_transfer_id: 'tx',
    });
    h.pages.push([doc('out', 'return'), doc('in', 'issue')]);
    h.pages.push([
      { id: 'out', document_id: 'out', quantity: 3, counted_quantity: null, direction: null, expected_quantity: null },
      { id: 'in', document_id: 'in', quantity: 3, counted_quantity: null, direction: null, expected_quantity: null },
    ]);
    const rows = await listWorkOrderMovements('wo1', 'i1', 'w1');
    expect(Object.fromEntries(rows.map((row) => [row.id, [row.kind, row.quantity]]))).toEqual({
      out: ['woTransferOut', '-3'],
      in: ['woTransferIn', '3'],
    });
  });

  it('AC-SSW-010 a work order with no ledger rows reads as an empty list, not a zero row', async () => {
    h.queue.push({ data: [], error: null });
    expect(await getWorkOrderStockBalance({ workOrderId: 'wo1' })).toEqual([]);
    expect(h.rpc).toHaveBeenCalledWith('get_work_order_stock_balance', { p_work_order_id: 'wo1' });
  });

  it('AC-SSW-011 the org\'s own tag name travels through unchanged, with quantities as strings', async () => {
    h.queue.push({ data: [row()], error: null });
    const [r] = await getWorkOrderStockBalance({ workOrderId: 'wo1' });
    expect(r).toMatchObject({ tagName: 'Owner supplied', zeroCost: true, onSiteQty: '2', warehouseKind: 'yard' });
  });

  it('FR-SSW-031 value keys are absent when the server omitted them, present when it sent them', async () => {
    h.queue.push({ data: [row()], error: null });
    const [a] = await getWorkOrderStockBalance({ workOrderId: 'wo1' });
    expect('onSiteValue' in a).toBe(false);
    h.queue.push({ data: [row({ received_value: '0.00', moved_out_value: '0.00', issued_value: '0.00', on_site_value: '0.00' })], error: null });
    const [b] = await getWorkOrderStockBalance({ projectId: 'p1' });
    expect(b.onSiteValue).toBe('0.00');
    expect(h.rpc).toHaveBeenLastCalledWith('get_work_order_stock_balance', { p_project_id: 'p1' });
  });

  it('FR-SSW-032 an unassigned bucket keeps workOrderId null', async () => {
    h.queue.push({ data: [row({ work_order_id: null })], error: null });
    expect((await getWorkOrderStockBalance({ projectId: 'p1' }))[0].workOrderId).toBeNull();
  });

  it('a database refusal reaches the caller with its message', async () => {
    h.queue.push({ data: null, error: { message: 'STK_INVALID: archiving needs a reason', code: 'P0001' } });
    await expect(archiveStockDocumentFile('f1', ' ')).rejects.toMatchObject({ message: expect.stringContaining('archiving needs a reason') });
  });
});

describe('document attachment upload', () => {
  it('uploads the object before creating its metadata, with the matching file id in the path', async () => {
    h.upload.mockResolvedValue({ error: null });
    h.insert.mockResolvedValue({ error: null });
    const f = new File(['paper'], 'delivery slip.pdf', { type: 'application/pdf' });
    await uploadStockDocumentFile('org', 'doc', f, 'Slip');
    const [path, sentFile] = h.upload.mock.calls[0];
    expect(sentFile).toBe(f);
    expect(path).toMatch(/^org\/doc\/[^/]+\/delivery_slip.pdf$/);
    expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ document_id: 'doc', id: path.split('/')[2], file_path: path, label: 'Slip' }));
    expect(h.upload.mock.invocationCallOrder[0]).toBeLessThan(h.insert.mock.invocationCallOrder[0]);
  });
  it('does not record metadata if uploading fails', async () => {
    h.upload.mockResolvedValue({ error: { message: 'upload failed' } });
    await expect(uploadStockDocumentFile('org', 'doc', new File(['x'], 'x.pdf'), null)).rejects.toThrow('The file service could not complete the request.');
    expect(h.insert).not.toHaveBeenCalled();
  });
  it('removes the uploaded object when the metadata insert fails', async () => {
    h.upload.mockResolvedValue({ error: null });
    h.insert.mockResolvedValue({ error: { message: 'row refused', code: '42501' } });
    await expect(uploadStockDocumentFile('org', 'doc', new File(['x'], 'x.pdf'), null)).rejects.toThrow('row refused');
    expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]);
  });
});

it('reads all tag pages instead of dropping tags beyond the first page', async () => {
  h.pages.push(Array.from({ length: 500 }, (_, id) => ({ id })), [{ id: 500 }]);
  expect(await listStockTags()).toHaveLength(501);
  expect(h.range.mock.calls).toEqual([[0, 499], [500, 999]]);
});
it('reads all document attachment pages', async () => {
  h.pages.push(Array.from({ length: 500 }, (_, id) => ({ id })), [{ id: 500 }]);
  expect(await listStockDocumentFiles('doc')).toHaveLength(501);
  expect(h.range.mock.calls).toEqual([[0, 499], [500, 999]]);
});

it('removes the uploaded object when deleting a draft attachment', async () => {
  h.remove.mockResolvedValue({ error: null });
  h.deleteRow.mockReturnValue(h.query);
  h.pages.push([{ id: 'f1' }]);
  await deleteStockDocumentFile('f1', 'org/doc/f1/slip.pdf');
  expect(h.remove).toHaveBeenCalledWith(['org/doc/f1/slip.pdf']);
  expect(h.deleteRow).toHaveBeenCalledOnce();
});

describe('getWorkOrderMaterialCompletion (AC-WMC-006)', () => {
  it('AC-WMC-006 maps the one read: figures stay decimal strings, cost fields appear only when the database sent them', async () => {
    const progress = { threshold_pct: 30, progress_pct: 25, items: [{ item_id: 'i', item_code: 'PIPE', item_name: 'Pipe', unit_code: 'm', planned_qty: '10', issued_qty: '6', issued_pct: 60, gap_pp: 35, unplanned: false, warn: true }] };
    h.queue.push({ data: { rows: [{ item_id: 'i', item_code: 'PIPE', item_name: 'Pipe', unit_code: 'm', issued: '10', used: '7', returned: '2', moved_in: '5', moved_out: '1', counted_difference: '-1', balance: '3' }],
      totals: [{ unit_code: 'm', issued: '10', used: '7', returned: '2', moved_in: '5', moved_out: '1', counted_difference: '-1', balance: '3' }], value_totals: null, progress }, error: null });
    const c = await getWorkOrderMaterialCompletion('wo1');
    expect(h.rpc).toHaveBeenCalledWith('get_work_order_material_completion', { p_work_order_id: 'wo1' });
    expect(c.rows[0]).toEqual({ itemId: 'i', itemCode: 'PIPE', itemName: 'Pipe', unitCode: 'm', issued: '10', used: '7', returned: '2', movedIn: '5', movedOut: '1', countedDifference: '-1', balance: '3' });
    expect(c.totals[0].used).toBe('7');
    expect(c.rows[0]).not.toHaveProperty('issuedValue');
    expect(c.valueTotals).toBeNull();
    // #3344: the banner's comparison rides in the same read.
    expect(c.progress).toMatchObject({ thresholdPct: 30, progressPct: 25, items: [{ issuedPct: 60, gapPp: 35, warn: true }] });
    h.queue.push({ data: { rows: [{ item_id: 'i', item_code: 'P', item_name: 'P', unit_code: 'm', issued: '1', used: '0', returned: '0', moved_in: '0', moved_out: '0', counted_difference: '0', balance: '1', issued_value: '4.0000', returned_value: '0', balance_value: '4.0000' }],
      totals: [], value_totals: { issued: '4.0000', returned: '0', balance: '4.0000' }, progress: { threshold_pct: null, progress_pct: null, items: [] } }, error: null });
    const withCost = await getWorkOrderMaterialCompletion('wo1');
    expect(withCost.rows[0].issuedValue).toBe('4.0000');
    expect(withCost.valueTotals).toEqual({ issued: '4.0000', returned: '0', balance: '4.0000' });
    expect(withCost.progress).toEqual({ thresholdPct: null, progressPct: null, items: [] });
  });
});

it.each([{ data: [], error: null }, { data: null, error: { message: "posted attachment", code: "P0001" } }])("keeps the attachment object when row deletion is refused (%j)", async (result) => {
  let objectExists = true;
  h.remove.mockImplementation(async () => { objectExists = false; return { error: null }; });
  h.deleteRow.mockReturnValue({ eq: () => ({ select: async () => result }) });
  await expect(deleteStockDocumentFile("f1", "org/doc/f1/slip.pdf")).rejects.toThrow();
  expect(objectExists).toBe(true);
  expect(h.remove).not.toHaveBeenCalled();
});
