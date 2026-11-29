// PERF-1130: the figures supabase/tests/2877_procurement_list_server.test.sql expects from the server are the browser
// formulas' own figures on the same rows. If a browser rule changes, this goes red and the pgTAP expectation (and the
// SQL in migration 2877) must change with it.
import { describe, expect, it } from 'vitest';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { browserProcurementList, type OracleViewer } from './serverListOracle';

const A = { admin: 'a1', exec: 'a2', fin: 'a3', pm: 'a4', procManager: 'a5', eng: 'a6', projAdmin: 'a7', req: 'a8' };
const plantOne = { name: 'Plant One', short_name: null, code: null, project_manager_id: A.pm };
const plantTwo = { name: 'Plant Two', short_name: null, code: null, project_manager_id: null };
const base = { code: null, pr_number: null, updated_at: '2026-11-20T08:00:00+00:00', status_events: [], purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [], payments: [], budget_category: null };

const rows = [
  { ...base, id: 'e1', title: 'X1 cement', status: 'Requested', currency: 'IDR', total_value: 100, created_at: '2026-11-20T08:00:00+00:00', requested_by_id: A.eng, requested_by: { full_name: 'Eng One' },
    project_id: 'd1', project: plantOne, vendor_id: null, vendor: null,
    purchase_requests: [{ amount: 100, date: '2026-11-01', created_at: '2026-11-20T08:00:00+00:00', external_ref: null }] },
  { ...base, id: 'e2', title: 'X2 steel', status: 'Vendor Invoiced', currency: 'IDR', total_value: 1000, created_at: '2026-11-19T08:00:00+00:00', requested_by_id: A.req, requested_by: { full_name: 'Req Two' },
    project_id: 'd2', project: plantTwo, vendor_id: 'c1', vendor: { name: 'Steel Co' },
    procurement_invoices: [
      { id: 'i1', currency: 'IDR', amount: 1000, invoice_date: '2026-10-01', created_at: '2026-11-19T08:00:00+00:00', erp_outstanding_amount: null, external_ref: 'INV-REF-77', voided_at: null },
      { id: 'i2', currency: 'IDR', amount: 999, invoice_date: '2026-01-01', created_at: '2026-11-19T08:00:00+00:00', erp_outstanding_amount: null, external_ref: null, voided_at: '2026-11-01T00:00:00+00:00' },
    ],
    payments: [{ invoice_id: 'i1', currency: 'IDR', amount: 300, date: '2026-10-20', created_at: '2026-11-19T08:00:00+00:00', status: 'Paid' }] },
  { ...base, id: 'e3', title: 'X3 rebar', status: 'Ordered', currency: 'IDR', total_value: 450, created_at: '2026-11-18T08:00:00+00:00', requested_by_id: A.eng, requested_by: { full_name: 'Eng One' },
    project_id: 'd1', project: plantOne, vendor_id: 'c1', vendor: { name: 'Steel Co' },
    purchase_orders: [{ amount: 500, date: '2026-10-15', created_at: '2026-11-18T08:00:00+00:00', external_ref: null }] },
  { ...base, id: 'e4', title: 'X4 pumps', status: 'Vendor Invoiced', currency: 'USD', total_value: 800, created_at: '2026-11-17T08:00:00+00:00', requested_by_id: A.req, requested_by: { full_name: 'Req Two' },
    project_id: 'd2', project: plantTwo, vendor_id: null, vendor: null },
  { ...base, id: 'e5', title: 'X5 bolts', status: 'Draft', currency: 'IDR', total_value: null, created_at: '2026-11-16T08:00:00+00:00', requested_by_id: A.req, requested_by: { full_name: 'Req Two' },
    project_id: null, project: null, vendor_id: null, vendor: null, budget_category: 'materials' },
  { ...base, id: 'e6', title: 'X6 paint', status: 'Received', currency: 'IDR', total_value: 200, created_at: '2026-11-15T08:00:00+00:00', requested_by_id: A.req, requested_by: { full_name: 'Req Two' },
    project_id: 'd1', project: plantOne, vendor_id: null, vendor: null,
    purchase_orders: [{ amount: 200, date: '2026-10-10', created_at: '2026-11-15T08:00:00+00:00', external_ref: null }] },
] as unknown as ProcurementWithRefs[];
const erp = [{ procurementId: 'e4', doctype: 'Purchase Invoice', grandTotal: 800, outstanding: 250, docDate: null }];
const viewer = (role: string, userId: string, mayReadAllCases = false): OracleViewer => ({ role, userId, mayOrder: false, mayReadAllCases, maySeePrices: true });
const total = (currency: string, amount: number) => ({ currency, amount, unknown: false, knownAmount: amount, unknownCount: 0 });

describe('2877 expectations are the browser formulas on the same rows', () => {
  it('Admin: counts, Needs-you money, tiles, options, stage band, filters, sort and window', () => {
    const admin = viewer('Admin', A.admin);
    const { figures } = browserProcurementList(rows, erp, admin);
    expect(figures.allCount).toBe(6);
    expect(figures.needsYouCount).toBe(3);
    expect(figures.needsYouMoney).toEqual([total('IDR', 1300)]);
    expect(figures.unpaid).toEqual({ count: 2, oldestInvoiceDate: '2026-10-01', totals: [total('IDR', 700), total('USD', 250)] });
    expect(figures.ordered).toEqual({ count: 2, totals: [total('IDR', 700)] });
    expect(figures.options.projects).toHaveLength(2);
    expect(figures.options.suppliers).toEqual([{ value: 'c1', label: 'Steel Co' }]);
    expect(figures.options.categories).toEqual(['materials']);
    expect(figures.options.hasUncategorized).toBe(true);
    expect(figures.table.stages.map(({ stage, count, totals }) => ({ stage, count, totals }))).toEqual([
      { stage: 'Request', count: 2, totals: [{ currency: 'IDR', value: 100 }] },
      { stage: 'Order', count: 1, totals: [{ currency: 'IDR', value: 500 }] },
      { stage: 'Receive', count: 1, totals: [{ currency: 'IDR', value: 200 }] },
      { stage: 'Pay', count: 2, totals: [{ currency: 'IDR', value: 300 }, { currency: 'USD', value: 800 }] },
    ]);
    expect(browserProcurementList(rows, erp, admin, { tab: 'needs-you' }).figures.shown).toBe(3);
    expect(browserProcurementList(rows, erp, admin, { status: 'Ordered' }).figures.shown).toBe(4);
    expect(browserProcurementList(rows, erp, admin, { q: 'inv-ref' }).figures.shown).toBe(1);
    expect(browserProcurementList(rows, erp, admin, { category: 'none' }).figures.shown).toBe(5);
    expect(browserProcurementList(rows, erp, admin, { stage: 'pay' }).figures.shown).toBe(2);
    expect(browserProcurementList(rows, erp, admin, { project: 'd1' }).figures.shown).toBe(3);
    const titles = (ids: string[]) => ids.map((id) => rows.find((row) => row.id === id)!.title);
    expect(titles(browserProcurementList(rows, erp, admin, {}, { key: 'value', dir: 'desc' }).tableIds))
      .toEqual(['X4 pumps', 'X3 rebar', 'X2 steel', 'X6 paint', 'X1 cement', 'X5 bolts']);
    expect(titles(browserProcurementList(rows, erp, admin).tableIds).slice(2, 4)).toEqual(['X3 rebar', 'X4 pumps']);
  });

  it('Executive approves only; Finance approves and pays; a PM sees own plus managed', () => {
    expect(browserProcurementList(rows, erp, viewer('Executive', A.exec)).figures.needsYouCount).toBe(1);
    expect(browserProcurementList(rows, erp, viewer('Finance', A.fin)).figures.needsYouMoney).toEqual([total('IDR', 800)]);
    const pm = browserProcurementList(rows, erp, viewer('Project Manager', A.pm)).figures;
    expect([pm.allCount, pm.needsYouCount, pm.options.projects.length]).toEqual([3, 2, 1]);
    const manager = browserProcurementList(rows, erp, viewer('Project Manager', A.procManager, true)).figures;
    expect([manager.allCount, manager.needsYouCount]).toEqual([6, 0]);
  });

  it('an Engineer reads own rows and request amounts only (their bills are not readable)', () => {
    // RLS gives an Engineer their own requests; the list read returns no supplier bills for them.
    const own = rows.filter((row) => row.requested_by_id === A.eng);
    const { figures } = browserProcurementList(own, [], viewer('Engineer', A.eng));
    expect([figures.allCount, figures.needsYouCount, figures.needsYouMoney?.[0]?.amount]).toEqual([2, 1, 450]);
    expect(figures.ordered).toEqual({ count: 1, totals: [total('IDR', 450)] });
    expect(browserProcurementList([], [], viewer('Engineer', A.projAdmin)).figures.allCount).toBe(0);
  });

  it('a viewer who may not see prices gets no money', () => {
    const own = rows.filter((row) => row.requested_by_id === A.eng).map((row) => ({ ...row, total_value: null })) as unknown as ProcurementWithRefs[];
    const { figures } = browserProcurementList(own, [], { ...viewer('Engineer', A.eng), maySeePrices: false });
    expect([figures.needsYouMoney, figures.unpaid.totals, figures.ordered.totals, figures.table.stages[1].totals]).toEqual([null, null, null, []]);
  });
});
