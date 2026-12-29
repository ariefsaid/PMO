/**
 * #3905: the bill lines window opens with the same quantities from the payment notice in the page header as from the bill
 * in the documents section. The real page, ledger, editor, hooks and client run; only the network answer is faked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads } from '@/test/readCalls';
import ProcurementDetails from './ProcurementDetails';

// test/setup.ts switches the match off for every other test; this one needs the real hook.
vi.unmock('@/src/hooks/useThreeWayMatch');

type Bill = { id: string; voided_at?: string };
const match = (status: string, reasons: string[] = []) => ({ status, reasons, lines: [], quantity_tolerance_pct: 0, amount_tolerance_pct: 0, exception: null });
const NO_LINES = match('held', ['no_lines']);
const items = [
  { id: 'it-1', name: 'Bolt', quantity: 40, rate: 25 },
  { id: 'it-2', name: 'Pipe', quantity: 1250.5, rate: 100 },
];
const purchase = (bills: Bill[]) => ({
  id: 'proc-001', code: 'PROC-1', title: 'Pipes', status: 'Vendor Invoiced', total_value: 126050, currency: 'USD',
  requested_by_id: 'u-other', approved_by_id: 'u-2', vendor_id: 'v-1', project_id: null, org_id: 'org-1',
  created_at: '2026-06-04T00:00:00Z', updated_at: '2026-06-04T00:00:00Z',
  vendor: { name: 'Supplier', supply_risk_status: 'active' }, requested_by: { full_name: 'A' }, approved_by: { full_name: 'B' },
  items: items.map((item) => ({ ...item, procurement_id: 'proc-001', org_id: 'org-1', description: null, unit: 'pcs', stock_item_id: null })),
  quotations: [], receipts: [], purchase_requests: [], purchase_orders: [], rfqs: [], payments: [], statusEvents: [],
  invoices: bills.map((bill) => ({
    procurement_id: 'proc-001', org_id: 'org-1', created_at: '2026-01-20T00:00:00Z', files: [], vi_number: `VI-${bill.id}`,
    status: 'Received', invoice_date: '2026-01-20', amount: 126050, currency: 'USD', voided_at: null, ...bill,
  })),
});

/** Opens the window from one place and reads the quantities it starts with, then what was sent to the database. */
async function quantitiesFrom(place: 'payment notice' | 'documents section', bills: Bill[], matches: Record<string, unknown>) {
  const calls = recordReads((call) => {
    if (call.name === 'rest/procurements' && call.single) return purchase(bills);
    if (call.name === 'rest/org_three_way_match_settings') {
      const settings = { enabled: true, quantity_tolerance_pct: 0, amount_tolerance_pct: 0 };
      return call.single ? settings : [settings];
    }
    if (call.name === 'rest/rpc/get_purchase_bill_matches') return matches;
    if (call.name === 'rest/procurement_items') return items;
    return undefined;
  });
  // The page asks for each bill by its id, which is in the request's body.
  const answered = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input instanceof Request ? input.url : input).includes('/rpc/get_bill_match')) return answered(input, init);
    const found = matches[JSON.parse(String(init?.body)).p_invoice_id];
    return new Response(JSON.stringify(found ?? { message: 'no match', code: 'XX000' }), { status: found ? 200 : 500, headers: { 'content-type': 'application/json' } });
  }));
  const notice = place === 'payment notice';
  render(<ReadsHarness role="Finance" path={`/procurement/proc-001${notice ? '' : '/files'}`} route="/procurement/:procurementId/:tab?"><ProcurementDetails /></ReadsHarness>);
  const opener = notice
    ? within(await screen.findByTestId('pay-block-note', {}, { timeout: 10_000 })).getByRole('button', { name: 'Fill bill lines' })
    : within(await screen.findByTestId('bill-match-held-1', {}, { timeout: 10_000 })).getByRole('button', { name: 'Edit bill lines' });
  await userEvent.click(opener);
  const editor = await screen.findByTestId('match-lines-editor', {}, { timeout: 10_000 });
  const quantities = within(editor).getAllByLabelText('Quantity').map((field) => (field as HTMLInputElement).value);
  const saves = calls.filter((call) => call.name.includes('record_bill_match_lines'));
  cleanup();
  vi.unstubAllGlobals();
  return { quantities, saves };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the bill lines window opens the same from both places (#3905)', () => {
  const ORDERED = ['40', '1,250.5'];
  const EMPTY = ['', ''];
  it.each<[string, Bill[], Record<string, unknown>, string[]]>([
    ['the only bill has no lines: the quantities of the order', [{ id: '1' }], { 1: NO_LINES }, ORDERED],
    ['another bill has no lines either: the quantities of the order', [{ id: '1' }, { id: '2' }], { 1: NO_LINES, 2: NO_LINES }, ORDERED],
    ['the other bill is void: the quantities of the order', [{ id: '1' }, { id: '2', voided_at: '2026-02-01T00:00:00Z' }], { 1: NO_LINES, 2: match('matched') }, ORDERED],
    ['another bill has lines: empty', [{ id: '1' }, { id: '2' }], { 1: NO_LINES, 2: match('matched') }, EMPTY],
    ['another bill is outside the match: empty', [{ id: '1' }, { id: '2' }], { 1: NO_LINES, 2: match('not_applicable') }, EMPTY],
    ['the lines of another bill are not known: empty', [{ id: '1' }, { id: '2' }], { 1: NO_LINES }, EMPTY],
  ])('%s', async (_case, bills, matches, expected) => {
    const documents = await quantitiesFrom('documents section', bills, matches);
    const notice = await quantitiesFrom('payment notice', bills, matches);
    expect(documents.quantities).toEqual(expected);
    expect(notice.quantities).toEqual(expected);
    expect([...documents.saves, ...notice.saves]).toEqual([]);
  }, 60_000);
});
