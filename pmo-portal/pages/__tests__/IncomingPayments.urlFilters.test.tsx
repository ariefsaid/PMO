import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

/**
 * R2 (ux/1110): the incoming-payments search box is URL-owned (`?q=`) so a search survives
 * opening a receipt and pressing Back, or a plain refresh — like the status drill already does.
 */

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  payments: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoices: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
}));

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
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
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' }, role: 'Finance' }) }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: [], isError: false }) }));
vi.mock('@/src/components/export', async () => {
  const React = await import('react');
  return {
    ExportButton: ({ label = 'Export' }: { label?: string }) => React.createElement('button', { type: 'button' }, label),
    withCurrencyColumn: <Row,>(columns: Row[]) => columns,
  };
});

import IncomingPayments from '../IncomingPayments';

const receipt = (): IncomingPaymentRow => ({
  id: 'ip-1', org_id: 'org-1', customer_id: 'cust-1', customer_name: 'Acme Energy', sales_invoice_id: null,
  ip_number: null, pmo_number: 'RCV-2610070001', pmo_native: true, cancelled_at: null, reference_number: null,
  date: '2026-10-07', amount: 500_000, received_amount: 500_000, withheld_amount: 0, withholding_slip_number: null,
  currency: 'IDR', status: 'Paid', erp_docstatus: null, erp_modified: null, erp_amended_from: null,
  erp_cancelled_at: null, created_at: '2026-10-07T00:00:00Z', allocations: [],
}) as IncomingPaymentRow;

const GoBack: React.FC = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Go back</button>;
};

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const renderPage = (initialEntry = '/incoming-payments') => render(
  <FinanceI18nTestProvider>
    <ImpersonationProvider realRole="Finance">
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <LocationProbe />
          <IncomingPayments embedded={initialEntry.startsWith('/finance/receivables')} />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>
  </FinanceI18nTestProvider>,
);

beforeEach(() => {
  h.payments = { data: [receipt()], isPending: false, isError: false, refetch: vi.fn() };
  h.invoices = { data: [] as SalesInvoiceRow[], isPending: false, isError: false, refetch: vi.fn() };
});

describe('R2 — incoming payments search lives in the URL', () => {
  it('opens with the search box showing ?q= and the list narrowed to the matches', () => {
    renderPage('/incoming-payments?q=RCV-26');
    const search = screen.getByRole('searchbox', { name: 'Search incoming payments' }) as HTMLInputElement;
    expect(search).toHaveValue('RCV-26');
    // The one seeded receipt matches RCV-26; the list is not emptied by the param.
    expect(screen.getByText('RCV-2610070001')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=RCV-26');
  });

  it('typing in the search box writes the query into the URL once typing settles', async () => {
    renderPage('/incoming-payments');
    const search = screen.getByRole('searchbox', { name: 'Search incoming payments' });
    fireEvent.change(search, { target: { value: 'Acme' } });
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '');
    await waitFor(() => expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=Acme'));
  });
});

const sameNameReceipt = (): IncomingPaymentRow => ({
  ...receipt(), id: 'ip-2', customer_id: 'cust-2', pmo_number: 'RCV-2610070002',
});

const filters = () => within(screen.getByTestId('incoming-payments-filters'));

it('offers separately selectable customer identities when company names are the same', async () => {
  h.payments.data = [receipt(), sameNameReceipt()];
  const user = userEvent.setup();
  renderPage('/finance/receivables/payments?q=Acme&status=Paid&from=2026-10-01');

  await user.click(screen.getByRole('button', { name: 'Add filter' }));
  await user.click(await screen.findByRole('option', { name: 'Customer' }));

  const choices = await screen.findAllByRole('option', { name: /Acme Energy/ });
  expect(choices).toHaveLength(2);
  await user.click(screen.getByRole('option', { name: /Acme Energy.*RCV-2610070002/ }));

  const scope = new URLSearchParams(screen.getByTestId('location-probe').getAttribute('data-search') ?? '');
  expect(Object.fromEntries(scope)).toEqual({ q: 'Acme', status: 'Paid', from: '2026-10-01', customer: 'cust-2' });
  expect(filters().getByText('Acme Energy · receipt RCV-2610070002')).toBeInTheDocument();
  expect(screen.getByText('RCV-2610070002')).toBeInTheDocument();
  expect(screen.queryByText('RCV-2610070001')).not.toBeInTheDocument();
});

it('reopens a Receivables customer identity and keeps receipts from only that customer', () => {
  const customerId = '00000000-0000-4000-8000-000000000002';
  h.payments.data = [receipt(), { ...sameNameReceipt(), customer_id: customerId }];
  renderPage(`/finance/receivables/payments?customer=${customerId}`);

  expect(filters().getByText('Acme Energy · receipt RCV-2610070002')).toBeInTheDocument();
  expect(screen.getByText('RCV-2610070002')).toBeInTheDocument();
  expect(screen.queryByText('RCV-2610070001')).not.toBeInTheDocument();
});

it('reopens a legacy name when it identifies one customer', () => {
  h.payments.data = [receipt(), { ...sameNameReceipt(), customer_name: 'Another Company' }];
  renderPage('/finance/receivables?view=payments&customer=Acme+Energy');

  expect(filters().getByText('Acme Energy')).toBeInTheDocument();
  expect(screen.getByText('RCV-2610070001')).toBeInTheDocument();
  expect(screen.queryByText('RCV-2610070002')).not.toBeInTheDocument();
});

it('keeps all customers matching a legacy name until a person chooses one', async () => {
  h.payments.data = [
    receipt(),
    sameNameReceipt(),
    { ...receipt(), id: 'ip-3', customer_id: 'cust-3', customer_name: 'Another Company', pmo_number: 'RCV-2610070003' },
  ];
  const user = userEvent.setup();
  renderPage('/incoming-payments?customer=Acme+Energy');

  const legacy = 'Acme Energy · all matching customers';
  expect(filters().getByText(legacy)).toBeInTheDocument();
  expect(screen.getByText('RCV-2610070001')).toBeInTheDocument();
  expect(screen.getByText('RCV-2610070002')).toBeInTheDocument();
  expect(screen.queryByText('RCV-2610070003')).not.toBeInTheDocument();
  await user.click(filters().getByText(legacy));
  await user.click(await screen.findByRole('option', { name: 'Acme Energy · receipt RCV-2610070001' }));

  expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?customer=cust-1');
  expect(screen.getByText('RCV-2610070001')).toBeInTheDocument();
  expect(screen.queryByText('RCV-2610070002')).not.toBeInTheDocument();
});

it('can clear an unavailable customer scope without showing its identifier', async () => {
  const absentId = '00000000-0000-4000-8000-000000000099';
  const user = userEvent.setup();
  renderPage(`/finance/receivables/payments?customer=${absentId}&q=Acme`);

  expect(filters().getByText('Customer unavailable')).toBeInTheDocument();
  expect(screen.queryByText(absentId)).not.toBeInTheDocument();
  expect(screen.queryByText('RCV-2610070001')).not.toBeInTheDocument();
  await user.click(filters().getByRole('button', { name: /^Customer filter options$/ }));
  await user.click(await screen.findByRole('menuitem', { name: 'Remove filter' }));

  expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=Acme');
  expect(screen.getByText('RCV-2610070001')).toBeInTheDocument();
});

it('keeps same-named identities in separate customer groups', () => {
  h.payments.data = [receipt(), sameNameReceipt()];
  renderPage('/finance/receivables/payments?group=customer');

  expect(screen.getByRole('button', { name: /Acme Energy · receipt RCV-2610070001/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Acme Energy · receipt RCV-2610070002/ })).toBeInTheDocument();
});

it('#2078 the status follows the address when Back changes it, and an unknown status shows all', async () => {
  const user = userEvent.setup();
  render(
    <FinanceI18nTestProvider><ImpersonationProvider realRole="Finance">
      <MemoryRouter initialEntries={['/incoming-payments?status=Received', '/incoming-payments?status=nonsense']}><ToastProvider><GoBack /><IncomingPayments /></ToastProvider></MemoryRouter>
    </ImpersonationProvider></FinanceI18nTestProvider>,
  );
  const status = () => within(screen.getByRole('tablist', { name: 'Filter by status' })).getByRole('tab', { selected: true });
  expect(status()).toHaveTextContent('All');
  await user.click(screen.getByRole('button', { name: 'Go back' }));
  expect(status()).toHaveTextContent('Received');
});
