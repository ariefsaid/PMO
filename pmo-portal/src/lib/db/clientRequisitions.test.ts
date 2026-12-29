import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Client requisitions DAL + repository (#2585, migrations 1086/1087). The database decides every rule; this module carries
 * requests, never sends org_id, a cost or a project, keeps each refusal's Postgres code and maps refusals to stable keys.
 */
const h = vi.hoisted(() => {
  const queue: Array<{ data: unknown; error: unknown }> = [];
  const calls = { from: [] as string[], rpc: [] as Array<[string, Record<string, unknown>]>, eq: [] as unknown[], in: [] as unknown[], limit: [] as unknown[], range: [] as unknown[], select: [] as unknown[], order: [] as unknown[], or: [] as unknown[], ilike: [] as unknown[] };
  const next = () => queue.shift() ?? { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const k of ['select', 'order', 'eq', 'in', 'limit', 'range', 'or', 'ilike'] as const) builder[k] = (...a: unknown[]) => { calls[k].push(a); return builder; };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(next());
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn((n: string, a: Record<string, unknown>) => { calls.rpc.push([n, a]); return builder; });
  return { from, rpc, calls, queue };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

vi.mock('./tasks', () => ({ createTask: vi.fn().mockResolvedValue({ id: 'task1' }) }));
import { createTask } from './tasks';
vi.mock('./stockSiteWork', () => ({ uploadStockDocumentFile: vi.fn().mockResolvedValue(undefined) }));
import { uploadStockDocumentFile } from './stockSiteWork';
import * as dal from './clientRequisitions';
import { clientRequisitionRepository } from '@/src/lib/repositories/clientRequisitions';

beforeEach(() => {
  h.from.mockClear(); h.rpc.mockClear(); vi.mocked(createTask).mockClear();
  for (const calls of Object.values(h.calls)) calls.length = 0;
  h.queue.length = 0;
});

it('searches active storekeeper accounts by name or email and takes one extra row per page', async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({ id: `u${i}`, full_name: `Person ${i}`, email: null }));
  h.queue.push({ data: rows, error: null });
  const page = await clientRequisitionRepository.searchPickupStorekeepers({ query: '  dewi  ', offset: 25 });
  expect(h.calls.from).toEqual(['profiles']);
  expect(h.calls.select).toEqual([['id, full_name, email']]);
  expect(h.calls.eq).toEqual([['status', 'active'], ['built_in_role', 'storekeeper']]);
  expect(h.calls.or).toEqual([['full_name.ilike."%dewi%",email.ilike."%dewi%"']]);
  expect(h.calls.order).toEqual([['full_name'], ['id']]);
  expect(h.calls.range).toEqual([[25, 50]]);
  expect(page).toEqual({ rows: rows.slice(0, 25), hasMore: true });
});

describe('contract-line picker reads', () => {
  const line = { id: 'allocation', boq_item_id: 'boq', boq_items: { item_code: 'B-50%_off', description: 'Pipework', unit: 'm' } };

  it('applies literal code, description and unit matches to the parent rows before fetching the page', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({ ...line, id: `allocation-${i}` }));
    h.queue.push({ data: rows, error: null });
    const page = await clientRequisitionRepository.searchContractLines({ workOrderId: 'wo', query: ' 50%_off ', offset: 1000 });
    expect(h.calls.from).toEqual(['work_order_lines']);
    expect(h.calls.eq).toEqual([['work_order_id', 'wo']]);
    expect(h.calls.select).toEqual([['id, boq_item_id, boq_items!inner(item_code, description, unit)']]);
    expect(h.calls.or).toEqual([['item_code.ilike."%50\\\\%\\\\_off%",description.ilike."%50\\\\%\\\\_off%",unit.ilike."%50\\\\%\\\\_off%"', { referencedTable: 'boq_items' }]]);
    expect(h.calls.ilike).toEqual([]);
    expect(h.calls.order).toEqual([['created_at'], ['id']]);
    expect(h.calls.range).toEqual([[1000, 1025]]);
    expect(page).toEqual({ rows: rows.slice(0, 25), hasMore: true });
  });

  it('keeps an allocation with no embedded label eligible when browsing', async () => {
    const unlabeled = { ...line, boq_items: null };
    h.queue.push({ data: [unlabeled], error: null });
    await expect(clientRequisitionRepository.searchContractLines({ workOrderId: 'wo', query: '', offset: 0 }))
      .resolves.toEqual({ rows: [unlabeled], hasMore: false });
    expect(h.calls.select).toEqual([['id, boq_item_id, boq_items(item_code, description, unit)']]);
    expect(h.calls.or).toEqual([]);
  });

  it('names one saved line by allocation id and the same work order', async () => {
    h.queue.push({ data: [line], error: null });
    await expect(clientRequisitionRepository.contractLineById('wo', 'allocation')).resolves.toEqual(line);
    expect(h.calls.eq).toEqual([['work_order_id', 'wo'], ['id', 'allocation']]);
    expect(h.calls.limit).toEqual([[1]]);
    expect(h.calls.range).toEqual([]);
  });
});

describe('#3853 the pickup task and its request', () => {
  it('finds the request of a pickup task inside its work order, one row', async () => {
    h.queue.push({ data: [{ id: 'r1', number: 'CSR-1', work_order_id: 'wo1', client_reference: 'CL-1', status: 'open' }], error: null });
    await expect(clientRequisitionRepository.forPickupTask('t1', 'wo1'))
      .resolves.toEqual({ id: 'r1', number: 'CSR-1', workOrderId: 'wo1', clientReference: 'CL-1', status: 'open' });
    expect(h.calls.from).toEqual(['client_requisitions']);
    expect(h.calls.eq).toEqual([['work_order_id', 'wo1'], ['pickup_task_id', 't1']]);
    expect(h.calls.limit).toEqual([[1]]);
  });

  it('a task that is no pickup has no request', async () => {
    h.queue.push({ data: [], error: null });
    await expect(clientRequisitionRepository.forPickupTask('t2', 'wo1')).resolves.toBeNull();
  });

  it('the scheduled task carries the work order and what to collect when they are given', async () => {
    h.queue.push({ data: null, error: null });
    await clientRequisitionRepository.schedulePickup({ requisitionId: 'r1', projectId: 'p1', number: 'CSR-1', workOrderNumber: 'WO-42', workOrderId: 'wo1',
      date: '2026-12-20', assigneeId: 'u1', taskName: 'Collect client material CSR-1 · WO-42', description: 'Collect 40 KG Cement (CEM)' });
    expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ name: 'Collect client material CSR-1 · WO-42', work_order_id: 'wo1', description: 'Collect 40 KG Cement (CEM)' }));
  });
});

describe('writes carry the call, never org_id, project or cost', () => {
  it('FR-CSR-001/005 create sends the work order, lines and the client request id only', async () => {
    h.queue.push({ data: 'r1', error: null });
    const id = await clientRequisitionRepository.create({ workOrderId: 'wo1', clientReference: 'CL-1' },
      [{ stockItemId: 'i1', takeoffQuantity: '100', requestedQuantity: '90', workOrderLineId: 'a1' }, { stockItemId: 'i2', takeoffQuantity: '5' }], 'req-1');
    expect(id).toBe('r1');
    expect(h.calls.rpc[0]).toEqual(['csr_create', {
      p_header: { work_order_id: 'wo1', client_reference: 'CL-1' },
      p_lines: [{ stock_item_id: 'i1', takeoff_quantity: 100, requested_quantity: 90, work_order_line_id: 'a1' }, { stock_item_id: 'i2', takeoff_quantity: 5 }],
      p_client_request_id: 'req-1',
    }]);
    expect(JSON.stringify(h.calls.rpc[0])).not.toMatch(/org_id|project_id|unit_cost|cost/);
  });

  it('FR-CSR-010 a pickup sends the line, quantity and location; the RPC takes no cost', async () => {
    h.queue.push({ data: 'p1', error: null });
    await clientRequisitionRepository.recordPickup('l1', { quantity: '50', warehouseId: 'w1', collector: 'Budi', paperReference: 'DN-1' }, 'c1');
    const [name, args] = h.calls.rpc[0];
    expect(name).toBe('csr_record_pickup');
    expect(args).toMatchObject({ p_line_id: 'l1', p_quantity: 50, p_warehouse_id: 'w1', p_collector: 'Budi', p_paper_reference: 'DN-1', p_client_request_id: 'c1' });
    expect(Object.keys(args).some((k) => /cost/i.test(k))).toBe(false);
  });

  it('a picking slip on the receipt keeps its type and number', async () => {
    h.queue.push({ data: [{ org_id: 'o1', stock_document_id: 'doc1', paper_reference: 'PS-42' }], error: null });
    const file = new File(['x'], 'slip.jpg', { type: 'image/jpeg' });
    await clientRequisitionRepository.attachPickupSlip('p1', file, 'Picking slip');
    expect(h.calls.from).toEqual(['client_requisition_pickups']);
    expect(h.calls.eq[0]).toEqual(['id', 'p1']);
    expect(uploadStockDocumentFile).toHaveBeenCalledWith('o1', 'doc1', file, 'Picking slip · PS-42');
  });

  it('schedules a pickup by assigning a task and saving its date on the call-off', async () => {
    h.queue.push({ data: null, error: null });
    await clientRequisitionRepository.schedulePickup({ requisitionId: 'r1', projectId: 'project1', number: 'CSR-1', workOrderNumber: 'WO-42', date: '2026-12-20', assigneeId: 'storekeeper1' });
    expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ project_id: 'project1', assignee_id: 'storekeeper1', end_date: '2026-12-20', description: 'CSR-1 · WO-42' }));
    expect(h.calls.rpc[0]).toEqual(['csr_schedule_pickup', { p_requisition_id: 'r1', p_pickup_on: '2026-12-20', p_task_id: 'task1' }]);
  });

  it('retries linking a previously created task without creating another one', async () => {
    h.queue.push({ data: null, error: null });
    await clientRequisitionRepository.schedulePickup({ requisitionId: 'r1', projectId: 'project1', number: 'CSR-1', workOrderNumber: 'WO-42', date: '2026-12-20', assigneeId: 'storekeeper1', taskId: 'task1' });
    expect(createTask).not.toHaveBeenCalled();
    expect(h.calls.rpc[0]).toEqual(['csr_schedule_pickup', { p_requisition_id: 'r1', p_pickup_on: '2026-12-20', p_task_id: 'task1' }]);
  });

  it('FR-CSR-006/008 reservation and release go through their own RPCs', async () => {
    h.queue.push({ data: 'e1', error: null }, { data: 'e2', error: null });
    await clientRequisitionRepository.recordReservation('l1', { quantity: '60', clientReference: 'CL-1' });
    await clientRequisitionRepository.recordRelease('l1', { quantity: '10', reason: 'client took it back' });
    expect(h.calls.rpc.map((c) => c[0])).toEqual(['csr_record_reservation', 'csr_record_release']);
  });

  it('a refusal keeps its Postgres code and message', async () => {
    h.queue.push({ data: null, error: { message: 'CSR_OVER_COLLECT: only 5 is still to collect', code: 'P0001' } });
    await expect(clientRequisitionRepository.recordPickup('l1', { quantity: '9', warehouseId: 'w1' })).rejects.toMatchObject({ code: 'P0001', message: expect.stringContaining('CSR_OVER_COLLECT') });
  });
});

describe('getWorkOrderClientMaterial', () => {
  it('AC-CSR-003 a work order with no requisition reads the requisitions only and returns empty lists', async () => {
    h.queue.push({ data: [], error: null });
    const r = await clientRequisitionRepository.forWorkOrder('wo1');
    expect(r).toEqual({ requisitions: [], lines: [], events: [], pickups: [] });
    expect(h.calls.from).toEqual(['client_requisitions']);
    expect(h.calls.rpc).toEqual([]);
  });

  it('FR-CSR-018 maps requisitions, rollup lines, events and pickups; quantities stay strings', async () => {
    h.queue.push({ data: [{ id: 'r1', number: 'CSR-1', work_order_id: 'wo1', project_id: 'p1', client_reference: 'CL', status: 'open', created_by: 'u1', created_at: 't', sent_at: 't2' }], error: null });
    h.queue.push({ data: [{ line_id: 'l1', requisition_id: 'r1', requisition_number: 'CSR-1', requisition_status: 'open', stock_item_id: 'i1', item_code: 'CEM', item_name: 'Cement', unit_code: 'BAG', takeoff_quantity: 100, requested_quantity: 100 }], error: null });
    h.queue.push({ data: [{ id: 'e1', requisition_id: 'r1', line_id: 'l1', kind: 'reserved', quantity: 60, client_reference: 'CL-1', event_on: '2026-11-20', reason: null, recorded_by: 'u2', created_at: 't' }], error: null });
    h.queue.push({ data: [{ id: 'p1', requisition_id: 'r1', line_id: 'l1', quantity: 50, picked_up_on: '2026-11-20', collector: null, paper_reference: null, warehouse_id: 'w1', stock_document_id: 'd1' }], error: null });
    h.queue.push({ data: [{ id: 'l1', work_order_line_id: 'contract-line' }], error: null });
    const r = await dal.getWorkOrderClientMaterial('wo1');
    expect(r.lines[0].workOrderLineId).toBe('contract-line');
    expect(r.requisitions[0]).toMatchObject({ id: 'r1', status: 'open', clientReference: 'CL' });
    expect(r.lines[0]).toMatchObject({ id: 'l1', itemName: 'Cement', unit: 'BAG', takeoffQuantity: '100', requestedQuantity: '100', requisitionStatus: 'open' });
    expect(r.events[0]).toMatchObject({ kind: 'reserved', quantity: '60', lineId: 'l1' });
    expect(r.pickups[0]).toMatchObject({ quantity: '50', stockDocumentId: 'd1' });
    expect(h.calls.rpc[0]).toEqual(['csr_work_order_rollup', { p_work_order_id: 'wo1' }]);
    expect(h.calls.range).toEqual(Array.from({ length: 5 }, () => [0, 999]));
  });
});
