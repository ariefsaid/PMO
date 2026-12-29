import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';

/**
 * #3286 role-job test — Payments received (the Receivables payments dataset), job role Finance Officer.
 *
 * The person who records receipts finds one, shows only the paid ones, and takes the list away as a file.
 */

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  payments: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoices: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  exportXlsx: vi.fn(async () => undefined),
}));

const receipt = (over: Record<string, unknown>): IncomingPaymentRow => ({
  id: 'ip-1', org_id: 'org-1', customer_id: 'cust-1', customer_name: 'Acme Energy', sales_invoice_id: 'si-1',
  ip_number: null, pmo_number: 'RCV-2610070001', pmo_native: true, cancelled_at: null, reference_number: null,
  date: '2026-10-07', amount: 500_000, received_amount: 500_000, withheld_amount: 0, withholding_slip_number: null,
  currency: 'IDR', status: 'Paid', erp_docstatus: null, erp_modified: null, erp_amended_from: null,
  erp_cancelled_at: null, created_at: '2026-10-07T00:00:00Z', allocations: [], ...over,
} as IncomingPaymentRow);

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useIncomingPayments: () => h.payments,
  useSalesInvoices: () => h.invoices,
  useRevenueMutations: () => ({
    createPayment: { mutateAsync: vi.fn(), isPending: false },
    cancelPayment: { mutateAsync: vi.fn(), isPending: false },
    applyReceipt: { mutateAsync: vi.fn(), isPending: false },
    unapplyAllocation: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useClientCompanyOptions: () => ({ data: h.customerOptions }),
  useInvoiceProjectOptions: () => ({ data: [] }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-finance', org_id: 'org-1', built_in_role: 'finance_officer' },
    role: 'Finance',
  }),
}));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: [], isError: false }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import IncomingPayments from './IncomingPayments';

const LocationProbe = () => <output data-testid="location-probe">{useLocation().search}</output>;
const mount = (entry = '/incoming-payments', embedded = false) => render(
  <ImpersonationProvider realRole="Finance">
    <MemoryRouter initialEntries={[entry]}>
      <ToastProvider>
        <LocationProbe />
        <IncomingPayments embedded={embedded} />
      </ToastProvider>
    </MemoryRouter>
  </ImpersonationProvider>,
);

const stubWideViewport = () => {
  // The assembled block switches to its compact toolbar below 1280px; a real desktop is assumed here.
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

beforeEach(() => {
    stubWideViewport();
  h.exportXlsx.mockClear();
  h.payments = {
    data: [
      receipt({ id: 'ip-1', pmo_number: 'RCV-2610070001', customer_name: 'Acme Energy', status: 'Paid', date: '2026-10-07' }),
      receipt({ id: 'ip-2', pmo_number: 'RCV-2610070002', customer_name: 'Northwind', status: 'Scheduled', date: '2026-10-20' }),
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  h.invoices.data = [];
});

describe('a Finance Officer runs the payments-received list', () => {
  it('filters payments, pages forward and back, and opens a payment', async () => {
    h.payments.data = Array.from({ length: 51 }, (_, i) => receipt({ id: `ip-${i}`, pmo_number: `RCV-JOURNEY-${String(i).padStart(2, '0')}`, customer_name: 'Journey client' }));
    mount('/incoming-payments', true);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search incoming payments'), 'Journey');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('button', { name: 'Open RCV-JOURNEY-50' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('button', { name: 'Open RCV-JOURNEY-00' }));
    expect(screen.getByTestId('location-probe')).toHaveTextContent('open=ip-0');
  });
  it('shows matching and total payments in the toolbar', async () => {
    mount();
    await userEvent.type(screen.getByLabelText('Search incoming payments'), 'acme');
    await waitFor(() => expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 of 2'));
  });
  it('embedded in Receivables: the status tabs sit on their own row and the count is in the footer', async () => {
    mount('/finance/receivables?view=payments', true);
    expect((await screen.findAllByText('Acme Energy')).length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Received' }).closest('.basis-full')).not.toBeNull();
    expect(screen.queryByTestId('list-page-count')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Rows per page' })).toBeInTheDocument();
  });
  it('on a phone the payment card shows the payment code, then the invoice number, both muted and small', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    mount('/finance/receivables?view=payments', true);
    const code = (await screen.findAllByTestId('payment-card-code'))[0];
    const invoice = screen.getAllByTestId('payment-card-invoice')[0];
    for (const line of [code, invoice]) {
      expect(line.className).toContain('text-xs');
      expect(line.className).toContain('text-muted-foreground');
      expect(line.className).toContain('font-normal');
      expect(line.className).not.toMatch(/font-(semi)?bold/);
    }
    expect(code).toHaveTextContent('RCV-2610070001');
  });
  it('finds a receipt and shows only the paid ones', async () => {
    mount();
    expect((await screen.findAllByText('Acme Energy')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Northwind').length).toBeGreaterThan(0);

    await userEvent.type(screen.getByLabelText('Search incoming payments'), 'rcv-2610070001');
    await waitFor(() => expect(screen.queryAllByText('Northwind')).toHaveLength(0));

    await userEvent.clear(screen.getByLabelText('Search incoming payments'));
    await waitFor(() => expect(screen.getAllByText('Northwind').length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole('tab', { name: 'Received' }));
    await waitFor(() => expect(screen.queryAllByText('Northwind')).toHaveLength(0));
    expect(screen.getAllByText('Acme Energy').length).toBeGreaterThan(0);
  });

  it('exports the receipts on screen', async () => {
    mount('/incoming-payments?status=Paid');
    expect((await screen.findAllByText('Acme Energy')).length).toBeGreaterThan(0);
    // The block keeps ONE Export & import menu in the header.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, , entity] = h.exportXlsx.mock.calls[0] as unknown as [Array<{ id: string }>, unknown, string];
    expect(entity).toBe('Incoming Payments');
    expect(rows.map((row) => row.id)).toEqual(['ip-1']);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
