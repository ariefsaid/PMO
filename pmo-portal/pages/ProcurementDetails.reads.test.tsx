/**
 * Read-budget round (1 Dec): what a purchase's record page asks the data client for on open, counted at the request layer
 * (the layer the read-budget sweep counts). The real hooks, repositories and client run; only the network answer is faked.
 * Every assertion names a read that must NOT start because nothing on screen uses it yet, or one that must start because
 * something does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import type { Role } from '@/src/auth/AuthContext';
import { queryClient } from '@/src/lib/queryClient';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads, type ReadCall } from '@/test/readCalls';
import ProcurementDetails from './ProcurementDetails';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const rec = (id: string, extra: Record<string, unknown> = {}) => ({ id, procurement_id: 'proc-001', org_id: 'org-1', created_at: '2026-01-10T00:00:00Z', files: [], ...extra });
const procurement = (over: Record<string, unknown> = {}) => ({
  id: 'proc-001', code: 'PROC-1', title: 'Pipes', status: 'Ordered', total_value: 50000, currency: 'USD',
  pr_number: 'PR-1', po_number: 'PO-1', vq_number: null, approval_notes: null, rejection_notes: null,
  requested_by_id: 'u-other', approved_by_id: 'u-2', vendor_id: 'v-1', project_id: 'proj-1', org_id: 'org-1',
  created_at: '2026-06-04T00:00:00Z', updated_at: '2026-06-04T00:00:00Z',
  project: { name: 'HQ', short_name: null, code: 'PRJ', pmo_project_number: null, project_manager_id: 'u-1', status: 'Active' },
  vendor: { name: 'Apex', supply_risk_status: 'active' }, requested_by: { full_name: 'A' }, approved_by: { full_name: 'B' },
  items: [{ id: 'it-1', procurement_id: 'proc-001', name: 'Pipe', description: null, quantity: 2, rate: 100, org_id: 'org-1', unit: 'pcs', stock_item_id: null }],
  quotations: [rec('q-1', { vendor_id: 'v-1', total_amount: 48000, currency: 'USD', is_selected: true, vq_number: 'VQ-1', received_date: '2026-01-10' })],
  receipts: [rec('r-1', { gr_number: 'GR-1', status: 'Partial', receipt_date: '2026-01-15' })],
  invoices: [rec('i-1', { vi_number: 'VI-1', status: 'Pending', invoice_date: '2026-01-20', amount: 100, currency: 'USD' })],
  purchase_requests: [rec('pr-1', { pr_number: 'PR-1', status: 'Submitted', date: '2026-01-05', amount: 50000, currency: 'USD' })],
  rfqs: [], payments: [],
  purchase_orders: [rec('po-1', { po_number: 'PO-1', status: 'Issued', date: '2026-01-10', amount: 48000, currency: 'USD' })],
  statusEvents: [],
  ...over,
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Opens the record at a tab as a role and returns every read that started once the page went quiet. */
async function open(role: Role, tab: string, over: Record<string, unknown> = {}, extra?: (call: ReadCall) => unknown): Promise<string[]> {
  const calls = recordReads((c) => (c.name === 'rest/procurements' && c.single ? procurement(over) : extra?.(c)));
  // The menu around every page has read this switch before the record opens, and the record reuses that answer.
  queryClient.setQueryData(orgSwitchKey('org-1', 'paymentRequests'), true);
  render(
    <ReadsHarness role={role} path={`/procurement/proc-001${tab === 'timeline' ? '' : `/${tab}`}`} route="/procurement/:procurementId/:tab?">
      <ProcurementDetails />
    </ReadsHarness>,
  );
  await waitFor(() => expect(calls.some((c) => c.name === 'rest/procurements')).toBe(true));
  let last = -1; let stable = 0;
  for (let i = 0; i < 200 && stable < 30; i++) { await new Promise((r) => setTimeout(r, 50)); stable = calls.length === last ? stable + 1 : 0; last = calls.length; }
  return calls.map((c) => `${c.method} ${c.name}${c.search.startsWith('?select=id,name,short_name,type') ? ' (supplier options)' : ''}`);
}
const has = (reads: string[], part: string) => reads.some((r) => r.includes(part));

describe('a purchase record opened on its Timeline', () => {
  it.each([['Admin', 13], ['Finance', 14]] as [Role, number][])('%s: starts no file, SharePoint, supplier-list, stock, binding or journal read before something needs it (at most %i reads)', async (role, ceiling) => {
    const reads = await open(role, 'timeline');
    expect(reads.filter((r) => /_files$|files\b/.test(r))).toEqual([]);
    for (const absent of ['m365-token-custody', 'org_m365_document_settings', '(supplier options)', 'rest/stock_items', 'rest/external_org_bindings', 'project_erp_journal_lines', 'rest/cost_disciplines', 'get_procurement_gates']) {
      expect(has(reads, absent), absent).toBe(false);
    }
    expect(reads.length).toBeLessThanOrEqual(ceiling);
  }, 60_000);

  it('reads the supplier warning from the purchase itself, not a second read of the company', async () => {
    const reads = await open('Admin', 'timeline');
    expect(reads.filter((r) => r === 'GET rest/companies')).toEqual([]);
  }, 60_000);

  it('still reads the company when the purchase carries no supplier status', async () => {
    const reads = await open('Admin', 'timeline', { vendor: { name: 'Apex' } });
    expect(reads.filter((r) => r === 'GET rest/companies')).toHaveLength(1);
  }, 60_000);

  it('asks who a receipt waits for only of a viewer who cannot record it', async () => {
    expect(has(await open('Admin', 'timeline'), 'get_operational_waiting_route')).toBe(false);
    expect(has(await open('Finance', 'timeline'), 'get_operational_waiting_route')).toBe(true);
  }, 60_000);

  it('starts saved rental checks before the purchase reveals whether it has a supplier invoice', async () => {
    expect(has(await open('Admin', 'timeline', { invoices: [] }), 'get_hourly_rental_checks')).toBe(true);
    expect(has(await open('Admin', 'timeline'), 'get_hourly_rental_checks')).toBe(true);
  }, 60_000);
});

describe('the work order number on a purchase record', () => {
  it('reads only id, number and title of the project\'s work orders, never the whole rows', async () => {
    const purchaseOrders = [rec('po-1', { po_number: 'PO-1', status: 'Issued', date: '2026-01-10', amount: 48000, currency: 'USD', work_order_id: 'wo-1' })];
    const calls = recordReads((c) => c.name === 'rest/procurements' && c.single ? procurement({ purchase_orders: purchaseOrders }) : undefined);
    render(<ReadsHarness role="Admin" path="/procurement/proc-001" route="/procurement/:procurementId/:tab?"><ProcurementDetails /></ReadsHarness>);
    await waitFor(() => expect(calls.some((c) => c.name === 'rest/work_orders')).toBe(true));
    const reads = calls.filter((c) => c.name === 'rest/work_orders');
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) expect(read.search).toMatch(/select=id,wo_number,title(&|$)/);
  }, 60_000);
});

describe('the other record tabs', () => {
  it('waits for first content before reading the purchase rules and budget signal', async () => {
    const calls = recordReads((c) => c.name === 'rest/procurements' && c.single ? procurement() : undefined);
    const page = (ready: boolean) => <ReadsHarness role="Admin" path="/procurement/proc-001/files" route="/procurement/:procurementId/:tab?">
      <AfterFirstDataContext.Provider value={ready}><ProcurementDetails /></AfterFirstDataContext.Provider>
    </ReadsHarness>;
    const view = render(page(false));
    await waitFor(() => expect(calls.some((c) => c.name === 'rest/procurements')).toBe(true));
    await waitFor(() => expect(view.queryByTestId('procurement-tabpanel-files')).toBeInTheDocument());
    expect(calls.some((c) => c.name.includes('get_procurement_gates'))).toBe(false);
    expect(calls.some((c) => c.name.includes('project_budget_positions'))).toBe(false);
    view.rerender(page(true));
    await waitFor(() => expect(calls.some((c) => c.name.includes('get_procurement_gates'))).toBe(true));
    await waitFor(() => expect(calls.some((c) => c.name.includes('project_budget_positions'))).toBe(true));
  }, 60_000);
  it('Items reads the stock list only when a line can be edited or names a stock item; every other tab never reads it', async () => {
    for (const tab of ['quotes', 'files', 'details']) expect(has(await open('Admin', tab), 'rest/stock_items'), tab).toBe(false);
    expect(has(await open('Executive', 'items'), 'rest/stock_items')).toBe(false);
    const named = await open('Executive', 'items', { items: [{ id: 'it-1', procurement_id: 'proc-001', name: 'Pipe', description: null, quantity: 2, rate: 100, org_id: 'org-1', unit: 'pcs', stock_item_id: 'si-1' }] });
    expect(has(named, 'rest/stock_items')).toBe(true);
  }, 120_000);

  it('the supplier list is read on the Quotes tab and nowhere else', async () => {
    expect(has(await open('Admin', 'quotes'), '(supplier options)')).toBe(true);
    for (const tab of ['items', 'files', 'details']) expect(has(await open('Admin', tab), '(supplier options)'), tab).toBe(false);
  }, 120_000);

  it('the organisation binding read starts only on the Documents tab, for a viewer who can void a bill', async () => {
    expect(has(await open('Admin', 'files'), 'rest/external_org_bindings')).toBe(true);
    for (const tab of ['timeline', 'items', 'quotes', 'details']) expect(has(await open('Admin', tab), 'rest/external_org_bindings'), tab).toBe(false);
  }, 150_000);

  it('the purchase rules are read on the Documents tab only', async () => {
    expect(has(await open('Admin', 'files'), 'get_procurement_gates')).toBe(true);
    for (const tab of ['items', 'quotes', 'details']) expect(has(await open('Admin', tab), 'get_procurement_gates'), tab).toBe(false);
  }, 120_000);

  it('journal lines are read only for an organisation that reads its ledger from the ERP', async () => {
    expect(has(await open('Admin', 'files'), 'project_erp_journal_lines')).toBe(false);
    const erp = await open('Admin', 'files', {}, (c) => (c.name === 'rest/rpc/org_reads_erp_ledger' ? true : undefined));
    expect(has(erp, 'project_erp_journal_lines')).toBe(true);
  }, 120_000);
});
