import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_SCAN_SIZE } from '@/src/lib/pagedRead';
import { repositories } from '@/src/lib/repositories';

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(input: URL | string | Request) => Promise<Response>>(),
}));

vi.mock('@/src/lib/supabase/client', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return { supabase: createClient('https://example.test', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchMock },
  }) };
});

const reports = repositories.dailySiteReport;
const workOrder = (id: string, status = 'Issued') => ({ id, wo_number: 'WO-' + id, title: 'Pipe run', status });
const line = (id: string, itemCode = 'BOQ-' + id) => ({
  id, boq_item_id: 'boq-' + id,
  boq_items: { item_code: itemCode, description: 'Pipe run', unit: 'm', catalogue_item_id: null },
});
const enqueue = (body: unknown, status = 200) => fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
const requests = () => fetchMock.mock.calls.map(([input]) => new URL(String(input)));
const contractProjection = 'id,boq_item_id,boq_items(item_code,description,unit,catalogue_item_id)';
const term = String.raw`50%_\pipe`;
const quotedPattern = String.raw`"%50\\%\\_\\\\pipe%"`;
const refused = { message: 'Read refused', code: '42501' };

beforeEach(() => { fetchMock.mockReset(); });

describe('site report picker repository requests', () => {
  it('searches eligible orders in the project across the 25-plus-one page boundary', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => workOrder(String(i)));
    enqueue(rows);
    enqueue(rows.slice(25));
    const input = { projectId: 'project-a', query: ' ' + term + ' ' };
    expect(await reports.searchWorkOrders({ ...input, offset: 0 })).toEqual({ rows: rows.slice(0, 25), hasMore: true });
    expect(await reports.searchWorkOrders({ ...input, offset: 25 })).toEqual({ rows: rows.slice(25), hasMore: false });
    expect(requests().map(({ pathname, searchParams }) => [pathname, Object.fromEntries(searchParams)])).toEqual(
      ['0', '25'].map((offset) => ['/rest/v1/work_orders', {
        select: 'id,wo_number,title,status',
        project_id: 'eq.project-a',
        status: 'not.in.(Cancelled,Closed)',
        or: `(wo_number.ilike.${quotedPattern},title.ilike.${quotedPattern})`,
        order: 'created_at.desc,id.asc',
        offset,
        limit: '26',
      }]),
    );
  });

  it.each(['Closed', 'Cancelled', 'Issued'])('resolves a saved %s order by project and ID outside the picker page', async (status) => {
    const saved = workOrder('off-page', status);
    enqueue([saved]);
    enqueue([]);
    expect(await reports.getWorkOrderChoice('project-a', saved.id)).toEqual(saved);
    expect(await reports.getWorkOrderChoice('project-b', saved.id)).toBeNull();
    expect(requests().map(({ pathname, searchParams }) => [pathname, Object.fromEntries(searchParams)])).toEqual(
      ['project-a', 'project-b'].map((projectId) => ['/rest/v1/work_orders', {
        select: 'id,wo_number,title,status', project_id: 'eq.' + projectId, id: 'eq.off-page',
      }]),
    );
  });

  it('searches embedded BOQ names on the work order in stable pages and keeps unnamed lines in the empty search', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => line(String(i), 'same-code'));
    const unnamed = { ...line('unnamed'), boq_items: null };
    enqueue(rows);
    enqueue(rows.slice(25));
    enqueue([unnamed]);
    const input = { workOrderId: 'order-a', query: term };
    const first = await reports.searchContractItems({ ...input, offset: 0 });
    expect(first.rows.map(({ id }) => id)).toEqual(rows.slice(0, 25).map(({ id }) => id));
    expect(first.hasMore).toBe(true);
    expect(await reports.searchContractItems({ ...input, offset: 25 })).toEqual({ rows: [{
      id: '25', boq_item_id: 'boq-25', item_code: 'same-code', description: 'Pipe run', unit: 'm', catalogue_item_id: null,
    }], hasMore: false });
    expect(await reports.searchContractItems({ ...input, query: ' ', offset: 0 })).toEqual({ rows: [{
      id: 'unnamed', boq_item_id: 'boq-unnamed', item_code: '', description: '', unit: '', catalogue_item_id: null,
    }], hasMore: false });
    const common = { select: contractProjection, work_order_id: 'eq.order-a', order: 'boq_items(item_code).asc,id.asc', limit: '26' };
    expect(requests().map(({ pathname }) => pathname)).toEqual(Array(3).fill('/rest/v1/work_order_lines'));
    expect(requests().map(({ searchParams }) => Object.fromEntries(searchParams))).toEqual([
      ...['0', '25'].map((offset) => ({
        ...common, offset, 'boq_items.or': `(item_code.ilike.${quotedPattern},description.ilike.${quotedPattern})`,
        boq_items: 'not.is.null',
      })),
      { ...common, offset: '0' },
    ]);
  });

  it('names only requested IDs in bounded work-order reads, independently of the search page', async () => {
    const rows = Array.from({ length: 27 }, (_, i) => line('saved-' + i));
    const ids = rows.map(({ id }) => id);
    enqueue(rows.slice(0, 25));
    enqueue(rows.slice(25));
    const selected = await reports.getContractItems('order-a', [...ids, ids[0]]);
    expect(selected.map(({ id, item_code }) => [id, item_code])).toEqual(rows.map(({ id, boq_items }) => [id, boq_items.item_code]));
    expect(await reports.getContractItems('order-a', [])).toEqual([]);
    expect(requests().map(({ pathname, searchParams }) => [pathname, Object.fromEntries(searchParams)])).toEqual(
      [ids.slice(0, 25), ids.slice(25)].map((chunk) => ['/rest/v1/work_order_lines', {
        select: contractProjection, work_order_id: 'eq.order-a', id: `in.(${chunk.join(',')})`, limit: String(chunk.length),
      }]),
    );
  });

  it('keeps the separate calculation read complete and sorted after all pages arrive', async () => {
    enqueue(Array.from({ length: PAGE_SCAN_SIZE }, (_, i) => line(String(i), 'B')));
    enqueue([line('last', 'A')]);
    const rows = await reports.listContractItems('order-a');
    expect(rows).toHaveLength(PAGE_SCAN_SIZE + 1);
    expect(rows.slice(0, 2).map(({ id }) => id)).toEqual(['last', '0']);
    expect(requests().map(({ pathname, searchParams }) => [pathname, Object.fromEntries(searchParams)])).toEqual(
      ['0', String(PAGE_SCAN_SIZE)].map((offset) => ['/rest/v1/work_order_lines', {
        select: contractProjection, work_order_id: 'eq.order-a', order: 'id.asc', offset, limit: String(PAGE_SCAN_SIZE),
      }]),
    );
  });

  it.each([
    ['order search', () => reports.searchWorkOrders({ projectId: 'project-a', query: term, offset: 0 })],
    ['saved order', () => reports.getWorkOrderChoice('project-a', 'saved')],
    ['contract search', () => reports.searchContractItems({ workOrderId: 'order-a', query: term, offset: 0 })],
  ] as const)('propagates a refused %s', async (_read, read) => {
    enqueue(refused, 403);
    await expect(read()).rejects.toMatchObject(refused);
  });

  it('propagates a later ID batch failure without resolving a partial list', async () => {
    enqueue([line('0')]);
    enqueue(refused, 403);
    await expect(reports.getContractItems('order-a', Array.from({ length: 26 }, (_, i) => String(i))))
      .rejects.toMatchObject(refused);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
