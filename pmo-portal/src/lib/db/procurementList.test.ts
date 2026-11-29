import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));

const { getProcurementListFigures, getProcurementListPage } = await import('./procurementList');

describe('PERF-1130 procurement list server reads', () => {
  beforeEach(() => rpc.mockReset());

  it('reads one page with its filters, sort and window, and hands each row its linked documents', async () => {
    rpc.mockImplementation(async (fn: string) => (fn === 'procurement_list_page'
      ? { data: { total: 120, rows: [{ id: 'p1', status: 'Ordered', erp_documents: [{ procurementId: 'p1', doctype: 'Purchase Order', grandTotal: 5, outstanding: null, docDate: null }] }] }, error: null }
      : { data: [], error: null }));
    const page = await getProcurementListPage({ tab: 'needs-you', q: 'pump' }, { key: 'value', dir: 'desc' }, 50, 50);
    expect(rpc).toHaveBeenCalledWith('procurement_list_page', { p_filters: { tab: 'needs-you', q: 'pump' }, p_sort: 'value', p_dir: 'desc', p_offset: 50, p_limit: 50 });
    expect(page.total).toBe(120);
    expect(page.rows[0]).toEqual({ id: 'p1', status: 'Ordered', linkedDocuments: [{ procurementId: 'p1', doctype: 'Purchase Order', grandTotal: 5, outstanding: null, docDate: null }] });
  });

  it('a null limit reads every matching row; a requested row gets its approval route', async () => {
    rpc.mockImplementation(async (fn: string) => (fn === 'procurement_list_page'
      ? { data: { total: 1, rows: [{ id: 'p2', status: 'Requested', erp_documents: [] }] }, error: null }
      : { data: [{ procurement_id: 'p2', route: 'flat', reason: null, approvers: [], request_amount: 10, line_budget: null, line_used: null }], error: null }));
    const page = await getProcurementListPage({}, undefined, 0, null);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_limit: null, p_offset: 0 });
    expect(rpc).toHaveBeenCalledWith('get_procurement_approval_routes', { p_ids: ['p2'] });
    expect(page.rows[0].approvalRoute?.route).toBe('flat');
  });

  it('surfaces a failed read as an error, never an empty list', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom', code: '42501' } });
    await expect(getProcurementListPage({})).rejects.toThrow('boom');
    await expect(getProcurementListFigures({})).rejects.toThrow('boom');
  });
});
