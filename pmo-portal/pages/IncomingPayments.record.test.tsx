// The receipt record page reads one receipt and its invoice numbers, never the receipt or invoice lists.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  one: { data: null as unknown, isPending: false, isError: false, refetch: vi.fn() },
  list: vi.fn(), invoices: vi.fn(), numbers: vi.fn(),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useIncomingPayments: (...a: unknown[]) => { h.list(...a); return { data: [], isPending: false, isError: false, refetch: vi.fn() }; },
  useSalesInvoices: (...a: unknown[]) => { h.invoices(...a); return { data: [], isPending: false, isError: false, refetch: vi.fn() }; },
  useIncomingPayment: () => h.one,
  useSalesInvoiceNumbers: (ids: string[]) => { h.numbers(ids); return new Map([['si-1', 'INV-1']]); },
  useRevenueMutations: () => { throw new Error('the record page needs no mutations'); },
}));
vi.mock('@/src/hooks/useFkOptions', () => ({ useClientCompanyOptions: () => ({ data: h.customerOptions }), useInvoiceProjectOptions: () => { throw new Error('list read'); } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'org-1' }, role: 'Finance' }) }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: [], isError: false }) }));

import IncomingPayments from './IncomingPayments';

const receipt = {
  id: 'ip-1', org_id: 'org-1', customer_id: 'cust-1', customer_name: 'Acme Energy', sales_invoice_id: 'si-1',
  ip_number: null, pmo_number: 'RCV-1', pmo_native: true, cancelled_at: null, reference_number: null,
  date: '2026-10-07', amount: 500_000, received_amount: 500_000, withheld_amount: 0, withholding_slip_number: null,
  currency: 'IDR', status: 'Paid', erp_docstatus: null, erp_modified: null, erp_amended_from: null,
  erp_cancelled_at: null, created_at: '2026-10-07T00:00:00Z',
  allocations: [{ id: 'a1', sales_invoice_id: 'si-1', amount: 500_000, currency: 'IDR' }],
} as unknown as IncomingPaymentRow;

const page = (realRole: 'Finance' | 'Engineer' = 'Finance') => render(
  <ImpersonationProvider realRole={realRole}>
    <MemoryRouter initialEntries={['/incoming-payments/ip-1']}>
      <ToastProvider><Routes><Route path="/incoming-payments/:receiptId" element={<IncomingPayments />} /></Routes></ToastProvider>
    </MemoryRouter>
  </ImpersonationProvider>,
);

beforeEach(() => { vi.clearAllMocks(); h.one.data = receipt; h.one.isPending = false; h.one.isError = false; });

describe('receipt record page', () => {
  it('shows the receipt with its invoice number and never starts the list reads', () => {
    page();
    expect(screen.getByText('INV-1')).toBeInTheDocument();
    expect(h.numbers).toHaveBeenCalledWith(['si-1']);
    expect(h.list).not.toHaveBeenCalled();
    expect(h.invoices).not.toHaveBeenCalled();
  });
  it('keeps "not found" and "could not be loaded" apart', () => {
    h.one.data = null;
    const { unmount } = page();
    expect(screen.getByText("We couldn't find this receipt")).toBeInTheDocument();
    unmount();
    h.one.data = undefined; h.one.isError = true;
    page();
    expect(screen.getByText('Incoming payments could not be loaded.')).toBeInTheDocument();
    expect(h.list).not.toHaveBeenCalled();
  });
  // #2087: the shell already renders the page's one main landmark.
  it.each([
    ['open', { data: receipt, isPending: false, isError: false }],
    ['loading', { data: undefined, isPending: true, isError: false }],
    ['failed', { data: undefined, isPending: false, isError: true }],
    ['not found', { data: null, isPending: false, isError: false }],
  ])('adds no main landmark of its own when the receipt is %s', (_state, read) => {
    Object.assign(h.one, read);
    page();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });
  it('titles the no-access state with a level one heading', () => {
    page('Engineer');
    expect(screen.getByRole('heading', { level: 1, name: "You don't have access to Incoming Payments" })).toBeInTheDocument();
  });
});
