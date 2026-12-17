import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const queue: Array<{ data: unknown; error: unknown; count?: number | null }> = [];
  const calls = { from: [] as string[], select: [] as string[], selectOptions: [] as unknown[], eq: [] as unknown[], or: [] as string[], limit: [] as number[] };
  const builder: Record<string, unknown> = {};
  for (const n of ['order', 'is', 'range', 'single', 'maybeSingle']) builder[n] = () => builder;
  builder.eq = (...args: unknown[]) => { calls.eq.push(args); return builder; };
  builder.select = (s: string, options?: unknown) => { calls.select.push(s); calls.selectOptions.push(options); return builder; };
  builder.or = (s: string) => { calls.or.push(s); return builder; };
  builder.limit = (n: number) => { calls.limit.push(n); return builder; };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(queue.shift() ?? { data: [], error: null });
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn(async () => queue.shift() ?? { data: null, error: null });
  return { from, rpc, calls, queue };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import { listProjectIssueLines, cancelStockDocument, countStockDocuments, createStockDocument, getStockDocument, getStockDocumentCosts, listIssuableWorkItems, listStockDocuments, postStockDocument, saveStockDraft, getStockErpState, releaseStockHold } from './stockDocuments';

beforeEach(() => {
  h.queue.length = 0; h.from.mockClear(); h.rpc.mockClear();
  h.calls.from.length = 0; h.calls.select.length = 0; h.calls.selectOptions.length = 0; h.calls.eq.length = 0; h.calls.or.length = 0; h.calls.limit.length = 0;
});

describe('stockDocuments DAL', () => {
  it('FR-STK-015 create sends one stable client_request_id and returns the document id', async () => {
    h.queue.push({ data: 'doc-1', error: null });
    const id = await createStockDocument(
      { kind: 'issue', warehouseId: 'w1', projectId: 'p1', lines: [{ itemId: 'i1', quantity: '5', boqItemId: 'b1' }] },
      { post: true, clientRequestId: 'req-1' },
    );
    expect(id).toBe('doc-1');
    expect(h.rpc).toHaveBeenCalledWith('create_stock_document', {
      p_header: { kind: 'issue', warehouse_id: 'w1', project_id: 'p1' },
      p_lines: [{ item_id: 'i1', quantity: '5', boq_item_id: 'b1' }], p_post: true, p_client_request_id: 'req-1',
    });
  });

  it('NFR-STK-007 quantities and costs are sent as strings, never numbers', async () => {
    h.queue.push({ data: 'doc-1', error: null });
    await createStockDocument({ kind: 'receive', warehouseId: 'w1', lines: [{ itemId: 'i1', quantity: '2.500', unitCost: '10.25' }] }, { post: true, clientRequestId: 'r' });
    const lines = (h.rpc.mock.calls[0] as unknown as [string, { p_lines: Array<Record<string, unknown>> }])[1].p_lines;
    expect(typeof lines[0].quantity).toBe('string');
    expect(typeof lines[0].unit_cost).toBe('string');
  });

  it('save, post and cancel call their RPCs with the document id', async () => {
    await saveStockDraft('d1', { kind: 'receive', warehouseId: 'w1', lines: [] });
    await postStockDocument('d1');
    await cancelStockDocument('d1');
    expect(h.rpc.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual(['save_stock_draft', 'post_stock_document', 'cancel_stock_document']);
  });

  it('FR-STK-062 a post carries the revision the approver reviewed', async () => {
    await postStockDocument('d1', 3);
    expect(h.rpc).toHaveBeenCalledWith('post_stock_document', { p_document_id: 'd1', p_expected_revision: 3 });
  });

  it('FR-STK-063 line costs come from the rank-gated read; a cost is absent when the server omits it', async () => {
    h.queue.push({ data: [{ line_id: 'l1', has_cost: true, unit_cost: '70.0000' }, { line_id: 'l2', has_cost: true }], error: null });
    const costs = await getStockDocumentCosts('d1');
    expect(h.rpc).toHaveBeenCalledWith('get_stock_document_costs', { p_document_id: 'd1' });
    expect(costs).toEqual([{ lineId: 'l1', hasCost: true, unitCost: '70.0000' }, { lineId: 'l2', hasCost: true, unitCost: undefined }]);
  });

  it('FR-STK-025 a count payload maps countedQuantity to counted_quantity and keeps an optional unit cost', async () => {
    h.queue.push({ data: 'doc-c', error: null });
    await createStockDocument({ kind: 'count', warehouseId: 'w1', lines: [{ itemId: 'i1', countedQuantity: '0' }, { itemId: 'i2', countedQuantity: '5', unitCost: '40' }] },
      { post: false, clientRequestId: 'r' });
    expect(h.rpc).toHaveBeenCalledWith('create_stock_document', {
      p_header: { kind: 'count', warehouse_id: 'w1' },
      p_lines: [{ item_id: 'i1', counted_quantity: '0' }, { item_id: 'i2', counted_quantity: '5', unit_cost: '40' }], p_post: false, p_client_request_id: 'r',
    });
  });

  it('FR-SCW-001 a count payload maps workOrderId to work_order_id and preserves explicit null on draft save', async () => {
    h.queue.push({ data: 'doc-c2', error: null });
    await createStockDocument({ kind: 'count', warehouseId: 'w1', workOrderId: 'wo-1', lines: [{ itemId: 'i1', countedQuantity: '4' }] },
      { post: false, clientRequestId: 'r2' });
    expect(h.rpc).toHaveBeenCalledWith('create_stock_document', {
      p_header: { kind: 'count', warehouse_id: 'w1', work_order_id: 'wo-1' },
      p_lines: [{ item_id: 'i1', counted_quantity: '4' }], p_post: false, p_client_request_id: 'r2',
    });
    await saveStockDraft('doc-c2', { kind: 'count', warehouseId: 'w1', workOrderId: null, lines: [{ itemId: 'i1', countedQuantity: '4' }] });
    expect(h.rpc).toHaveBeenLastCalledWith('save_stock_draft', {
      p_document_id: 'doc-c2',
      p_header: { kind: 'count', warehouse_id: 'w1', work_order_id: null },
      p_lines: [{ item_id: 'i1', counted_quantity: '4' }],
    });
  });

  it('FR-STK-024 an adjustment maps the reason to the header and the direction to each line', async () => {
    h.queue.push({ data: 'doc-a', error: null });
    await createStockDocument({ kind: 'adjustment', warehouseId: 'w1', reason: 'damaged', lines: [{ itemId: 'i1', quantity: '2', direction: 'out' }] },
      { post: false, clientRequestId: 'r' });
    expect(h.rpc).toHaveBeenCalledWith('create_stock_document', {
      p_header: { kind: 'adjustment', warehouse_id: 'w1', reason: 'damaged' },
      p_lines: [{ item_id: 'i1', quantity: '2', direction: 'out' }], p_post: false, p_client_request_id: 'r',
    });
  });

  it('FR-STK-011 saveStockDraft sends the same count and adjustment shapes as create', async () => {
    await saveStockDraft('d1', { kind: 'count', warehouseId: 'w1', lines: [{ itemId: 'i1', countedQuantity: '92' }] });
    await saveStockDraft('d2', { kind: 'adjustment', warehouseId: 'w1', reason: 'found', lines: [{ itemId: 'i1', quantity: '3', direction: 'in', unitCost: '60' }] });
    expect(h.rpc).toHaveBeenNthCalledWith(1, 'save_stock_draft', { p_document_id: 'd1', p_header: { kind: 'count', warehouse_id: 'w1' }, p_lines: [{ item_id: 'i1', counted_quantity: '92' }] });
    expect(h.rpc).toHaveBeenNthCalledWith(2, 'save_stock_draft', {
      p_document_id: 'd2', p_header: { kind: 'adjustment', warehouse_id: 'w1', reason: 'found' }, p_lines: [{ item_id: 'i1', quantity: '3', unit_cost: '60', direction: 'in' }],
    });
  });

  it('a failed create throws an AppError carrying the stable code message', async () => {
    h.queue.push({ data: null, error: { message: 'STK_INSUFFICIENT: item CEM: available 5, requested 6', code: 'P0001', details: '{"available":"5","requested":"6"}' } });
    await expect(createStockDocument({ kind: 'issue', warehouseId: 'w', lines: [] }, { post: true, clientRequestId: 'r' })).rejects.toMatchObject({ code: 'P0001', details: '{"available":"5","requested":"6"}' });
  });

  it('#3558 a return whose source line is no longer eligible or has nothing left is refused by the server; the request still names the source line', async () => {
    h.queue.push({ data: null, error: { message: 'STK_INVALID: the source line has no remaining quantity to return', code: 'P0001' } });
    await expect(createStockDocument({ kind: 'return', warehouseId: 'w', projectId: 'p1', lines: [{ itemId: 'i1', quantity: '2', sourceLineId: 'fx-sl-000' }] }, { post: true, clientRequestId: 'r' }))
      .rejects.toMatchObject({ code: 'P0001', message: expect.stringContaining('STK_INVALID') });
    expect(JSON.stringify(h.rpc.mock.calls[0])).toContain('fx-sl-000');
  });

  it('AC-STK-020 lists documents without selecting unit_cost (a column-level grant makes select * fail)', async () => {
    await listStockDocuments({ kind: 'issue' });
    expect(h.calls.from[0]).toBe('stock_documents');
    expect(h.calls.select[0]).not.toContain('*');
    expect(h.calls.select[0]).not.toContain('unit_cost');
  });

  it('lists documents newest first, clamps the page to 100 and pages by (created_at, id)', async () => {
    await listStockDocuments({ limit: 5000, before: { createdAt: '2026-10-01T00:00:00Z', id: 'x' } });
    expect(h.calls.limit[0]).toBe(100);
    expect(h.calls.or[0]).toContain('created_at.lt.2026-10-01T00:00:00Z');
  });

  it('C8 StockDocuments.tsx:56 exact-counts the same active filters without fetching rows', async () => {
    h.queue.push({ data: null, error: null, count: 19 });

    await expect(countStockDocuments({ kind: 'issue', status: 'Posted', warehouseId: 'w1', projectId: 'p1' })).resolves.toBe(19);

    expect(h.calls.from).toEqual(['stock_documents']);
    expect(h.calls.select).toEqual(['id']);
    expect(h.calls.selectOptions).toEqual([{ count: 'exact', head: true }]);
    expect(h.calls.eq).toEqual([
      ['kind', 'issue'],
      ['status', 'Posted'],
      ['warehouse_id', 'w1'],
      ['project_id', 'p1'],
    ]);
    expect(h.calls.limit).toEqual([]);
  });

  it('AC-STK-020 a document is read with an explicit line column list that omits unit_cost', async () => {
    h.queue.push({ data: { id: 'd1' }, error: null });
    await getStockDocument('d1');
    const sel = h.calls.select.join(' ');
    expect(sel).not.toContain('*');
    expect(sel).not.toContain('unit_cost');
    expect(sel).toContain('stock_document_lines');
    // The organisation's tag rides on the already-embedded item: a tagged line is marked, an ordinary one is not.
    expect(sel).toContain('tag:stock_tags(name)');
  });

  it('the work-item picker never selects the rate (an Engineer storekeeper must not receive prices)', async () => {
    await listIssuableWorkItems('p1');
    expect(h.calls.from[0]).toBe('boq_items');
    expect(h.calls.select[0]).not.toMatch(/rate|\*/);
  });

  it('FR-STK-009 the return picker lists posted issue lines of the project with explicit columns', async () => {
    h.queue.push({ data: [{ id: 'l1', item_id: 'i', quantity: 5, boq_item_id: null, item: null, boq: null, document: { id: 'd', number: 'I-1', occurred_on: 'x', warehouse_id: 'w' } }], error: null });
    const rows = await listProjectIssueLines('p1');
    expect(h.calls.from[0]).toBe('stock_document_lines');
    expect(h.calls.select[0]).not.toMatch(/\*\s*[,)]|unit_cost/);
    expect(rows[0].quantity).toBe('5');
  });

  it('AC-OSP-007 erp state reads the inventory command and the evidence, as plain values', async () => {
    h.queue.push({ data: { id: 'c1', state: 'held' }, error: null });
    h.queue.push({ data: { state: 'held', exception: 'needs a person', external_id: '7', external_reference: 'WH/INT/00007', completed_quantity: null, currency: null }, error: null });
    expect(await getStockErpState('d1')).toEqual({
      command: { id: 'c1', state: 'held' },
      mirror: { state: 'held', exception: 'needs a person', externalId: '7', externalReference: 'WH/INT/00007', completedQuantity: null, completedValue: null, currency: null },
    });
    expect(h.rpc).not.toHaveBeenCalled();   // no valuation to read until Odoo confirmed
    expect(h.calls.from).toEqual(['external_command_outbox', 'stock_erp_mirror']);
    expect(h.calls.eq).toContainEqual(['pmo_record_id', 'd1']);
    expect(h.calls.eq).toContainEqual(['stock_document_id', 'd1']);
  });

  it('AC-OSP-007 a standalone document has neither a command nor evidence; numbers come back as strings', async () => {
    h.queue.push({ data: null, error: null });
    h.queue.push({ data: null, error: null });
    expect(await getStockErpState('d1')).toEqual({ command: null, mirror: null });
    h.queue.push({ data: { id: 'c1', state: 'confirmed' }, error: null });
    h.queue.push({ data: { state: 'confirmed', exception: null, external_id: '1', external_reference: 'WH/INT/1', completed_quantity: 12, currency: 'IDR' }, error: null });
    h.queue.push({ data: 0, error: null });
    expect((await getStockErpState('d1')).mirror).toMatchObject({ completedQuantity: '12', completedValue: '0', externalId: '1', externalReference: 'WH/INT/1' });
  });

  it('AC-OSP-007 the value is read through the cost-gated function, never from the table; a role without it gets null', async () => {
    h.queue.push({ data: { id: 'c1', state: 'confirmed' }, error: null });
    h.queue.push({ data: { state: 'confirmed', exception: null, external_id: '1', external_reference: 'WH/INT/1', completed_quantity: 3, currency: 'IDR' }, error: null });
    h.queue.push({ data: -60.5, error: null });
    expect((await getStockErpState('d1')).mirror).toMatchObject({ completedValue: '-60.5' });
    expect(h.rpc).toHaveBeenCalledWith('get_stock_erp_value', { p_document_id: 'd1' });
    expect(h.calls.select.join(' ')).not.toContain('completed_value');
    h.queue.push({ data: { id: 'c1', state: 'confirmed' }, error: null });
    h.queue.push({ data: { state: 'confirmed', exception: null, external_id: '1', external_reference: 'WH/INT/1', completed_quantity: 3, currency: 'IDR' }, error: null });
    h.queue.push({ data: null, error: null });
    expect((await getStockErpState('d1')).mirror).toMatchObject({ completedValue: null });
    h.queue.push({ data: { id: 'c1', state: 'confirmed' }, error: null });
    h.queue.push({ data: { state: 'confirmed', exception: null, external_id: '1', external_reference: 'WH/INT/1', completed_quantity: 3, currency: 'IDR' }, error: null });
    h.queue.push({ data: null, error: { message: 'value read failed', code: '500' } });
    await expect(getStockErpState('d1')).rejects.toMatchObject({ message: 'value read failed' });
  });

  it('AC-OSP-007 a failed read of either is an error, never an empty state', async () => {
    h.queue.push({ data: null, error: { message: 'boom', code: '500' } });
    h.queue.push({ data: null, error: null });
    await expect(getStockErpState('d1')).rejects.toMatchObject({ message: 'boom' });
    h.queue.push({ data: null, error: null });
    h.queue.push({ data: null, error: { message: 'nope', code: '42501' } });
    await expect(getStockErpState('d1')).rejects.toMatchObject({ message: 'nope' });
  });

  it('AC-OSP-007 release names the command and requires it to be an inventory command', async () => {
    h.queue.push({ data: null, error: null });
    await releaseStockHold('c1');
    expect(h.rpc).toHaveBeenCalledWith('release_outbox_hold', expect.objectContaining({ p_outbox_id: 'c1', p_expected_domain: 'inventory' }));
    h.queue.push({ data: null, error: { message: 'not allowed', code: '42501' } });
    await expect(releaseStockHold('c1')).rejects.toMatchObject({ code: '42501' });
  });
});
