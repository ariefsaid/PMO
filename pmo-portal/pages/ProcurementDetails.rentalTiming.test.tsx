import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads } from '@/test/readCalls';
import ProcurementDetails from './ProcurementDetails';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows the saved rental warning as soon as the purchase arrives even when the record read is slow', async () => {
  const purchase = {
    id: 'proc-001', code: 'PROC-1', title: 'Crane hire', status: 'Vendor Invoiced', total_value: 50000, currency: 'IDR',
    requested_by_id: 'u-1', approved_by_id: 'u-2', vendor_id: null, project_id: null, org_id: 'org-1',
    created_at: '2026-06-04T00:00:00Z', updated_at: '2026-06-04T00:00:00Z', project: null, vendor: null,
    requested_by: null, approved_by: null, items: [], quotations: [], receipts: [],
    invoices: [{ id: 'i-1', vi_number: 'VI-1', status: 'Received', amount: 50000, currency: 'IDR', files: [] }],
    purchase_requests: [], rfqs: [], purchase_orders: [], payments: [], statusEvents: [],
  };
  const warning = [{ id: 'check-1', state: 'disputed', invoice_number: 'VI-1', note: 'Hours disputed', period_from: '2026-09-01', period_to: '2026-09-30', author: 'Officer', created_at: '2026-10-01T00:00:00Z' }];
  recordReads((call) => call.name === 'rest/procurements' && call.single ? purchase : call.name === 'rest/rpc/get_hourly_rental_checks' ? warning : undefined);
  const fetchWithAnswers = globalThis.fetch;
  let releasePurchase = () => {};
  const purchaseGate = new Promise<void>((resolve) => { releasePurchase = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith('/procurements')) {
      await purchaseGate;
    }
    if (url.pathname.endsWith('/get_hourly_rental_checks')) {
      const response = await fetchWithAnswers(input, init);
      releasePurchase();
      return response;
    }
    return fetchWithAnswers(input, init);
  }));
  render(<ReadsHarness role="Finance" path="/procurement/proc-001" route="/procurement/:procurementId/:tab?"><ProcurementDetails /></ReadsHarness>);
  // The record is held until the independent check returns. A serial read never gets here.
  expect(await screen.findByText('Hours disputed')).toBeVisible();
});
