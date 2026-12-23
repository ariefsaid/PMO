/**
 * Read-budget round (1 Dec): what the procurement list asks the data client for on open, counted at the request layer.
 * Only the reads that must not start (or must start) are named; the list itself and its linked documents are not asserted here.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Role } from '@/src/auth/AuthContext';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads } from '@/test/readCalls';
import ProcurementPage from './Procurement';

// test/setup.ts stubs both job-role hooks (answer: no); the real reads are what this file counts.
vi.unmock('@/src/hooks/useOrderJobRoles');
vi.unmock('@/src/hooks/usePurchaseCaseRead');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function open(role: Role) {
  const calls = recordReads((call) => call.name === 'rest/rpc/purchase_list_page'
    ? { rows: [], total: 0, filtered_total: 0, set_revision: 'original', needs_you_total: 0, may_order: false, may_read_all_cases: false,
      totals: [], filtered_totals: [], needs_you_totals: [], approval_routes: [] }
    : undefined);
  render(<ReadsHarness role={role} path="/procurement" route="/procurement"><ProcurementPage /></ReadsHarness>);
  await waitFor(() => expect(calls.some((c) => c.name === 'rest/procurements' || c.name === 'rest/rpc/purchase_list_page')).toBe(true));
  let last = -1; let stable = 0;
  for (let i = 0; i < 200 && stable < 30; i++) { await new Promise((r) => setTimeout(r, 50)); stable = calls.length === last ? stable + 1 : 0; last = calls.length; }
  return calls;
}
const names = (calls: { name: string }[]) => calls.map((c) => c.name);

describe('the procurement list on open', () => {
  it('opens the Project Manager list with one scoped first-page read', async () => {
    const calls = await open('Project Manager');
    const listReads = calls.filter((c) => ['rest/rpc/purchase_list_page', 'rest/projects', 'rest/procurements', 'rest/rpc/actor_may_order_purchases', 'rest/rpc/actor_may_read_purchase_cases'].includes(c.name));
    expect(names(calls)).not.toContain('rest/erp_purchase_documents_linked');
    expect(listReads.map((c) => c.name)).toEqual(['rest/rpc/purchase_list_page']);
  }, 60_000);
  it('shows the first page while later pages load and then finds an older purchase', async () => {
    const rows = Array.from({ length: 52 }, (_, i) => ({
      id: `p-${String(i).padStart(3, '0')}`, title: `Purchase ${i}`, status: 'Draft', currency: 'USD', total_value: i,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', requested_by_id: 'u-1',
      project_id: null, vendor_id: null, budget_category: null, project: null, vendor: null, requested_by: { full_name: 'Test User' },
      purchase_requests: [], purchase_orders: [], procurement_invoices: [], payments: [], receipts: [], status_events: [], erp_documents: [{ doctype: 'Purchase Invoice', grand_total: 50, outstanding_amount: 30, doc_date: '2026-01-01' }],
    }));
    const total = [{ currency: 'USD', status: 'Draft', count: 52, known_amount: 1326, unknown_count: 0,
      unpaid_known_amount: null, unpaid_unknown_count: 52, pay_known_amount: 1326, pay_unknown_count: 0, needs_known_amount: 1326, needs_unknown_count: 0 }];
    let answered = 0;
    recordReads((call) => call.name === 'rest/rpc/purchase_list_page' ? {
      rows: answered++ === 0 ? rows.slice(0, 50) : rows.slice(50), total: 52, filtered_total: 52, set_revision: 'original', needs_you_total: 0,
      may_order: false, may_read_all_cases: false, totals: total, filtered_totals: total, needs_you_totals: [], approval_routes: [],
    } : undefined);
    const fetchRecorded = globalThis.fetch;
    let started = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input instanceof Request ? input.url : input).includes('/rpc/purchase_list_page') && ++started === 2) await gate;
      return fetchRecorded(input, init);
    }));
    render(<ReadsHarness role="Project Manager" path="/procurement?groupBy=none" route="/procurement"><ProcurementPage /></ReadsHarness>);
    try {
      await waitFor(() => expect(screen.getAllByText('Purchase 0').length).toBeGreaterThan(0), { timeout: 15_000 });
      expect(screen.queryByText('Purchase 51')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      release();
      await waitFor(() => expect(screen.getAllByText('Purchase 51').length).toBeGreaterThan(0), { timeout: 15_000 });
      expect(screen.queryByText('Purchase 0')).not.toBeInTheDocument();
      const search = await screen.findByRole('searchbox', { name: 'Search procurements' }, { timeout: 15_000 });
      fireEvent.change(search, { target: { value: 'Purchase 51' } });
      await waitFor(() => expect(screen.getAllByText('Purchase 51').length).toBeGreaterThan(0), { timeout: 15_000 });
    } finally { release(); }
  }, 60_000);
  it('Admin reads no job-role answer (they narrow only an Engineer’s or a Project Manager’s rows) and no import reference list', async () => {
    const calls = await open('Admin');
    expect(names(calls)).not.toContain('rest/rpc/actor_may_order_purchases');
    expect(names(calls)).not.toContain('rest/rpc/actor_may_read_purchase_cases');
    expect(names(calls)).not.toContain('rest/projects');
    expect(calls.filter((c) => c.name === 'rest/companies')).toEqual([]);
  }, 60_000);

  it('Engineer still reads both job-role answers', async () => {
    const names_ = names(await open('Engineer'));
    expect(names_).toContain('rest/rpc/actor_may_order_purchases');
    expect(names_).toContain('rest/rpc/actor_may_read_purchase_cases');
  }, 60_000);

  it('opening Export & import reads the project and supplier lists the import wizards need', async () => {
    const calls = await open('Admin');
    fireEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await waitFor(() => {
      expect(names(calls)).toContain('rest/projects');
      expect(calls.some((c) => c.name === 'rest/companies')).toBe(true);
    });
  }, 60_000);
});
