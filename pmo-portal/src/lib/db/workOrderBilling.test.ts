import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  // `rows` answers every table not named in `tables` (the original single-read tests); `tables` answers by table name.
  const state = {
    rows: { data: null as unknown, error: null as unknown },
    tables: {} as Record<string, { data: unknown; error: unknown }>,
    rpc: { data: null as unknown, error: null as unknown },
    // when set, work_order_billing answers by .range() window over this full list
    paged: null as null | unknown[],
  };
  const calls = {
    from: [] as string[], select: [] as string[], eq: [] as unknown[][], in: [] as unknown[][], is: [] as unknown[][],
    limit: [] as number[], rpc: [] as unknown[][], range: [] as number[][],
  };
  const from = vi.fn((t: string) => {
    calls.from.push(t);
    const builder: Record<string, unknown> = {};
    builder.select = (c: string) => { calls.select.push(c); return builder; };
    builder.eq = (...a: unknown[]) => { calls.eq.push(a); return builder; };
    builder.in = (...a: unknown[]) => { calls.in.push([t, ...a]); return builder; };
    builder.is = (...a: unknown[]) => { calls.is.push([t, ...a]); return builder; };
    builder.limit = (n: number) => { calls.limit.push(n); return builder; };
    // #1774: the billing-lines diagnostic read pages (order by record_id, then a range window).
    builder.order = () => builder;
    let win: [number, number] | null = null;
    builder.range = (a: number, b: number) => { calls.range.push([a, b]); win = [a, b]; return builder; };
    builder.then = (resolve: (v: unknown) => unknown) => resolve(
      t === 'work_order_billing' && state.paged && win ? { data: state.paged.slice(win[0], win[1] + 1), error: null } : (state.tables[t] ?? state.rows));
    return builder;
  });
  const rpc = vi.fn((n: string, a: unknown) => { calls.rpc.push([n, a]); return Promise.resolve(state.rpc); });
  return { state, calls, from, rpc };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import { getUnbilledWorkOrders, listWorkOrderAcceptanceAge, getWorkOrderBilledMonths, listWorkOrderBilling, parseUnbilledWorkOrders } from './workOrderBilling';

const ROW = {
  work_order_id: 'wo-1', project_id: 'p1', status: 'Issued', currency: 'USD', order_net: 500000, invoiced: '330000.00',
  pending: 90000, paid: 100000, remaining: 80000, figures_complete: true, line_count: 6, unpaid_count: 3,
};

beforeEach(() => {
  h.state.rows = { data: null, error: null };
  h.state.tables = {};
  h.state.rpc = { data: null, error: null };
  h.state.paged = null;
  for (const k of Object.keys(h.calls) as Array<keyof typeof h.calls>) h.calls[k].length = 0;
});

describe('work-order billing DAL (OD-BILL-1)', () => {
  it("AC-BWO-004 reads the project's rows from the view, numbers normalised", async () => {
    h.state.rows = { data: [ROW], error: null };
    expect(await listWorkOrderBilling('p1')).toEqual([{
      workOrderId: 'wo-1', projectId: 'p1', status: 'Issued', currency: 'USD', orderNet: 500000, invoiced: 330000,
      pending: 90000, paid: 100000, remaining: 80000, figuresComplete: true, lineCount: 6, unpaidCount: 3,
    }]);
    expect(h.calls.from).toEqual(['work_order_billing']);
    expect(h.calls.eq).toEqual([['project_id', 'p1']]);
    expect(h.calls.range).toEqual([[0, 999]]);
  });
  it('W5 one work order reads only its own billing row', async () => {
    h.state.rows = { data: [ROW], error: null };
    expect(await listWorkOrderBilling('p1', 'wo-1')).toHaveLength(1);
    expect(h.calls.eq).toEqual([['project_id', 'p1'], ['work_order_id', 'wo-1']]);
  });
  it('NFR-BWO-005 a missing figure is an error, never a zero', async () => {
    h.state.rows = { data: [{ ...ROW, remaining: null }], error: null };
    await expect(listWorkOrderBilling('p1')).rejects.toMatchObject({ code: 'malformed-billing' });
  });
  it('NFR-BWO-003 a project with more than 1,000 work orders is read page by page, never cut and never refused', async () => {
    h.state.paged = Array.from({ length: 1001 }, (_, i) => ({ ...ROW, work_order_id: `wo-${i}` }));
    await expect(listWorkOrderBilling('p1')).resolves.toHaveLength(1001);
    expect(h.calls.range).toEqual([[0, 999], [1000, 1999]]);
  });
  it('a read error keeps its code', async () => {
    h.state.rows = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(listWorkOrderBilling('p1')).rejects.toMatchObject({ code: '42501' });
  });
  it('AC-UNB-005 parses the dashboard document', async () => {
    h.state.rpc = { data: {
      totals: [{ currency: 'USD', remaining: 1300, count: 2 }], incomplete_count: 1,
      rows: [{ work_order_id: 'wo-2', wo_number: null, title: 'Fit-out', project_id: 'p2', project_name: 'Annex', status: 'Closed', currency: 'USD', remaining: 300, days_since_closed: 3 }],
    }, error: null };
    expect(await getUnbilledWorkOrders(8)).toEqual({
      totals: [{ currency: 'USD', remaining: 1300, count: 2 }], incompleteCount: 1,
      rows: [{ workOrderId: 'wo-2', woNumber: null, title: 'Fit-out', projectId: 'p2', projectName: 'Annex', status: 'Closed', currency: 'USD', remaining: 300, daysSinceClosed: 3, daysSinceAcceptance: null, clientPoNumber: null }],
      incomplete: [],
    });
    expect(h.calls.rpc).toEqual([['get_unbilled_work_orders', { p_limit: 8 }]]);
  });
  it('AC-UNB-005 a malformed dashboard document is an error', async () => {
    h.state.rpc = { data: { totals: 'x', incomplete_count: 0, rows: [] }, error: null };
    await expect(getUnbilledWorkOrders(8)).rejects.toMatchObject({ code: 'malformed-billing' });
  });

  it("AC-BWO-004 a work order that can't be totalled names each invoice that stops it, and why", async () => {
    h.state.tables = {
      work_order_billing: { data: [{ ...ROW, figures_complete: false }, { ...ROW, work_order_id: 'wo-2' }], error: null },
      work_order_billing_lines: { data: [
        { record_id: 'si-9', work_order_id: 'wo-1', billed: null, currency: 'USD' },
        { record_id: 'si-7', work_order_id: 'wo-1', billed: 1000, currency: 'EUR' },
        { record_id: 'si-1', work_order_id: 'wo-1', billed: 1000, currency: 'USD' },
        { record_id: 'pc-1', work_order_id: 'wo-1', billed: null, currency: 'USD' },
      ], error: null },
      sales_invoices: { data: [{ id: 'si-9', si_number: 'ACC-SINV-9' }, { id: 'si-7', si_number: 'ACC-SINV-7' }], error: null },
    };
    const [broken, fine] = await listWorkOrderBilling('p1');
    expect(broken.problems).toEqual([
      { recordId: 'si-9', number: 'ACC-SINV-9', cause: 'no-amount', currency: 'USD' },
      { recordId: 'si-7', number: 'ACC-SINV-7', cause: 'other-currency', currency: 'EUR' },
      { recordId: 'pc-1', number: null, cause: 'no-amount', currency: 'USD' },
    ]);
    expect(fine.problems).toBeUndefined();
    // Only the work orders that cannot be totalled are looked into.
    expect(h.calls.in).toContainEqual(['work_order_billing_lines', 'work_order_id', ['wo-1']]);
  });
  it('AC-BWO-004 when the causes cannot be read, the row still says it cannot be totalled — the billing read does not fail', async () => {
    h.state.tables = {
      work_order_billing: { data: [{ ...ROW, figures_complete: false }], error: null },
      work_order_billing_lines: { data: null, error: { message: 'denied', code: '42501' } },
    };
    const [row] = await listWorkOrderBilling('p1');
    expect(row.figuresComplete).toBe(false);
    expect(row.problems).toBeUndefined();
  });
  it('a project whose work orders all total reads nothing more', async () => {
    h.state.rows = { data: [ROW], error: null };
    await listWorkOrderBilling('p1');
    expect(h.calls.from).toEqual(['work_order_billing']);
  });
  it("AC-UNB-005 the dashboard lists the work orders it could not total, on live projects, and each row's client PO", async () => {
    h.state.rpc = { data: {
      totals: [{ currency: 'USD', remaining: 300, count: 1 }], incomplete_count: 2,
      rows: [{ work_order_id: 'wo-2', wo_number: 'WO-2', title: 'Fit-out', project_id: 'p2', project_name: 'Annex', status: 'Closed', currency: 'USD', remaining: 300, days_since_closed: 3 }],
    }, error: null };
    h.state.tables = {
      work_order_billing: { data: [
        { work_order_id: 'wo-8', wo_number: 'WO-8', title: 'Cabling', project_id: 'p2' },
        { work_order_id: 'wo-9', wo_number: 'WO-9', title: 'Old job', project_id: 'p-archived' },
      ], error: null },
      projects: { data: [{ id: 'p2', name: 'Annex' }], error: null },
      work_orders: { data: [{ id: 'wo-2', client_po_number: 'PO-123' }], error: null },
    };
    const doc = await getUnbilledWorkOrders(8);
    expect(doc.incomplete).toEqual([{ workOrderId: 'wo-8', woNumber: 'WO-8', title: 'Cabling', projectId: 'p2', projectName: 'Annex' }]);
    expect(doc.rows[0].clientPoNumber).toBe('PO-123');
    expect(h.calls.eq).toContainEqual(['figures_complete', false]);
    expect(h.calls.is).toContainEqual(['projects', 'archived_at', null]);
  });
  it('DAL03-004 archived-project rows ahead of the cap do not hide live incomplete work orders', async () => {
    h.state.rpc = { data: { totals: [], incomplete_count: 3, rows: [] }, error: null };
    // 120 archived-project rows sort first; the 2 live ones come after the first page.
    h.state.paged = [
      ...Array.from({ length: 120 }, (_, i) => ({ work_order_id: `old-${i}`, wo_number: null, title: 'Old', project_id: 'p-archived' })),
      { work_order_id: 'wo-a', wo_number: 'WO-A', title: 'A', project_id: 'p2' },
      { work_order_id: 'wo-b', wo_number: 'WO-B', title: 'B', project_id: 'p2' },
    ];
    h.state.tables = {
      projects: { data: [{ id: 'p2', name: 'Annex' }], error: null },
      work_orders: { data: [], error: null },
    };
    const doc = await getUnbilledWorkOrders(2);
    expect(doc.incomplete.map((r) => r.workOrderId)).toEqual(['wo-a', 'wo-b']);
  });
  it('#3786 the scan goes on past 2,000 archived rows until it finds the live ones', async () => {
    h.state.rpc = { data: { totals: [], incomplete_count: 2101, rows: [] }, error: null };
    h.state.paged = [
      ...Array.from({ length: 2100 }, (_, i) => ({ work_order_id: `old-${i}`, wo_number: null, title: 'Old', project_id: 'p-archived' })),
      { work_order_id: 'wo-a', wo_number: 'WO-A', title: 'A', project_id: 'p2' },
    ];
    h.state.tables = { projects: { data: [{ id: 'p2', name: 'Annex' }], error: null }, work_orders: { data: [], error: null } };
    expect((await getUnbilledWorkOrders(8)).incomplete.map((r) => r.workOrderId)).toEqual(['wo-a']);
  });
  it('AC-UNB-005 with everything totalled the dashboard asks for no list', async () => {
    h.state.rpc = { data: { totals: [], incomplete_count: 0, rows: [] }, error: null };
    const doc = await getUnbilledWorkOrders(8);
    expect(doc.incomplete).toEqual([]);
    expect(h.calls.from).toEqual([]);
  });
});

describe('work-order acceptance age DAL (#1640)', () => {
  it('AC-WOMS-011 listWorkOrderAcceptanceAge reads the view for one project, figures validated', async () => {
    h.state.rows = { data: [{ work_order_id: 'wo-1', anchor_date: '2026-10-22', days: 10 }], error: null };
    expect(await listWorkOrderAcceptanceAge('p1')).toEqual([{ workOrderId: 'wo-1', anchorDate: '2026-10-22', days: 10 }]);
    expect(h.calls.from).toEqual(['work_order_uninvoiced_acceptance']);
    expect(h.calls.eq).toEqual([['project_id', 'p1']]);
    expect(h.calls.range).toEqual([[0, 999]]);
  });
  it('AC-WOMS-011 a missing day count is an error, never a plausible 0', async () => {
    h.state.rows = { data: [{ work_order_id: 'wo-1', anchor_date: '2026-10-22', days: null }], error: null };
    await expect(listWorkOrderAcceptanceAge('p1')).rejects.toMatchObject({ code: 'malformed-billing' });
  });
  it('AC-WOMS-009 parseUnbilledWorkOrders carries days since acceptance, null when absent', () => {
    const doc = parseUnbilledWorkOrders({ totals: [], incomplete_count: 0, rows: [
      { work_order_id: 'wo-1', wo_number: 'WO-1', title: 'A', project_id: 'p1', project_name: 'P', status: 'Issued', currency: 'USD', remaining: 5, days_since_closed: null, days_since_acceptance: 12 },
      { work_order_id: 'wo-2', wo_number: 'WO-2', title: 'B', project_id: 'p1', project_name: 'P', status: 'Closed', currency: 'USD', remaining: 5, days_since_closed: 3 },
    ] });
    expect(doc.rows.map((r) => r.daysSinceAcceptance)).toEqual([12, null]);
  });
});

describe('billed months for one work order (billed per month)', () => {
  const doc = (extra: Record<string, unknown> = {}) => ({ as_of: '2026-12-05', timezone: 'Asia/Jakarta', currency: 'IDR', incomplete: false,
    months: [{ month: '2026-11-01', billed: '0.00', to_date: false }, { month: '2026-12-01', billed: '40000.10', to_date: true }], ...extra });
  it('AC-BPM-004 asks the database for the one work order and reads the months as numbers, total in cents', async () => {
    h.state.rpc = { data: doc({ months: [{ month: '2026-10-01', billed: '0.10', to_date: false }, { month: '2026-11-01', billed: '0.20', to_date: true }] }), error: null };
    const r = await getWorkOrderBilledMonths('wo-1');
    expect(h.calls.rpc).toEqual([['get_work_order_billed_months', { p_work_order: 'wo-1' }]]);
    expect(r.months).toEqual([{ month: '2026-10-01', billed: 0.1, toDate: false }, { month: '2026-11-01', billed: 0.2, toDate: true }]);
    expect(r.total).toBe(0.3);
    expect(r).toMatchObject({ currency: 'IDR', asOf: '2026-12-05', incomplete: false });
  });
  it('an incomplete work order carries no months', async () => {
    h.state.rpc = { data: doc({ incomplete: true, months: [] }), error: null };
    expect(await getWorkOrderBilledMonths('wo-1')).toMatchObject({ incomplete: true, months: [], total: 0 });
  });
  it('a malformed month or amount is an error, never a figure', async () => {
    h.state.rpc = { data: doc({ months: [{ month: '2026-11-01', billed: 'x', to_date: false }] }), error: null };
    await expect(getWorkOrderBilledMonths('wo-1')).rejects.toMatchObject({ code: 'malformed-billing' });
    h.state.rpc = { data: doc({ months: [{ month: 'soon', billed: '1', to_date: false }] }), error: null };
    await expect(getWorkOrderBilledMonths('wo-1')).rejects.toMatchObject({ code: 'malformed-billing' });
    h.state.rpc = { data: null, error: null };
    await expect(getWorkOrderBilledMonths('wo-1')).rejects.toMatchObject({ code: 'malformed-billing' });
  });
  it('a refusal is an error', async () => {
    h.state.rpc = { data: null, error: { message: 'not authorized', code: '42501' } };
    await expect(getWorkOrderBilledMonths('wo-1')).rejects.toMatchObject({ code: '42501' });
  });
});
