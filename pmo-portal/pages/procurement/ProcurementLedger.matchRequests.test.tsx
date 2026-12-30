import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerRow } from '@/src/lib/db/procurementLedger';
import type { ProcurementDetail, ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';

/** #3065: the ledger reads the three-way matches of a whole purchase in one request, however many bills it has. */
const h = vi.hoisted(() => ({ rpc: vi.fn(), statuses: {} as Record<string, string> }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {
  rpc: h.rpc,
  from: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: { enabled: true, quantity_tolerance_pct: 5, amount_tolerance_pct: 2 }, error: null }) }) }),
} }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-finance', org_id: 'org-1', role: 'Finance' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance', canImpersonate: false, viewAs: vi.fn() }) }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  useProcurementRecordMutations: () => ({
    createPurchaseRequest: { mutateAsync: vi.fn(), isPending: false }, createRfq: { mutateAsync: vi.fn(), isPending: false },
    createPurchaseOrder: { mutateAsync: vi.fn(), isPending: false }, createPayment: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/hooks/useProcurementFiles', () => ({
  useProcurementFiles: () => ({ list: { data: [], isPending: false, isError: false }, upload: { mutate: vi.fn(), isPending: false }, archive: { mutate: vi.fn(), isPending: false }, download: vi.fn(), progress: null, uploadError: null, cancelUpload: vi.fn(), clearUploadError: vi.fn() }),
}));
vi.mock('@/src/hooks/useSubcontract', () => ({ useSubcontractMutations: () => ({ voidBill: { mutateAsync: vi.fn(), isPending: false } }) }));
vi.mock('@/src/lib/db/procurementFiles', () => ({ listProcurementFiles: vi.fn(), getSignedDownloadUrl: vi.fn() }));
vi.unmock('@/src/hooks/useThreeWayMatch'); // test/setup.ts stubs it for the procurement page suites
import { ProcurementLedger } from './ProcurementLedger';

const detail = { id: 'proc-1', status: 'Vendor Invoiced', created_at: '2026-11-01T00:00:00Z', purchase_orders: [{ id: 'po-1' }] } as unknown as ProcurementDetail;
const row = (id: string, number: string): LedgerRow => ({
  id: `Invoice-${id}`, date: '2026-11-01', type: 'Invoice', systemNumber: number, externalRef: null,
  amount: 1000, status: 'Received', statusVariant: 'neutral', fileHref: null, fileTitle: null, fileCount: 0,
  financial: true, recordId: id, currency: 'IDR', taxTreatment: 'exclusive',
  efakturNumber: null, efakturDate: null, efakturLocked: false, voidable: false, voided: null, poId: 'po-1',
});
const match = (status: string) => ({ status, reasons: [], lines: [], exception: null });
const matchCalls = () => h.rpc.mock.calls.filter(([name]) => String(name).includes('match'));

beforeEach(() => {
  h.statuses = {};
  h.rpc.mockReset();
  h.rpc.mockImplementation((name: string, args: Record<string, string>) => Promise.resolve({ error: null, data:
    name === 'get_purchase_bill_matches' ? Object.fromEntries(Object.entries(h.statuses).map(([id, s]) => [id, match(s)]))
      : name === 'get_bill_match' ? match(h.statuses[args.p_invoice_id]) : [] }));
});

describe('ProcurementLedger — match requests (#3065)', () => {
  it.each([1, 3, 12])('sends one match request for a purchase with %i bills, and names each held bill', async (count) => {
    const invoices = Array.from({ length: count }, (_, i) => ({ id: `vi-${i}`, vi_number: `VI-${i}`, reference_number: null, voided_at: null }) as ProcurementInvoiceRow);
    h.statuses = Object.fromEntries(invoices.map((invoice, i) => [invoice.id, i % 2 === 0 ? 'held' : 'matched']));
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <ProcurementLedger detail={detail} rows={invoices.map((i) => row(i.id, i.vi_number ?? ''))} procurementId="proc-1" uploadedById={null} canWrite={false} invoices={invoices} />
    </QueryClientProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getAllByTestId(/^bill-match-held-/)).toHaveLength(Math.ceil(count / 2)));
    expect(matchCalls()).toEqual([['get_purchase_bill_matches', { p_procurement_id: 'proc-1' }]]);
  });
});
