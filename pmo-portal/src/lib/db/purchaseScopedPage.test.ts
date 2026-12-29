import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
import { getPurchaseScopedPage, getPurchaseScopedRest, readRemainingPurchasePages } from './purchaseScopedPage';

const row = (n: number) => ({ id: `id-${String(n).padStart(3, '0')}`, title: `Purchase ${n}`, created_at: '2026-01-01T00:00:00Z', status: 'Draft', currency: 'USD', total_value: 0,
  project_id: null, vendor_id: null, requested_by_id: null, project: null, vendor: null, requested_by: null,
  purchase_requests: [], purchase_orders: [], procurement_invoices: [], payments: [], receipts: [], status_events: [], erp_documents: [] });
const totals = (n: number) => n === 0 ? [] : [{ currency: 'USD', status: 'Draft', count: n, unknown_count: 0, known_amount: 0,
  unpaid_unknown_count: 0, unpaid_known_amount: 0, pay_unknown_count: 0, pay_known_amount: 0, needs_unknown_count: 0, needs_known_amount: 0 }];
const page = (rows: ReturnType<typeof row>[], total: number) => ({ rows, total, filtered_total: total, set_revision: 'original', needs_you_total: 0, may_order: false, may_read_all_cases: false, totals: totals(total), filtered_totals: totals(total), needs_you_totals: [], approval_routes: [] });
beforeEach(() => { h.rpc.mockReset(); h.from.mockReset(); });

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

describe('the rest of a long list, read together (#2480)', () => {
  const at = (n: number) => ({ ...row(n), id: `id-${String(n).padStart(5, '0')}` });
  type Row = ReturnType<typeof row>;
  /** A live table: `scoped` is what the function answers, `table` what a plain read of the same table answers. */
  function live(scoped: Row[], table: Row[] = scoped) {
    const state = { scoped, table, revision: 'original', live: 0, maxLive: 0, pages: 0, onPage: undefined as undefined | ((n: number) => void) };
    const slow = async <T>(run: () => T) => {
      state.live++; state.maxLive = Math.max(state.maxLive, state.live);
      await new Promise((r) => setTimeout(r, 1));
      state.live--;
      return run();
    };
    h.rpc.mockImplementation((_: string, args: { p_after_id?: string; p_filters: { remainder?: boolean } }) => {
      state.pages++;
      state.onPage?.(state.pages);
      const rows = state.scoped.filter((r) => !args.p_after_id || r.id > args.p_after_id).slice(0, args.p_filters.remainder ? 1000 : 50);
      const answer = { ...page(rows, state.scoped.length), set_revision: state.revision };
      return slow(() => ({ data: answer, error: null }));
    });
    h.from.mockImplementation(() => {
      let after = '';
      const b = {
        select: () => b, order: () => b,
        or: (f: string) => { after = /id\.gt\."?([^")]+)/u.exec(f)![1]; return b; },
        range: (a: number, z: number) => slow(() => ({ data: state.table.filter((r) => r.id > after).slice(a, z + 1), error: null })),
      };
      return b;
    });
    return state;
  }
  const many = (n: number) => Array.from({ length: n }, (_, i) => at(i + 1));
  const start = async () => {
    const first = await getPurchaseScopedPage();
    return { first, from: { createdAt: first.rows[49].created_at, id: first.rows[49].id } };
  };

  it('keeps the order, reads every row once and sends at most four requests at once', async () => {
    const state = live(many(6200));
    const { first, from } = await start();
    const rest = await getPurchaseScopedRest(first, from, 50);
    expect(rest.rows.map((r) => r.id)).toEqual(many(6200).slice(50).map((r) => r.id));
    expect(state.maxLive).toBe(4);
    expect(state.pages).toBe(1 + 7);
  });

  it('reads every row of a person who sees only part of the table', async () => {
    const all = many(9000);
    const mine = all.filter((_, i) => i < 60 || i % 2 === 0);
    live(mine, all);
    const { first, from } = await start();
    expect((await getPurchaseScopedRest(first, from, 50)).rows.map((r) => r.id)).toEqual(mine.slice(50).map((r) => r.id));
  });

  it.each([2, 3, 5])('answers with the changed revision, never a mixed list, when a purchase is added before page %i', async (n) => {
    const state = live(many(5024));
    const { first, from } = await start();
    state.onPage = (count) => { if (count === n) { state.scoped = [at(0), ...state.scoped]; state.revision = 'one more'; } };
    expect((await getPurchaseScopedRest(first, from, 50)).setRevision).toBe('one more');
  });

  it('fails as a whole when one page or the page starts fail', async () => {
    const state = live(many(5024));
    const { first, from } = await start();
    const answer = h.rpc.getMockImplementation()!;
    h.rpc.mockImplementation((name: string, args: never) => state.pages === 3 ? Promise.resolve({ data: null, error: { message: 'page boom' } }) : answer(name, args));
    await expect(getPurchaseScopedRest(first, from, 50)).rejects.toThrow('page boom');
    h.from.mockImplementation(() => { const b = { select: () => b, order: () => b, or: () => b, range: async () => ({ data: null, error: { message: 'start boom' } }) }; return b; });
    await expect(getPurchaseScopedRest(first, from, 50)).rejects.toThrow('start boom');
  });
});
