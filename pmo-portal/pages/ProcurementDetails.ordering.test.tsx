/**
 * Read-budget round (1 Dec): what a purchase's record page asks the data client for on open, counted at the request layer
 * (the layer the read-budget sweep counts). The real hooks, repositories and client run; only the network answer is faked.
 * Every assertion names a read that must NOT start because nothing on screen uses it yet, or one that must start because
 * something does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import type { Role } from '@/src/auth/AuthContext';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads, type ReadCall } from '@/test/readCalls';
import ProcurementDetails from './ProcurementDetails';
vi.unmock('@/src/hooks/usePurchaseOrderSettings');
vi.mock('./procurement/AttachedJournalLines', () => ({ AttachedJournalLines: () => <div data-testid="attached-journal-section" /> }));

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
  cleanup();
  const calls = recordReads((c) => (c.name === 'rest/procurements' && c.single ? procurement(over) : extra?.(c)));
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

describe('purchase print settings ordering', () => {
  it('loads the document ledger before the lower journal section', async () => {
    recordReads((c) => c.name === 'rest/procurements' && c.single ? procurement() : undefined);
    const page = (ready: boolean) => <ReadsHarness role="Admin" path="/procurement/proc-001/files" route="/procurement/:procurementId/:tab?">
      <AfterFirstDataContext.Provider value={ready}><ProcurementDetails /></AfterFirstDataContext.Provider>
    </ReadsHarness>;
    const view = render(page(false));
    expect(await screen.findByRole('heading', { name: 'Pipes' })).toBeInTheDocument();
    expect(screen.queryByTestId('attached-journal-section')).not.toBeInTheDocument();
    view.rerender(page(true));
    expect(await screen.findByTestId('attached-journal-section')).toBeInTheDocument();
  });
  it('reads purchase order print settings only where purchase order printing is shown', async () => {
    expect(has(await open('Admin', 'timeline'), 'purchase_order_settings')).toBe(true);
    expect(has(await open('Admin', 'files'), 'purchase_order_settings')).toBe(true);
    for (const tab of ['items', 'quotes', 'details']) {
      expect(has(await open('Admin', tab), 'purchase_order_settings'), tab).toBe(false);
    }
  }, 120_000);
});
