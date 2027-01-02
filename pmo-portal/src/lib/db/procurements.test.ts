import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setHidePricesActive } from '@/src/lib/priceReadPath';

const { mockSelect, mockFrom, mockRange, mockEq, mockOr, rpcSpy } = vi.hoisted(() => {
  const rpcSpy = vi.fn();
  const mockOr = vi.fn();
  const mockSelect = vi.fn();
  const mockEq = vi.fn();
  const mockFrom = vi.fn();
  const mockRange = vi.fn();
  return { mockSelect, mockFrom, mockRange, mockEq, mockOr, rpcSpy };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: mockFrom, rpc: rpcSpy } }));

import {
  listProcurements,
  listProcurementsByProject,
  listProcurementsByVendor,
  getProjectCommittedSpend,
  getProjectReservedSpend,
  COMMITTED_STATUSES,
  RESERVED_STATUSES,
} from './procurements';

function makeBuilder(resolved: { data: unknown; error: unknown }) {
  const builder = {
    select: mockSelect,
    range: mockRange,
    eq: mockEq,
    or: mockOr,
    order: () => builder,
    overrideTypes: () => builder,
    gt: () => builder,
    limit: () => builder,
    then: (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(resolved).then(resolve, reject),
  };
  mockSelect.mockReturnValue(builder);
  mockRange.mockReturnValue(builder);
  mockEq.mockReturnValue(builder);
  mockOr.mockReturnValue(builder);
  mockFrom.mockReturnValue(builder);
  return builder;
}

beforeEach(() => { mockOr.mockReset(); mockEq.mockReset(); mockFrom.mockReset(); mockSelect.mockReset(); mockRange.mockReset(); rpcSpy.mockReset().mockResolvedValue({ data: [], error: null }); });

describe('listProcurements scope', () => {
  it('PERF-1128: scope.userId reads only own requests plus the managed projects\' purchases, server-side', async () => {
    makeBuilder({ data: [], error: null });
    mockEq.mockImplementation((col: string) => {
      const b = mockFrom.mock.results[0].value;
      return col === 'project_manager_id' ? { limit: () => Promise.resolve({ data: [{ id: 'p1' }, { id: 'p2' }], error: null }) } : b;
    });
    await listProcurements({ withRefs: true, withSharedDetails: true, scope: { userId: 'u1' } });
    expect(mockEq).toHaveBeenCalledWith('project_manager_id', 'u1');
    expect(mockOr).toHaveBeenCalledWith('requested_by_id.eq.u1,project_id.in.(p1,p2)');
  });

  it('PERF-1128: a manager of no project reads own requests only', async () => {
    makeBuilder({ data: [], error: null });
    mockEq.mockImplementation((col: string) => (col === 'project_manager_id'
      ? { limit: () => Promise.resolve({ data: [], error: null }) } : mockFrom.mock.results[0].value));
    await listProcurements({ withRefs: true, withSharedDetails: true, scope: { userId: 'u1' } });
    expect(mockOr).toHaveBeenCalledWith('requested_by_id.eq.u1');
  });

  it('uses the supplied session for the list and its approval routes', async () => {
    makeBuilder({ data: [{ id: 'p1', status: 'Requested' }], error: null });
    rpcSpy.mockClear();
    const scoped = { from: vi.fn(mockFrom), rpc: vi.fn().mockResolvedValue({ data: [], error: null }) };
    await listProcurements({ withRefs: true, withSharedDetails: true }, scoped as never);
    expect(scoped.from).toHaveBeenCalled();
    expect(scoped.rpc).toHaveBeenCalledWith('get_procurement_approval_routes', { p_ids: ['p1'] });
    expect(rpcSpy).not.toHaveBeenCalled();
  });

  it('PERF-1128: no scope sends no scope filter', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements({ withRefs: true, withSharedDetails: true });
    expect(mockOr).not.toHaveBeenCalled();
  });
});

/** What a screen needs to work out the open amount of a bill. */
const BILL_MONEY = 'id,amount,tax_treatment,tax_amount,withheld_amount,deduction_amount,erp_docstatus,erp_cancelled_at';
const PAYMENT_MONEY = 'invoice_id,amount,erp_docstatus,erp_cancelled_at';

describe('listProcurements', () => {
  it('S14: home keeps the masked source and masked money embeds when prices are hidden', async () => {
    setHidePricesActive(true);
    rpcSpy.mockReturnValue(makeBuilder({ data: [], error: null }));
    await listProcurements({ homeReadyToPay: true });
    expect(rpcSpy).toHaveBeenCalledWith('supplier_payables');
    expect(mockSelect.mock.calls.at(-1)![0]).toContain(`procurement_invoices:procurement_invoices_masked(${BILL_MONEY},invoice_date,voided_at)`);
    expect(mockSelect.mock.calls.at(-1)![0]).toContain(`payments:payments_masked(${PAYMENT_MONEY},status)`);
  });
  it('S14: home reads only the purchases that still owe, with the card and unpaid inputs', async () => {
    rpcSpy.mockReturnValue(makeBuilder({ data: [{ id: 'paid-in-part', status: 'Paid' }], error: null }));
    expect(await listProcurements({ homeReadyToPay: true })).toEqual([{ id: 'paid-in-part', status: 'Paid' }]);
    expect(rpcSpy).toHaveBeenCalledExactlyOnceWith('supplier_payables');
    expect(mockEq).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
    const selection = mockSelect.mock.calls.at(-1)![0];
    expect(selection).not.toContain('*');
    expect(selection).not.toMatch(/purchase_requests|purchase_orders|requested_by|open_commitment/);
    expect(selection).toContain(`procurement_invoices(${BILL_MONEY},invoice_date,voided_at)`);
    expect(selection).toContain(`payments(${PAYMENT_MONEY},status)`);
  });
  it('Payables reads the purchases that still owe in one request, with the lean inputs', async () => {
    rpcSpy.mockReturnValue(makeBuilder({ data: [], error: null }));
    await listProcurements({ lean: true, payable: true });
    expect(rpcSpy).toHaveBeenCalledExactlyOnceWith('supplier_payables');
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockSelect.mock.calls.at(-1)![0]).toContain('project:projects(name,short_name,code,project_manager_id)');
  });
  it('selects procurements joining project/vendor/requester; returns rows (AC-509, FR-DAL-PROC-001)', async () => {
    const rows = [{
      id: '60000000-0000-0000-0000-000000000001', code: 'PROC-2026-004',
      title: 'Workstations & AV', status: 'Vendor Quoted', total_value: 150000,
      project_id: '40000000-0000-0000-0000-000000000001',
      requested_by_id: '00000000-0000-0000-0000-0000000000a2', vendor_id: null,
      created_at: '2026-02-05T00:00:00Z',
      project: { name: 'Innovate Corp HQ Fit-Out', code: 'PRJ-001' },
      vendor: null, requested_by: { full_name: 'Alice Manager' },
    }];
    makeBuilder({ data: rows, error: null });
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    const result = await listProcurements();
    expect(mockFrom).toHaveBeenCalledWith('procurements');
    expect(mockSelect).toHaveBeenCalledWith(
      '*, project:projects(name,short_name,code), vendor:companies(name), requested_by:profiles!procurements_requested_by_id_fkey(full_name)',
      { count: 'planned' }, // PERF-1129: page 1 also asks for the planned row count, which decides how the rest is read
    );
    expect(result[0].project?.name).toBe('Innovate Corp HQ Fit-Out');
    expect(result[0].requested_by?.full_name).toBe('Alice Manager');
    expect(result[0].vendor).toBeNull();
  });

  it('PERF-APPR-1: { status } filters server-side and keeps the default select', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements({ status: 'Requested' });
    expect(mockEq).toHaveBeenCalledWith('status', 'Requested');
    expect(mockSelect.mock.calls.at(-1)![0]).toBe('*, project:projects(name,short_name,code), vendor:companies(name), requested_by:profiles!procurements_requested_by_id_fkey(full_name)');
    mockEq.mockClear();
    await listProcurements();
    expect(mockEq).not.toHaveBeenCalled();
  });

  it('AC-EXT-001: the shared select carries NO record-reference embeds; only { withRefs: true } adds them', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements();
    expect(mockSelect.mock.calls.at(-1)![0]).not.toMatch(/external_ref/);
    await listProcurements({ withRefs: true });
    const sel = mockSelect.mock.calls.at(-1)![0] as string;
    expect(sel).toContain('pr_refs:purchase_requests(external_ref)');
    expect(sel).toContain('po_refs:purchase_orders(external_ref)');
    expect(sel).toContain('vi_refs:procurement_invoices(external_ref)');
    expect(sel).not.toContain('purchase_requests(amount,date,created_at,external_ref)');
  });

  it('AC-1402: the shared list gets batched money, stage, and project-manager inputs', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements({ withRefs: true, withSharedDetails: true });
    const sel = mockSelect.mock.calls.at(-1)![0] as string;
    expect(sel).toContain('project:projects(name,short_name,code,project_manager_id)');
    expect(sel).toContain('purchase_requests(amount,date,created_at,external_ref)');
    expect(sel).toContain('purchase_orders(amount,date,created_at,external_ref)');
    expect(sel).toContain('receipts:procurement_receipts(receipt_date,created_at)');
    expect(sel).toContain(`procurement_invoices(${BILL_MONEY},currency,invoice_date,created_at,erp_outstanding_amount,external_ref,voided_at,status)`);
    expect(sel).toContain(`payments(${PAYMENT_MONEY},currency,date,created_at,status)`);
    expect(sel).toContain('status_events:procurement_status_events(to_status,created_at)');
  });

  it('PERF-1130: the company list reads exact columns, not `*`, and no open-commitment figure (no list screen reads it)', async () => {
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    makeBuilder({ data: [{ id: 'a', status: 'Ordered' }, { id: 'b', status: 'Paid' }, { id: 'c', status: 'Draft' }], error: null });
    const rows = await listProcurements({ withRefs: true, withSharedDetails: true });
    const sel = mockSelect.mock.calls.at(-1)![0] as string;
    expect(sel.startsWith('id,title,code,pr_number,status,currency,total_value,created_at,updated_at,project_id,vendor_id,requested_by_id,budget_category,')).toBe(true);
    expect(sel).not.toMatch(/(^|,)\*/);
    expect(sel).not.toContain('open_commitment');
    expect(sel).not.toMatch(/pr_refs|po_refs|vi_refs/); // the PR / PO / invoice references ride on the nested rows the list already reads
    expect(rpcSpy).not.toHaveBeenCalledWith('procurement_open_commitments', expect.anything());
    expect(rows.map((r) => r.open_commitment)).toEqual([undefined, undefined, undefined]);
  });

  it('PERF-PROC-1: a project\'s list still attaches the open commitment from one set-based RPC, and a failed read throws', async () => {
    rpcSpy.mockReset().mockResolvedValue({ data: [{ procurement_id: 'a', amount: '400.50' }, { procurement_id: 'b', amount: null }], error: null });
    makeBuilder({ data: [{ id: 'a', status: 'Ordered' }, { id: 'b', status: 'Paid' }, { id: 'c', status: 'Draft' }], error: null });
    const rows = await listProcurementsByProject('proj-1');
    expect(rpcSpy).toHaveBeenCalledWith('procurement_open_commitments', { p_ids: ['a', 'b', 'c'] });
    expect(rows.map((r) => r.open_commitment)).toEqual([400.5, null, undefined]);
    rpcSpy.mockReset().mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(listProcurementsByProject('proj-1')).rejects.toThrow('boom');
  });

  it('PERF-DASH-1: the lean list keeps the money/stage inputs but drops the SQL open commitment and the record-reference embeds', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements({ lean: true });
    const sel = mockSelect.mock.calls.at(-1)![0] as string;
    expect(sel).toContain('project:projects(name,short_name,code,project_manager_id)');
    expect(sel).toContain(`procurement_invoices(${BILL_MONEY},currency,invoice_date,created_at,erp_outstanding_amount,external_ref,voided_at,status)`);
    expect(sel).toContain(`payments(${PAYMENT_MONEY},currency,date,created_at,status)`);
    // No lean reader derives stage age or stage dates, so the stage-event and receipt embeds are not read.
    expect(sel).not.toContain('procurement_status_events');
    expect(sel).not.toContain('procurement_receipts');
    expect(sel).not.toContain('open_commitment');
    expect(sel).not.toMatch(/pr_refs|po_refs|vi_refs/);
  });

  it('the lean list reads approval routes for a Requested row', async () => {
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    makeBuilder({ data: [{ id: 'r1', status: 'Requested' }], error: null });
    await listProcurements({ lean: true });
    expect(rpcSpy).toHaveBeenCalledWith('get_procurement_approval_routes', { p_ids: ['r1'] });
  });

  it('narrow reads send only their columns and never read commitments or approval routes', async () => {
    for (const [narrow, cols] of [['search', 'id,title,code,pr_number'], ['link', 'id,title,status,currency,project_id,vendor:companies(name)']] as const) {
      rpcSpy.mockClear();
      makeBuilder({ data: [{ id: 'r1', status: 'Requested' }], error: null });
      await listProcurements({ narrow });
      expect(mockSelect.mock.calls.at(-1)![0]).toBe(cols);
      expect(rpcSpy).not.toHaveBeenCalled();
    }
  });

  it('sends no org_id (RLS scopes it) (FR-DAL-PROC-001)', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements();
    expect(JSON.stringify(mockSelect.mock.calls)).not.toContain('org_id');
  });

  it('throws on PostgREST error (AC-509)', async () => {
    makeBuilder({ data: null, error: { message: 'boom' } });
    await expect(listProcurements()).rejects.toThrow('boom');
  });

  it('T-11: loads the whole accessible list past the 1000-row cap, keyset-ordered by id', async () => {
    const mk = (n: number) => ({ id: String(n).padStart(6, '0') });
    const all = Array.from({ length: 1500 }, (_, i) => mk(i));
    const gtSpy = vi.fn();
    const orderSpy = vi.fn();
    let after: string | null = null;
    const builder: Record<string, unknown> = {
      select: mockSelect,
      order: (...a: unknown[]) => { orderSpy(...a); return builder; },
      gt: (_c: string, v: string) => { gtSpy(v); after = v; return builder; },
      limit: () => builder,
      then: (resolve: (v: unknown) => void) => {
        const rows = all.filter((r) => after === null || r.id > after).slice(0, 1000);
        after = null;
        return Promise.resolve({ data: rows, error: null }).then(resolve);
      },
    };
    mockSelect.mockReturnValue(builder);
    mockFrom.mockReturnValue(builder);
    const result = await listProcurements();
    expect(result).toHaveLength(1500);
    expect(orderSpy).toHaveBeenCalledWith('id', { ascending: true });
    expect(gtSpy).toHaveBeenCalledWith('000999');
  });

  it('PERF-1130: a list over one page reads one approval-route call for every Requested row and no open-commitment call', async () => {
    const ids = Array.from({ length: 1001 }, (_, i) => String(i).padStart(5, '0'));
    const rowsOf = (list: string[]) => list.map((id, i) => ({ id, status: i === 0 ? 'Requested' : 'Ordered' }));
    let after: string | null = null;
    const builder: Record<string, unknown> = {
      select: mockSelect, order: () => builder, limit: () => builder,
      gt: (_c: string, v: string) => { after = v; return builder; },
      then: (resolve: (v: unknown) => void) => {
        const second = after !== null;
        after = null;
        return Promise.resolve({ data: second ? rowsOf(ids.slice(1000)) : rowsOf(ids.slice(0, 1000)), error: null }).then(resolve);
      },
    };
    mockSelect.mockReturnValue(builder);
    mockFrom.mockReturnValue(builder);
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    const rows = await listProcurements({ withRefs: true, withSharedDetails: true });
    expect(rpcSpy.mock.calls.map(([fn]) => fn)).toEqual(['get_procurement_approval_routes']);
    expect(rpcSpy).toHaveBeenCalledWith('get_procurement_approval_routes', { p_ids: ['00000', '01000'] });
    expect(rows).toHaveLength(1001);
  });

  it('PERF-1129: a long list is read in ranges whose probes carry the same filters as the pages', async () => {
    const all = Array.from({ length: 2500 }, (_, i) => ({ id: String(i).padStart(6, '0'), status: 'Requested' }));
    const state = { eq: [] as string[][], range: [] as number[][], selects: [] as string[] };
    const make = (select: string) => {
      const q = { after: null as string | null, upTo: null as string | null, offset: null as number | null, status: null as string | null };
      const b: Record<string, unknown> = {
        eq: (c: string, v: string) => { state.eq.push([select, c, v]); q.status = v; return b; },
        or: () => b, order: () => b, limit: () => b,
        gt: (_c: string, v: string) => { q.after = v; return b; },
        lte: (_c: string, v: string) => { q.upTo = v; return b; },
        range: (from: number) => { state.range.push([from]); q.offset = from; return b; },
        then: (resolve: (v: unknown) => void) => {
          const rows = all.filter((r) => (q.after === null || r.id > q.after) && (q.upTo === null || r.id <= q.upTo));
          const data = q.offset !== null ? rows.slice(q.offset, q.offset + 1) : rows.slice(0, 1000);
          return Promise.resolve({ data, error: null, count: 2500 }).then(resolve);
        },
      };
      return b;
    };
    mockFrom.mockReturnValue({ select: (cols: string) => { state.selects.push(cols); return make(cols); } });
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    const rows = await listProcurements({ status: 'Requested' });
    expect(rows.map((r) => r.id)).toEqual(all.map((r) => r.id));
    expect(state.range).toEqual([[1999]]); // 2,500 rows: one probe, at the edge after page 2
    // every read that names rows — page 1, the probe, the ranges — carries the status filter
    expect(state.eq.every(([, c, v]) => c === 'status' && v === 'Requested')).toBe(true);
    expect(state.eq.length).toBe(state.selects.length);
  });

  it('data-layer perf hardening #4: does NOT range-bound the query when called with no params (opt-in pagination)', async () => {
    makeBuilder({ data: [], error: null });
    await listProcurements();
    expect(mockRange).not.toHaveBeenCalled();
  });

});

// ---------------------------------------------------------------------------
// AC-IXD-PROC-W5-2 — getProjectCommittedSpend (committed basis, OD-W5-4)
// ---------------------------------------------------------------------------
function makeChainedBuilder(resolved: { data: unknown; error: unknown }) {
  const mockEq = vi.fn();
  const mockIn = vi.fn();
  const builder = { select: mockSelect, eq: mockEq, in: mockIn };
  mockFrom.mockReturnValue(builder);
  mockSelect.mockReturnValue(builder);
  mockEq.mockReturnValue(builder);
  mockIn.mockResolvedValue(resolved);
  return { mockEq, mockIn };
}

// FR-PFE-037: the committed figure is SQL's `project_committed_spend` (one definition). The shipped tests here asserted the
// old `.from('procurements').in('status', …)` client sum, which is the duplicate logic this change removes.
describe('getProjectCommittedSpend', () => {
  beforeEach(() => rpcSpy.mockReset());

  it('FR-PFE-037: committed spend is the server open commitment, not a client sum', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [{ currency: 'IDR', amount: 400, is_project_currency: true }], error: null });
    await expect(getProjectCommittedSpend('p1')).resolves.toEqual({ amount: 400, otherCurrencies: [] });
    expect(rpcSpy).toHaveBeenCalledWith('project_committed_spend', { p_project_id: 'p1' });
    expect(mockFrom).not.toHaveBeenCalledWith('procurements');
  });

  it('keeps amounts in other currencies apart from the project-currency figure (never added together)', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [
      { currency: 'IDR', amount: 100, is_project_currency: true },
      { currency: 'USD', amount: '50.25', is_project_currency: false },
    ], error: null });
    await expect(getProjectCommittedSpend('p1')).resolves.toEqual({ amount: 100, otherCurrencies: [{ currency: 'USD', amount: 50.25 }] });
  });

  it('returns 0 and no other currencies when the server returns nothing', async () => {
    rpcSpy.mockResolvedValueOnce({ data: null, error: null });
    await expect(getProjectCommittedSpend('proj-1')).resolves.toEqual({ amount: 0, otherCurrencies: [] });
    rpcSpy.mockResolvedValueOnce({ data: [], error: null });
    await expect(getProjectCommittedSpend('proj-1')).resolves.toEqual({ amount: 0, otherCurrencies: [] });
  });

  it('sends no org_id (RLS scopes it)', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [], error: null });
    await getProjectCommittedSpend('proj-1');
    expect(JSON.stringify(rpcSpy.mock.calls)).not.toContain('org_id');
  });

  it('throws on PostgREST error', async () => {
    rpcSpy.mockResolvedValueOnce({ data: null, error: { message: 'kaboom' } });
    await expect(getProjectCommittedSpend('proj-1')).rejects.toThrow('kaboom');
  });
});

// ---------------------------------------------------------------------------
// AC-RB-001 — getProjectReservedSpend (reserved basis, ADR-0034)
// ---------------------------------------------------------------------------
describe('getProjectReservedSpend', () => {
  beforeEach(() => rpcSpy.mockReset());
  const emptyPosition = { project_currency: 'USD', budget_currency: 'USD', positions: [] };
  it('AC-RB-001: returns the project reserved position from the server', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [{ ...emptyPosition, positions: [{ currency: 'USD', amount: 150000 }] }], error: null });
    const result = await getProjectReservedSpend('proj-1');
    expect(rpcSpy).toHaveBeenCalledWith('project_reserved_position', { p_project_id: 'proj-1' });
    expect(result.amount).toBe(150000);
  });
  it('AC-RB-001: returns 0 when there are no reserved procurements', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [emptyPosition], error: null });
    expect((await getProjectReservedSpend('proj-1')).amount).toBe(0);
  });
  it('AC-RB-001: sends no org_id (RLS scopes it)', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [emptyPosition], error: null });
    await getProjectReservedSpend('proj-1');
    expect(JSON.stringify(rpcSpy.mock.calls)).not.toContain('org_id');
  });
  it('AC-RB-001: throws on PostgREST error', async () => {
    rpcSpy.mockResolvedValueOnce({ data: null, error: { message: 'kaboom' } });
    await expect(getProjectReservedSpend('proj-1')).rejects.toThrow('kaboom');
  });
  it('treats an inaccessible project or malformed position as unavailable', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [], error: null });
    await expect(getProjectReservedSpend('proj-1')).rejects.toThrow('unavailable');
    rpcSpy.mockResolvedValueOnce({ data: [{ ...emptyPosition, positions: [{ currency: 'USD', amount: 'invalid' }] }], error: null });
    await expect(getProjectReservedSpend('proj-1')).rejects.toThrow('unavailable');
    rpcSpy.mockResolvedValueOnce({ data: [{ ...emptyPosition, positions: [{ currency: 'USD', amount: '100000000000000' }] }], error: null });
    await expect(getProjectReservedSpend('proj-1')).rejects.toThrow('unavailable');
  });
  it('keeps an unknown currency separate', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [{ project_currency: null, budget_currency: null, positions: [{ currency: null, amount: '10.25' }] }], error: null });
    const result = await getProjectReservedSpend('proj-1');
    expect(result).toEqual({ amount: 0, projectCurrency: null, budgetCurrency: null, otherCurrencies: [{ currency: null, amount: 10.25 }] });
  });
});

// ---------------------------------------------------------------------------
// AC-RB-003 — Committed and Reserved status sets are disjoint (FR-RB-004)
// ---------------------------------------------------------------------------
describe('AC-RB-003: Committed and Reserved sets are disjoint', () => {
  it('AC-RB-003: shares no status between COMMITTED_STATUSES and RESERVED_STATUSES', () => {
    const overlap = COMMITTED_STATUSES.filter((s) => RESERVED_STATUSES.includes(s));
    expect(overlap).toEqual([]);
  });
  it('AC-RB-003: COMMITTED_STATUSES is exactly Ordered/Received/Vendor Invoiced/Paid (unchanged)', () => {
    expect(COMMITTED_STATUSES).toEqual(['Ordered', 'Received', 'Vendor Invoiced', 'Paid']);
  });
});

describe('#3635 E03-REQ-04..06: lists take the open commitment from the set read, not per row', () => {
  const recorded = [{ id: 'a', status: 'Ordered' }, { id: 'b', status: 'Requested' }, { id: 'c', status: 'Paid' }];
  // Values recorded from the per-row embed before the change; the set read returns the same figures.
  const commitments = [{ procurement_id: 'a', amount: '400.50' }, { procurement_id: 'b', amount: 1200 }, { procurement_id: 'c', amount: null }];
  const rpcByName = (name: string) => Promise.resolve(name === 'procurement_open_commitments' || name === 'procurement_open_commitments_masked'
    ? { data: commitments, error: null } : { data: [], error: null });
  afterEach(() => setHidePricesActive(false));

  it.each([
    ['the bare list', () => listProcurements()],
    ['the withRefs list', () => listProcurements({ withRefs: true })],
    ['the Requested queue', () => listProcurements({ status: 'Requested' })],
    ['the supplier history', () => listProcurementsByVendor('v1')],
  ])('%s embeds no per-row commitment and shows the recorded figure on every row', async (_name, read) => {
    makeBuilder({ data: recorded, error: null });
    rpcSpy.mockReset().mockImplementation(rpcByName);
    const rows = await read();
    for (const [selection] of mockSelect.mock.calls) expect(selection).not.toContain('procurement_open_commitment');
    expect(rpcSpy).toHaveBeenCalledWith('procurement_open_commitments', { p_ids: ['a', 'b', 'c'] });
    expect(rows.map((r) => [r.id, r.open_commitment])).toEqual([['a', 400.5], ['b', 1200], ['c', null]]);
  });

  it('the list reads with the supplied session for the commitments too', async () => {
    makeBuilder({ data: recorded, error: null });
    rpcSpy.mockReset();
    const scoped = { from: vi.fn(mockFrom), rpc: vi.fn().mockImplementation(rpcByName) };
    await listProcurements({ status: 'Requested' }, scoped as never);
    expect(scoped.rpc).toHaveBeenCalledWith('procurement_open_commitments', { p_ids: ['a', 'b', 'c'] });
    expect(rpcSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['the bare list', () => listProcurements()],
    ['the withRefs list', () => listProcurements({ withRefs: true })],
    ['the supplier history', () => listProcurementsByVendor('v1')],
  ])('with hidden prices %s calls the masked twin and a NULL figure stays NULL (no total value in its place)', async (_name, read) => {
    setHidePricesActive(true);
    makeBuilder({ data: recorded.map((r) => ({ ...r, total_value: 999 })), error: null });
    rpcSpy.mockReset().mockImplementation((name: string) => Promise.resolve(name === 'procurement_open_commitments_masked'
      ? { data: recorded.map((r) => ({ procurement_id: r.id, amount: null })), error: null } : { data: [], error: null }));
    const rows = await read();
    expect(rpcSpy).not.toHaveBeenCalledWith('procurement_open_commitments', expect.anything());
    expect(mockFrom).toHaveBeenCalledWith('procurements_masked');
    expect(rpcSpy).toHaveBeenCalledWith('procurement_open_commitments_masked', { p_ids: ['a', 'b', 'c'] });
    expect(rows.map((r) => r.open_commitment)).toEqual([null, null, null]);
  });

  it.each([
    ['the bare list', () => listProcurements()],
    ['the supplier history', () => listProcurementsByVendor('v1')],
  ])('a failed commitment read fails %s instead of showing a substitute figure', async (_name, read) => {
    makeBuilder({ data: recorded, error: null });
    rpcSpy.mockReset().mockImplementation((name: string) => Promise.resolve(name.startsWith('procurement_open_commitments')
      ? { data: null, error: { message: 'commitments failed' } } : { data: [], error: null }));
    await expect(read()).rejects.toThrow('commitments failed');
  });

  it('lists that never carried the figure still read no commitment', async () => {
    makeBuilder({ data: recorded, error: null });
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    await listProcurements({ lean: true });
    await listProcurements({ withRefs: true, withSharedDetails: true });
    expect(rpcSpy.mock.calls.filter(([name]) => String(name).startsWith('procurement_open_commitment'))).toEqual([]);
  });
});

describe('listProcurementsByProject complete reads', () => {
  it('returns every project purchase beyond the server cap and rejects a later page failure', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => ({ id: String(i).padStart(4, '0'), status: 'Ordered' }));
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    let fail = false;
    const builder = { select: () => builder, eq: () => builder, order: () => builder,
      gt: (_column: string, cursor: string) => { after = cursor; return builder; },
      limit: () => builder,
      then: (resolve: (value: unknown) => void) => resolve(fail && after ? { data: null, error: { message: 'page failed' } }
        : { data: rows.filter((row) => !after || row.id > after).slice(0, 1000), error: null }) };
    let after = '';
    mockFrom.mockImplementation(() => { after = ''; return builder; });
    const result = await listProcurementsByProject('proj-1');
    expect(result).toHaveLength(1001);
    expect(rpcSpy.mock.calls.map((c) => (c[1] as { p_ids: string[] }).p_ids.length)).toEqual([1000, 1]);
    fail = true;
    await expect(listProcurementsByProject('proj-1')).rejects.toThrow('page failed');
  });
});

describe('listProcurementsByProject', () => {
  it('AC-OVERFETCH-002 filters server-side with project_id and keeps the list row shape', async () => {
    const rows = [{ id: 'pr1', project_id: 'proj-1', status: 'Draft', title: 'T' }];
    rpcSpy.mockReset().mockResolvedValue({ data: [{ procurement_id: 'pr1', amount: 12 }], error: null });
    makeBuilder({ data: rows, error: null });
    const out = await listProcurementsByProject('proj-1');
    expect(mockFrom).toHaveBeenCalledWith('procurements');
    expect(mockSelect).toHaveBeenCalledWith(expect.stringContaining('project:projects(name,short_name,code,project_manager_id)'));
    expect(mockSelect).toHaveBeenCalledWith(expect.stringContaining('status_events:procurement_status_events(to_status,created_at)'));
    expect(mockEq).toHaveBeenCalledWith('project_id', 'proj-1');
    expect(out.map((r) => r.id)).toEqual(['pr1']);
    expect(out[0].open_commitment).toBe(12);
  });
});

describe('listProcurementsByProject without open commitments', () => {
  it('rows-first: the open commitments read is not made, the approval routes still are, and no figure is invented', async () => {
    makeBuilder({ data: [{ id: 'pr1', project_id: 'proj-1', status: 'Requested' }], error: null });
    rpcSpy.mockReset().mockResolvedValue({ data: [], error: null });
    const out = await listProcurementsByProject('proj-1', undefined, { openCommitments: false });
    expect(rpcSpy).not.toHaveBeenCalledWith('procurement_open_commitments', expect.anything());
    expect(rpcSpy).toHaveBeenCalledWith('get_procurement_approval_routes', { p_ids: ['pr1'] });
    expect(out.map((r) => r.id)).toEqual(['pr1']);
    expect(out[0]).not.toHaveProperty('open_commitment');
  });
});

describe('listProcurementsByProject rows-first approval routes', () => {
  const route = (id: string) => ({ procurement_id: id, route: 'flat', reason: 'over_budget', approvers: [], request_amount: 1, line_budget: null, line_used: null });
  /** The id read is the one that filters on status; the row read answers when `rows` settles. */
  const twoReads = (ids: { data: unknown; error: unknown }, rows: Promise<{ data: unknown; error: unknown }>) => mockFrom.mockImplementation(() => {
    let byStatus = false;
    const builder = { select: () => builder, order: () => builder, gt: () => builder, limit: () => builder,
      eq: (column: string) => { byStatus ||= column === 'status'; return builder; },
      then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => (byStatus ? Promise.resolve(ids) : rows).then(resolve, reject) };
    return builder;
  });
  const requested = [{ id: 'a', status: 'Requested' }, { id: 'b', status: 'Requested' }, { id: 'c', status: 'Ordered' }];

  it('reads the routes while the rows still download', async () => {
    let arrive!: (v: { data: unknown; error: unknown }) => void;
    twoReads({ data: [{ id: 'a' }, { id: 'b' }], error: null }, new Promise((done) => { arrive = done; }));
    rpcSpy.mockReset().mockImplementation((_fn: string, args: { p_ids: string[] }) => Promise.resolve({ data: args.p_ids.map(route), error: null }));
    const result = listProcurementsByProject('proj-1', undefined, { openCommitments: false });
    await vi.waitFor(() => expect(rpcSpy).toHaveBeenCalledWith('get_procurement_approval_routes', { p_ids: ['a', 'b'] }));
    arrive({ data: requested, error: null });
    expect((await result).map((r) => r.approvalRoute?.procurementId)).toEqual(['a', 'b', undefined]);
    expect(rpcSpy).toHaveBeenCalledTimes(1);
  });

  it('reads the route of a request submitted after the ids were read, and drops one that is no longer requested', async () => {
    twoReads({ data: [{ id: 'a' }, { id: 'c' }], error: null }, Promise.resolve({ data: requested, error: null }));
    rpcSpy.mockReset().mockImplementation((_fn: string, args: { p_ids: string[] }) => Promise.resolve({ data: args.p_ids.map(route), error: null }));
    const out = await listProcurementsByProject('proj-1', undefined, { openCommitments: false });
    expect(out.map((r) => r.approvalRoute?.procurementId)).toEqual(['a', 'b', undefined]);
    expect(rpcSpy).toHaveBeenLastCalledWith('get_procurement_approval_routes', { p_ids: ['b'] });
  });

  it('reads the routes from the rows when the id read fails', async () => {
    twoReads({ data: null, error: { message: 'boom' } }, Promise.resolve({ data: requested, error: null }));
    rpcSpy.mockReset().mockImplementation((_fn: string, args: { p_ids: string[] }) => Promise.resolve({ data: args.p_ids.map(route), error: null }));
    const out = await listProcurementsByProject('proj-1', undefined, { openCommitments: false });
    expect(out.map((r) => r.approvalRoute?.procurementId)).toEqual(['a', 'b', undefined]);
  });
});

describe('listProcurementsByProject starts its two follow-up reads together', () => {
  const requested = [{ id: 'pr1', project_id: 'proj-1', status: 'Requested' }, { id: 'pr2', project_id: 'proj-1', status: 'Ordered' }];
  const route = { procurement_id: 'pr1', route: 'amount', reason: 'x', approvers: [{ id: 'a1', full_name: 'A' }], request_amount: 5, line_budget: null, line_used: null };

  it('PERF-1129: open commitments and approval routes are both requested before either answers, and each row keeps both fields', async () => {
    makeBuilder({ data: requested, error: null });
    const pending: Record<string, (v: unknown) => void> = {};
    rpcSpy.mockReset().mockImplementation((name: string) => new Promise((resolve) => { pending[name] = resolve; }));
    const result = listProcurementsByProject('proj-1');
    await vi.waitFor(() => expect(Object.keys(pending).sort()).toEqual(['get_procurement_approval_routes', 'procurement_open_commitments']));
    pending.procurement_open_commitments({ data: [{ procurement_id: 'pr1', amount: 7 }, { procurement_id: 'pr2', amount: null }], error: null });
    pending.get_procurement_approval_routes({ data: [route], error: null });
    const out = await result;
    expect(out.map((r) => [r.id, r.open_commitment, r.approvalRoute?.route])).toEqual([['pr1', 7, 'amount'], ['pr2', null, undefined]]);
  });

  it('PERF-1129: a failed commitments read still fails the list; a failed routes read leaves rows unrouted', async () => {
    makeBuilder({ data: requested, error: null });
    rpcSpy.mockReset().mockImplementation((name: string) => Promise.resolve(name === 'procurement_open_commitments'
      ? { data: null, error: { message: 'commitments failed' } } : { data: [route], error: null }));
    await expect(listProcurementsByProject('proj-1')).rejects.toThrow('commitments failed');
    makeBuilder({ data: requested, error: null });
    rpcSpy.mockReset().mockImplementation((name: string) => Promise.resolve(name === 'procurement_open_commitments'
      ? { data: [{ procurement_id: 'pr1', amount: 7 }], error: null } : { data: null, error: { message: 'routes failed' } }));
    const out = await listProcurementsByProject('proj-1');
    expect(out.map((r) => [r.id, r.open_commitment, r.approvalRoute])).toEqual([['pr1', 7, undefined], ['pr2', undefined, undefined]]);
  });
});

describe('project reserved positions', () => {
  it('preserves currency positions and explicit budget and project currencies', async () => {
    makeChainedBuilder({ data: [{ total_value: 250.25 }, { total_value: 19.75 }], error: null });
    rpcSpy.mockResolvedValueOnce({ data: [
      { project_currency: 'USD', budget_currency: 'USD', positions: [
        { currency: 'USD', amount: 250.25 }, { currency: 'EUR', amount: 19.75 },
      ] },
    ], error: null });
    await expect(getProjectReservedSpend('proj-1')).resolves.toEqual({
      amount: 250.25, projectCurrency: 'USD', budgetCurrency: 'USD',
      otherCurrencies: [{ currency: 'EUR', amount: 19.75 }],
    });
  });
});
