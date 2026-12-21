import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { getPurchaseScopedPage, readRemainingPurchasePages } from './purchaseScopedPage';

const row = (n: number) => ({ id: `id-${String(n).padStart(3, '0')}`, title: `Purchase ${n}`, created_at: '2026-01-01T00:00:00Z', status: 'Draft', currency: 'USD', total_value: 0,
  project_id: null, vendor_id: null, requested_by_id: null, project: null, vendor: null, requested_by: null,
  purchase_requests: [], purchase_orders: [], procurement_invoices: [], payments: [], receipts: [], status_events: [], erp_documents: [] });
const totals = (n: number) => n === 0 ? [] : [{ currency: 'USD', status: 'Draft', count: n, unknown_count: 0, known_amount: 0,
  unpaid_unknown_count: 0, unpaid_known_amount: 0, pay_unknown_count: 0, pay_known_amount: 0, needs_unknown_count: 0, needs_known_amount: 0 }];
const page = (rows: ReturnType<typeof row>[], total: number) => ({ rows, total, filtered_total: total, set_revision: 'original', needs_you_total: 0, may_order: false, may_read_all_cases: false, totals: totals(total), filtered_totals: totals(total), needs_you_totals: [], approval_routes: [] });
beforeEach(() => h.rpc.mockReset());

describe('scoped purchase pages', () => {
  it('passes the filter and cursor and preserves server totals', async () => {
    h.rpc.mockResolvedValue({ data: page([row(51)], 51), error: null });
    const result = await getPurchaseScopedPage({ cursor: { createdAt: row(50).created_at, id: row(50).id }, filters: { q: 'pump' } });
    expect(h.rpc).toHaveBeenCalledWith('purchase_list_page', { p_after_created_at: row(50).created_at, p_after_id: row(50).id, p_filters: { q: 'pump' } });
    expect(result).toMatchObject({ filteredTotal: 51, total: 51, rows: [{ id: 'id-051' }] });
  });
  it('reads every remaining page using the last row and the same filter', async () => {
    const first = page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 52);
    h.rpc.mockResolvedValueOnce({ data: first, error: null }).mockResolvedValueOnce({ data: page([row(51), row(52)], 52), error: null });
    const initial = await getPurchaseScopedPage({ filters: { project: 'p' } });
    const remaining = await readRemainingPurchasePages(initial, { project: 'p' });
    expect(remaining.map((r) => r.id)).toEqual(['id-051', 'id-052']);
    expect(h.rpc).toHaveBeenLastCalledWith('purchase_list_page', { p_after_created_at: row(50).created_at, p_after_id: row(50).id, p_filters: { project: 'p' } });
  });
  it('does not issue an empty page after an exact multiple of fifty', async () => {
    h.rpc.mockResolvedValueOnce({ data: page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 100), error: null })
      .mockResolvedValueOnce({ data: page(Array.from({ length: 50 }, (_, i) => row(i + 51)), 100), error: null });
    const initial = await getPurchaseScopedPage();
    expect(await readRemainingPurchasePages(initial, {})).toHaveLength(50);
    expect(h.rpc).toHaveBeenCalledTimes(2);
  });
  it('propagates refusal and rejects invalid or incomplete pages', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'refused' } });
    await expect(getPurchaseScopedPage()).rejects.toMatchObject({ code: '42501' });
    h.rpc.mockResolvedValueOnce({ data: { rows: [] }, error: null });
    await expect(getPurchaseScopedPage()).rejects.toThrow();
    h.rpc.mockResolvedValueOnce({ data: { ...page([row(1)], 1), totals: [] }, error: null });
    await expect(getPurchaseScopedPage()).rejects.toThrow('Purchase page unavailable');
    h.rpc.mockResolvedValueOnce({ data: page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 52), error: null });
    const initial = await getPurchaseScopedPage();
    h.rpc.mockResolvedValueOnce({ data: page([], 52), error: null });
    await expect(readRemainingPurchasePages(initial, {})).rejects.toThrow();
  });
  it('refuses duplicate rows or totals that change during paging', async () => {
    const initialRaw = page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 52);
    h.rpc.mockResolvedValueOnce({ data: initialRaw, error: null });
    const initial = await getPurchaseScopedPage();
    h.rpc.mockResolvedValueOnce({ data: page([row(50), row(51)], 52), error: null });
    await expect(readRemainingPurchasePages(initial, {})).rejects.toThrow('changed while loading');
    h.rpc.mockResolvedValueOnce({ data: page([row(51), row(52)], 53), error: null });
    await expect(readRemainingPurchasePages(initial, {})).rejects.toThrow('changed while loading');
  });
});

it('keeps linked money and stage dates on the scoped row without another read', async () => {
  const doc = { doctype: 'Purchase Invoice', grand_total: 15, outstanding_amount: 0, doc_date: '2026-01-01' };
  h.rpc.mockResolvedValue({ data: { ...page([], 1), rows: [{ ...row(1), erp_documents: [doc] }] }, error: null });
  const result = await getPurchaseScopedPage();
  expect(result.rows[0]).toMatchObject({
    linkedPurchaseDocuments: [{ procurementId: 'id-001', doctype: 'Purchase Invoice', grandTotal: 15, outstanding: 0, docDate: '2026-01-01' }],
  });
  h.rpc.mockResolvedValue({ data: { ...page([], 1), rows: [{ ...row(1), erp_documents: [{ ...doc, outstanding_amount: 'bad' }] }] }, error: null });
  await expect(getPurchaseScopedPage()).rejects.toThrow('Purchase page unavailable');
});

it('rejects an earlier linked invoice change even with the same visible ids and totals', async () => {
  const start = page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 52);
  h.rpc.mockResolvedValueOnce({ data: start, error: null })
    .mockResolvedValueOnce({ data: { ...page([row(51), row(52)], 52), set_revision: 'invoice-date-edited' }, error: null });
  await expect(readRemainingPurchasePages(await getPurchaseScopedPage(), {})).rejects.toThrow('changed while loading');
});

it('rejects an unversioned scoped response', async () => {
  h.rpc.mockResolvedValueOnce({ data: { ...page([], 0), set_revision: null }, error: null });
  await expect(getPurchaseScopedPage()).rejects.toThrow('Purchase page unavailable');
});

it('accepts more than fifty rows only on an explicit whole-set continuation', async () => {
  const start = page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 1050);
  const tail = page(Array.from({ length: 1000 }, (_, i) => row(i + 51)), 1050);
  h.rpc.mockResolvedValueOnce({ data: start, error: null }).mockResolvedValue({ data: tail, error: null });
  const initial = await getPurchaseScopedPage();
  await expect(getPurchaseScopedPage()).rejects.toThrow('Purchase page unavailable');
  const cursor = { createdAt: row(50).created_at, id: row(50).id };
  await expect(getPurchaseScopedPage({ cursor })).rejects.toThrow('Purchase page unavailable');
  await expect(readRemainingPurchasePages(initial, { project: 'p' })).resolves.toHaveLength(1000);
  expect(h.rpc).toHaveBeenLastCalledWith('purchase_list_page', {
    p_after_created_at: cursor.createdAt, p_after_id: cursor.id, p_filters: { project: 'p', remainder: true },
  });
});

it('limits each continuation to 1000 rows and follows the next cursor', async () => {
  const start = page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 1051);
  const rest = Array.from({ length: 1001 }, (_, i) => row(i + 51));
  h.rpc.mockResolvedValueOnce({ data: start, error: null })
    .mockResolvedValueOnce({ data: page(rest, 1051), error: null })
    .mockResolvedValueOnce({ data: page(rest.slice(0, 1000), 1051), error: null })
    .mockResolvedValueOnce({ data: page(rest.slice(1000), 1051), error: null });
  const initial = await getPurchaseScopedPage();
  await expect(readRemainingPurchasePages(initial, {})).rejects.toThrow('Purchase page unavailable');
  await expect(readRemainingPurchasePages(initial, {})).resolves.toHaveLength(1001);
  expect(h.rpc).toHaveBeenLastCalledWith('purchase_list_page', expect.objectContaining({ p_after_id: row(1050).id }));
});

it('sends the query cancel signal to the scoped page and stops on cancellation', async () => {
  const { signal } = new AbortController();
  const start = page(Array.from({ length: 50 }, (_, i) => row(i + 1)), 52);
  const tail = page([row(51), row(52)], 52);
  const firstAbort = vi.fn(() => Promise.resolve({ data: start, error: null }));
  const nextAbort = vi.fn(() => Promise.resolve({ data: tail, error: null }));
  h.rpc.mockReset().mockReturnValueOnce({ abortSignal: firstAbort }).mockReturnValueOnce({ abortSignal: nextAbort });
  const initial = await getPurchaseScopedPage({}, undefined, signal);
  const remaining = await readRemainingPurchasePages(initial, {}, undefined, signal);
  expect(firstAbort).toHaveBeenCalledWith(signal);
  expect(nextAbort).toHaveBeenCalledWith(signal);
  expect(remaining.map((r) => r.id)).toEqual(['id-051', 'id-052']);

  h.rpc.mockReset();
  const aborted = AbortSignal.abort();
  await expect(getPurchaseScopedPage({}, undefined, aborted)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(readRemainingPurchasePages(initial, {}, undefined, aborted)).rejects.toMatchObject({ name: 'AbortError' });
  expect(h.rpc).not.toHaveBeenCalled();
});
