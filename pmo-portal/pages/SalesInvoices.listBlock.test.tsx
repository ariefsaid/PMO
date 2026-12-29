import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';

/**
 * #3286 role-job test — Sales invoices (the Receivables invoice dataset), job role Billing Officer.
 *
 * The billing officer raises and follows invoices: find one, show only what is still unpaid, and take the
 * list away as a file.
 */

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  list: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  exportXlsx: vi.fn(async () => undefined),
}));

const invoice = (over: Partial<SalesInvoiceRow> & { id: string }): SalesInvoiceRow => ({
  org_id: 'org-1', project_id: null, customer_id: 'cust-1', customer_name: 'Acme Energy',
  si_number: 'ACC-SINV-2026-00001', reference_number: 'PO-1', invoice_date: '2026-07-01', amount: 10_000,
  currency: 'USD', tax_treatment: 'inclusive', erp_outstanding_amount: 10_000, status: 'Unpaid',
  erp_docstatus: 1, erp_modified: null, erp_amended_from: null, erp_cancelled_at: null,
  created_at: '2026-07-01T00:00:00Z', author_user_id: 'u-pm', ...over,
} as SalesInvoiceRow);

vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => h.list,
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false }),
  useAssignInvoiceProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevenueMutations: () => ({
    setReceivedDate: { mutateAsync: vi.fn(), isPending: false },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
    create: { mutateAsync: vi.fn(), isPending: false },
    submitInvoice: { mutateAsync: vi.fn(), isPending: false },
    cancelInvoice: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-billing', org_id: 'org-1', built_in_role: 'billing_officer' },
    role: 'Finance',
  }),
}));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('./sales-invoices/SalesInvoiceEvidence', () => ({ SalesInvoiceEvidenceWithPayments: () => <p>Invoice evidence</p> }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useOdooPurchase', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useOdooUnreachable: () => ({ unreachable: false, lastOkAt: null }) }));
vi.mock('@/src/hooks/useOdooRevenue', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useOdooRevenueCommandsForInvoices: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-16', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: () => ({ data: [] }),
  useClientCompanyOptions: () => ({ data: h.customerOptions }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [], isPending: false }) }));
vi.mock('@/src/hooks/useInvoicePdfDownload', () => ({ useInvoicePdfDownload: () => ({ download: vi.fn(), inFlightIds: new Set() }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));
vi.mock('@/src/lib/analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/lib/analytics')>()), trackFilterApplied: vi.fn(), trackSearchUsed: vi.fn() }));

import SalesInvoices from './SalesInvoices';

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const mount = (entry = '/sales-invoices', embedded = false) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ImpersonationProvider realRole="Finance">
      <MemoryRouter initialEntries={[entry]}>
        <ToastProvider>
          <LocationProbe />
          <Routes>
            <Route path="/sales-invoices" element={<SalesInvoices embedded={embedded} />} />
            <Route path="/sales-invoices/:invoiceId" element={<SalesInvoices />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>
  </QueryClientProvider>,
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
  h.list = {
    data: [
      invoice({ id: 'inv-1', si_number: 'ACC-SINV-2026-00001', customer_name: 'Acme Energy', status: 'Unpaid' }),
      invoice({ id: 'inv-2', si_number: 'ACC-SINV-2026-00002', customer_name: 'Northwind', status: 'Paid', erp_outstanding_amount: 0 }),
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
});

describe('a Billing Officer runs the invoices list', () => {
  it('embedded in Receivables the count sits in the footer, not the toolbar', async () => {
    mount('/sales-invoices', true);
    await userEvent.type(screen.getByLabelText('Search sales invoices'), 'acme');
    expect(screen.queryByTestId('list-page-count')).toBeNull();
    await waitFor(() => expect(screen.getByText(/Showing 1 to 1 of 1/)).toBeInTheDocument(), { timeout: 5_000 }); // the search settles into the address first (#2078)
  });
  it('finds an invoice and shows only what is still unpaid', async () => {
    mount();
    expect((await screen.findAllByText('Acme Energy')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Northwind').length).toBeGreaterThan(0);

    await userEvent.type(screen.getByLabelText('Search sales invoices'), 'acme');
    await waitFor(() => expect(screen.queryAllByText('Northwind')).toHaveLength(0));

    await userEvent.clear(screen.getByLabelText('Search sales invoices'));
    await waitFor(() => expect(screen.getAllByText('Northwind').length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole('tab', { name: 'Unpaid' }));
    await waitFor(() => expect(screen.queryAllByText('Northwind')).toHaveLength(0));
    expect(screen.getAllByText('Acme Energy').length).toBeGreaterThan(0);
  });

  it('pages the receivables queue while keeping select all across the full result', async () => {
    h.list.data = Array.from({ length: 51 }, (_, i) => invoice({ id: `inv-${i}`, si_number: `INV-${String(i).padStart(2, '0')}`, customer_name: `Customer ${String(i).padStart(2, '0')}` }));
    mount('/sales-invoices', true);
    expect((await screen.findAllByText('Customer 00')).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Search sales invoices'), { target: { value: 'Customer' } });
    expect(screen.queryByText('Customer 50')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Customer 50')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Select INV-50/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open INV-00' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', expect.stringContaining('open=inv-0'));
  });

  it('below 1440 px the Delivery column folds under the due date and its text stays on screen', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: !/min-width:\s*1440px/.test(media), media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    mount('/sales-invoices', true);
    expect((await screen.findAllByText('Acme Energy')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('columnheader', { name: /^Delivery/ })).toBeNull();
    expect(screen.getAllByText(/Not delivered yet|Delivered /).length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });

  it('exports the rows on screen', async () => {
    mount('/sales-invoices?status=Unpaid');
    expect((await screen.findAllByText('Acme Energy')).length).toBeGreaterThan(0);
    // The block keeps ONE Export & import menu in the header.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, , entity] = h.exportXlsx.mock.calls[0] as unknown as [Array<{ id: string }>, unknown, string];
    expect(entity).toBe('Sales Invoices');
    expect(rows.map((row) => row.id)).toEqual(['inv-1']);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
