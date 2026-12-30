import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({
  projectReads: [] as Array<boolean | undefined>,
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [{ value: 'cust-1', label: 'Acme Energy', sub: 'Client' }],
  createPaymentMutate: vi.fn(async (_input: unknown): Promise<{ id: string }> => ({ id: 'ip-new' })),
  applyMutate: vi.fn(async (_input: unknown): Promise<string[]> => ['al-new']),
  unapplyMutate: vi.fn(async (_input: unknown): Promise<void> => undefined),
  cancelMutate: vi.fn(async (_input: unknown): Promise<void> => undefined),
  exportXlsx: vi.fn(),
  payments: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  invoices: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  route: 'pmo' as 'pmo' | 'external',
  role: 'Finance' as 'Finance' | 'Project Manager' | 'Executive',
  toast: vi.fn(),
  exportedRows: [] as unknown[],
}));
vi.mock('@/src/components/export', async () => {
  const React = await import('react');
  return {
    ExportButton: ({ rows, label = 'Export' }: { rows: unknown[]; label?: string }) => React.createElement('button', {
      type: 'button',
      onClick: () => { h.exportedRows = rows; },
    }, label),
    withCurrencyColumn: <Row,>(columns: Row[]) => columns,
  };
});
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useIncomingPayments: () => h.payments,
  useSalesInvoices: () => h.invoices,
  // The record page reads one receipt and its invoices' numbers; these answer from the same fixtures as the lists.
  useIncomingPayment: (id: string) => ({ data: (h.payments.data as { id: string }[]).find((p) => p.id === id) ?? null, isPending: h.payments.isPending, isError: h.payments.isError, refetch: h.payments.refetch }),
  useSalesInvoiceNumbers: (ids: string[]) => new Map((h.invoices.data as { id: string; si_number: string | null; pmo_number?: string | null }[]).filter((i) => ids.includes(i.id)).map((i) => [i.id, i.si_number ?? i.pmo_number ?? null])),
  useRevenueMutations: () => ({
    createPayment: { mutateAsync: h.createPaymentMutate, isPending: false },
    cancelPayment: { mutateAsync: h.cancelMutate, isPending: false },
    applyReceipt: { mutateAsync: h.applyMutate, isPending: false },
    unapplyAllocation: { mutateAsync: h.unapplyMutate, isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useClientCompanyOptions: () => ({ data: h.customerOptions }),
  useInvoiceProjectOptions: (opts?: { enabled?: boolean }) => { h.projectReads.push(opts?.enabled); return { data: [] }; },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => {
  if (action === 'create' && entity === 'incomingPayment') return h.role === 'Finance';
  if (action === 'transition' && entity === 'incomingPayment') return h.role === 'Finance';
  return true;
} }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-fin', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({
  data: h.route === 'external' ? [{ id: 'o-1', orgId: 'org-1', externalTier: 'erpnext', domain: 'revenue' }] : [],
  isError: false,
}) }));
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/src/components/blocks/Toast')>();
  return { ...real, useToast: () => ({ toast: h.toast }) };
});

const claimSteps = vi.hoisted(() => ({ trace: vi.fn() }));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...real, repositories: { ...real.repositories, billingStages: { trace: claimSteps.trace } } };
});

import IncomingPayments from '../IncomingPayments';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { currencySymbol, formatCurrency, formatIsoDay, instantToZonedDatetimeLocal } from '@/src/lib/format';
import { AppError } from '@/src/lib/appError';
import { applicableInvoices } from '../incoming-payments/applicableInvoices';
import { earliestPickableDay, latestPickableDay } from '@/test/dateField';

const TODAY = () => instantToZonedDatetimeLocal(new Date(), 'UTC').slice(0, 10);
const openInvoice = {
  id: 'si-1', customer_id: 'cust-1', si_number: null, pmo_number: 'INV-2610070001', pmo_native: true,
  status: 'Unpaid', erp_outstanding_amount: 610_000, currency: 'IDR',
} as unknown as SalesInvoiceRow;

async function pickInvoice(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
  await user.click(screen.getByRole('combobox', { name: 'Customer' }));
  await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
  await user.click(screen.getByRole('combobox', { name: /Sales Invoice/ }));
  await user.click(await screen.findByRole('option', { name: /INV-2610070001/ }));
}

const receipt = (over: Partial<IncomingPaymentRow> = {}): IncomingPaymentRow => ({
  id: 'ip-1', org_id: 'org-1', customer_id: 'cust-1', customer_name: 'Acme Energy', sales_invoice_id: 'si-1',
  ip_number: null, pmo_number: 'RCV-2610070001', pmo_native: true, cancelled_at: null, reference_number: null,
  date: '2026-10-07', amount: 500_000, received_amount: 500_000, withheld_amount: 0, withholding_slip_number: null,
  currency: 'IDR', status: 'Paid', erp_docstatus: null, erp_modified: null, erp_amended_from: null,
  erp_cancelled_at: null, created_at: '2026-10-07T00:00:00Z',
  // #1415: a receipt recorded straight from its invoice is applied to that invoice in full.
  allocations: [{ id: 'al-1', sales_invoice_id: 'si-1', amount: 500_000, cash_amount: 500_000, withheld_amount: 0, currency: 'IDR' }],
  ...over,
}) as IncomingPaymentRow;

const renderPage = (
  embedded = false,
  initialEntry = '/incoming-payments',
  secondaryAction?: { label: string; onSelect: () => void },
) => render(
  <FinanceI18nTestProvider>
    <ImpersonationProvider realRole="Finance">
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <IncomingPayments embedded={embedded} secondaryAction={secondaryAction} />
          <LocationProbe />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>
  </FinanceI18nTestProvider>,
);
const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="incoming-payments-location">{location.pathname}{location.search}</output>;
};

afterEach(() => {
  resetActiveLocale();
  vi.unstubAllGlobals();
});

function mockPhoneViewport() {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: !query.includes('min-width'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
}

beforeEach(async () => {
  h.projectReads.length = 0;
  h.role = 'Finance';
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  h.createPaymentMutate.mockReset();
  h.createPaymentMutate.mockResolvedValue({ id: 'ip-new' });
  h.applyMutate.mockReset();
  h.applyMutate.mockResolvedValue(['al-new']);
  h.unapplyMutate.mockReset();
  h.unapplyMutate.mockResolvedValue(undefined);
  h.cancelMutate.mockReset();
  h.cancelMutate.mockResolvedValue(undefined);
  h.exportXlsx.mockReset();
  h.payments.data = [];
  h.payments.isError = false;
  h.invoices.data = [];
  h.route = 'pmo';
  h.toast.mockClear();
  h.exportedRows = [];
  await financeTestI18n.changeLanguage('en');
});

/** The one list row (table row or phone card) whose text matches. */
function rowFor(text: string): HTMLElement {
  const branch = screen.queryByTestId('dt-table-branch') ?? screen.getByTestId('dt-card-branch');
  const rows = within(branch).queryAllByRole('row').length > 0 ? within(branch).getAllByRole('row') : within(branch).getAllByRole('listitem');
  const hits = rows.filter((r) => r.textContent?.includes(text));
  expect(hits).toHaveLength(1);
  return hits[0];
}

async function setAmount(user: ReturnType<typeof userEvent.setup>, label: RegExp, value: string) {
  const field = screen.getByLabelText(label);
  await user.clear(field);
  await user.type(field, value);
}

describe('Incoming Payments while PMO owns revenue (#784)', () => {
  it('AC-WHA-006: a PMO-native receipt shows no withholding article choice', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await user.click(screen.getByRole('button', { name: 'Tax withheld' }));
    expect(screen.getByLabelText(/Withheld tax amount/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Withholding article')).not.toBeInTheDocument();
  });

  it('UX-010/011 Finance gets one receive action and no duplicate empty-state CTA', () => {
    renderPage();
    expect(screen.getAllByRole('button', { name: 'Receive payment' })).toHaveLength(1);
    expect(screen.getByText(/Use Receive payment when a client pays/)).toBeInTheDocument();
  });

  it('embedded receivables adds no second heading, page action or description', () => {
    renderPage(true);
    expect(screen.queryByRole('heading', { name: 'Payments received' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive payment' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Customer receipts recorded in PMO/)).not.toBeInTheDocument();
  });

  it('AC-1405 an embedded payment row opens its URL-addressable side panel with receipt facts', async () => {
    h.payments.data = [receipt({ allocations: [] })];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.click(screen.getByRole('button', { name: 'Open RCV-2610070001' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Cash received')).toBeInTheDocument();
    expect(within(drawer).getByText('Tax withheld')).toBeInTheDocument();
    expect(within(drawer).getAllByText('Not yet applied')).toHaveLength(2);
    const headerActions = within(drawer).getByTestId('record-header-actions');
    expect(within(headerActions).getByRole('button', { name: 'Open full page' })).toBeInTheDocument();
    expect(within(headerActions).getByRole('button', { name: 'Payment actions' })).toBeInTheDocument();
    expect(within(drawer).getAllByText('RCV-2610070001')).toHaveLength(1);
    expect(within(drawer).queryByRole('button', { name: 'Apply to an invoice' })).not.toBeInTheDocument();
  });

  it('the row menu View payment action opens that receipt in the drawer', async () => {
    h.payments.data = [receipt()];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.click(within(rowFor('RCV-2610070001')).getByRole('button', { name: 'Row actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'View payment' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('incoming-payments-location')).toHaveTextContent('/finance/receivables?view=payments&open=ip-1');
  });

  it('W9 reads the project names only once a payment panel is open', async () => {
    h.payments.data = [receipt()];
    const view = renderAt('/incoming-payments?view=payments');
    expect(h.projectReads.length).toBeGreaterThan(0);
    expect(h.projectReads.every((enabled) => enabled === false)).toBe(true);
    view.unmount();
    h.projectReads.length = 0;
    renderAt('/incoming-payments?view=payments&open=ip-1');
    await screen.findByRole('dialog');
    expect(h.projectReads.at(-1)).toBe(true);
  });

  it('Open full page shows the receipt record and Back returns to the payment list query', async () => {
    h.payments.data = [receipt()];
    const user = userEvent.setup();
    renderAt('/incoming-payments?view=payments&open=ip-1');
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getByRole('button', { name: 'Open full page' }));
    expect(await screen.findByRole('heading', { name: /RCV-2610070001/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Back to Incoming Payments/i }));
    expect(screen.getByTestId('incoming-payments-location')).toHaveTextContent('/incoming-payments?view=payments');
  });

  it('a PMO receipt row menu confirms cancellation before calling the transition', async () => {
    h.payments.data = [receipt()];
    const user = userEvent.setup();
    renderPage();
    await user.click(within(rowFor('RCV-2610070001')).getByRole('button', { name: 'Row actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(h.cancelMutate).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel payment' }));
    expect(h.cancelMutate).toHaveBeenCalledWith(expect.objectContaining({
      ipId: 'ip-1', intent: expect.objectContaining({ id: expect.any(String), idempotencyKey: expect.any(String) }),
    }));
  });

  it('Payment actions in the receipt drawer expose Cancel and require its confirmation', async () => {
    h.payments.data = [receipt()];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments&open=ip-1');
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getByRole('button', { name: 'Payment actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(h.cancelMutate).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel payment' }));
    expect(h.cancelMutate).toHaveBeenCalledWith(expect.objectContaining({
      ipId: 'ip-1', intent: expect.objectContaining({ id: expect.any(String), idempotencyKey: expect.any(String) }),
    }));
  });

  it('AC-1405 an Executive may view the payment drawer but has no cancel action', () => {
    h.role = 'Executive';
    h.payments.data = [receipt()];
    renderPage(true, '/finance/receivables?view=payments&open=ip-1');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open full page' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('AC-1405 renders an embedded payment as a compact phone card', () => {
    mockPhoneViewport();
    h.payments.data = [receipt({ amount: 500_000, received_amount: 400_000 })];
    renderPage(true, '/finance/receivables?view=payments');

    const card = rowFor('RCV-2610070001');
    expect(card).toHaveTextContent('Acme Energy');
    expect(card).toHaveTextContent('RCV-2610070001');
    expect(card).toHaveTextContent('Received');
    expect(card).toHaveTextContent('7 Oct');
    expect(card).toHaveTextContent(/of/);
    expect(card.querySelector('dl')).toBeNull();
  });

  it('AC-1405 exports only selected payment rows from the embedded bulk bar', async () => {
    h.payments.data = [receipt({ id: 'ip-a', pmo_number: 'RCV-A' }), receipt({ id: 'ip-b', pmo_number: 'RCV-B' })];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.click(screen.getByRole('checkbox', { name: 'Select RCV-A' }));
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(screen.getByRole('button', { name: 'Export selected' }));
    expect((h.exportedRows as IncomingPaymentRow[]).map((row) => row.id)).toEqual(['ip-a']);
  });

  it('select all and Clear select and then clear every visible payment', async () => {
    h.payments.data = [receipt({ id: 'ip-a', pmo_number: 'RCV-A' }), receipt({ id: 'ip-b', pmo_number: 'RCV-B' })];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(screen.getByRole('checkbox', { name: 'Select RCV-A' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select RCV-B' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('checkbox', { name: 'Select RCV-A' })).not.toBeChecked();
    expect(screen.queryByRole('button', { name: 'Export selected' })).not.toBeInTheDocument();
  });

  it('exports every receipt in the active status filter', async () => {
    h.payments.data = [receipt({ id: 'ip-a', pmo_number: 'RCV-A' }), receipt({ id: 'ip-b', pmo_number: 'RCV-B', cancelled_at: '2026-10-08T00:00:00Z' })];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.click(screen.getByRole('tab', { name: 'Received' }));
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect((h.exportedRows as IncomingPaymentRow[]).map((row) => row.id)).toEqual(['ip-a']);
  });

  it('the phone status select narrows the payment rows', async () => {
    mockPhoneViewport();
    h.payments.data = [receipt({ id: 'ip-a', pmo_number: 'RCV-A' }), receipt({ id: 'ip-b', pmo_number: 'RCV-B', cancelled_at: '2026-10-08T00:00:00Z' })];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by status' }), 'Cancelled');
    expect(screen.getByText('RCV-B')).toBeInTheDocument();
    expect(screen.queryByText('RCV-A')).not.toBeInTheDocument();
  });

  it('the phone Options menu exports the filtered rows', async () => {
    mockPhoneViewport();
    h.payments.data = [receipt({ id: 'ip-a', pmo_number: 'RCV-A' })];
    const user = userEvent.setup();
    renderPage(true, '/finance/receivables?view=payments');
    await user.click(screen.getByRole('button', { name: 'Options' }));
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect((h.exportedRows as IncomingPaymentRow[]).map((row) => row.id)).toEqual(['ip-a']);
  });

  it('UX-010 a Project Manager gets the responsible team and a useful project destination', () => {
    h.role = 'Project Manager';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Browse Projects' })).toBeNull();
    expect(screen.getByText(/Finance records client payments/)).toBeInTheDocument();
    expect(screen.queryByText(/Record your first payment/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Receive payment' })).toBeNull();
  });

  it('UX-010 renders the Project Manager empty-state copy in Indonesian', async () => {
    h.role = 'Project Manager';
    await financeTestI18n.changeLanguage('id');
    renderPage();
    expect(screen.getByText(/Finance mencatat pembayaran klien/)).toBeInTheDocument();
    await financeTestI18n.changeLanguage('en');
  });

  it('UXS-042 renders payment money with tabular UI numerals rather than the identifier typeface', () => {
    h.payments.data = [receipt()];
    renderPage();
    const row = rowFor('RCV-2610070001');
    const amount = row.querySelector('.tabular');
    expect(amount).not.toBeNull();
    expect(amount).toHaveTextContent('500');
    expect(amount).not.toHaveClass('font-mono');
  });

  it('AC-NPA-001 a receipt naming no invoice is recorded ON ACCOUNT for the customer (the invoice is optional)', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    expect(screen.getByRole('combobox', { name: /Sales Invoice \(optional\)/ })).not.toBeRequired();
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    expect(screen.getByText(/recorded as a payment on account for the customer/)).toBeInTheDocument();
    for (const label of [/Amount settled/, /Cash received/]) {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.type(field, '100');
    }
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'cust-1', paidAmount: 100, receivedAmount: 100 }));
    expect((h.createPaymentMutate.mock.calls[0][0] as { salesInvoiceId?: string | null }).salesInvoiceId || null).toBeNull();
  });

  it('#3864 a client payment cannot be recorded until the amount settled is above 0, and says why', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    expect(screen.getAllByText('Enter an amount settled above 0.').length).toBeGreaterThan(0);
    const settled = screen.getByLabelText(/Amount settled/);
    await user.clear(settled);
    await user.type(settled, '100');
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeEnabled();
    expect(screen.queryAllByText('Enter an amount settled above 0.')).toHaveLength(0);
    await user.clear(settled);
    await user.type(settled, '0');
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    expect(screen.getAllByText('Enter an amount settled above 0.').length).toBeGreaterThan(0);
  });

  it('#3864 a client payment sends its bank reference trimmed, and none when the field is left empty', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    const settled = screen.getByLabelText(/Amount settled/);
    await user.clear(settled);
    await user.type(settled, '100');
    const reference = screen.getByLabelText(/Bank reference \(optional\)/);
    expect(reference).toHaveAttribute('maxlength', '64');
    expect(screen.getByText('Shown in the payments list and searchable.')).toBeInTheDocument();
    await user.type(reference, '  TRF-0457 ');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'cust-1', paidAmount: 100, referenceNumber: 'TRF-0457' }));
  });

  it('#3864 with no bank reference typed the payment carries no reference key', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    const settled = screen.getByLabelText(/Amount settled/);
    await user.clear(settled);
    await user.type(settled, '100');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(Object.keys(h.createPaymentMutate.mock.calls.at(-1)?.[0] as object)).not.toContain('referenceNumber');
  });

  it('IP-1: each invalid-receipt summary link focuses its invoice, amount, or date control', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));

    // No invoice is selected. #3864: the button is off at 0, so each amount carries a value with too many decimals.
    // Set a non-empty future date so it fails validation while satisfying the form's non-empty submit readiness.
    for (const label of [/Amount settled/, /Cash received/]) {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.type(field, '1.234');
    }
    const date = screen.getByLabelText(/payment date/i);
    fireEvent.change(date, { target: { value: '2999-01-01' } });
    const submit = screen.getByRole('button', { name: 'Record payment' });
    // The form checks its own values (the browser's max-date check is off), so a real press reaches the page's own summary and focus.
    await user.click(submit);

    const summary = document.querySelector<HTMLElement>('[aria-label="Form errors"]');
    expect(summary).not.toBeNull();
    const cases = [
      [/Paid amount must be positive/i, screen.getByLabelText(/Amount settled/)],
      [/Received amount must be positive/i, screen.getByLabelText(/Cash received/)],
      [/payment date cannot be in the future/i, date],
    ] as const;
    for (const [message, control] of cases) {
      const link = within(summary!).getByRole('link', { name: message });
      await user.click(link);
      expect(document.activeElement).toBe(control);
    }
  });

  it('AC-NAR-003 an open PMO invoice is offered by its PMO number', async () => {
    h.invoices.data = [{
      id: 'si-1', customer_id: 'cust-1', si_number: null, pmo_number: 'INV-2610070001', pmo_native: true,
      status: 'Unpaid', erp_outstanding_amount: 610_000, currency: 'IDR',
    } as unknown as SalesInvoiceRow];
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: /Sales Invoice/ }));
    expect(within(await screen.findByRole('listbox')).getByRole('option', { name: /INV-2610070001/ })).toBeInTheDocument();
  });

  it('AC-NAR-006 a live PMO receipt offers Cancel; a cancelled one reads Cancelled', async () => {
    h.payments.data = [receipt(), receipt({ id: 'ip-2', pmo_number: 'RCV-2610070002', cancelled_at: '2026-10-07T01:00:00Z' })];
    const user = userEvent.setup();
    renderPage();
    expect(within(rowFor('RCV-2610070002')).getByText('Cancelled')).toBeInTheDocument();
    await user.click(within(rowFor('RCV-2610070001')).getByRole('button', { name: 'Row actions' }));
    expect(screen.getByRole('menuitem', { name: 'Cancel' })).toBeInTheDocument();
  });
  it('AC-NAR-003 (DD-NAR-17) picking an open PMO invoice starts the amount at its outstanding balance', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    expect(screen.getByLabelText(/Amount settled/)).toHaveValue('610,000');
    expect(screen.getByLabelText(/Cash received/)).toHaveValue('610,000');
    expect(screen.getByText(/Starts at the .*610,000 outstanding/)).toBeInTheDocument();
    // The receipt takes the invoice's currency (0275), so the amount reads in it — not the org default.
    expect(screen.getByLabelText(/Amount settled/).closest('div')).toHaveTextContent(currencySymbol('IDR'));
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).toHaveBeenCalledWith(expect.objectContaining({
      salesInvoiceId: 'si-1', paidAmount: 610_000, receivedAmount: 610_000, date: TODAY(),
    }));
  });

  describe('#3854 after a payment on a claim invoice', () => {
    const step = (id: string, completedOn: string | null) => ({ id, position: 1, name: id, completedOn, skippedOn: null, documents: [] });
    const pay = async () => {
      const claimInvoice = { ...openInvoice, project_id: 'p-1' };
      h.invoices.data = [claimInvoice];
      h.invoices.refetch.mockResolvedValueOnce({ data: [{ ...claimInvoice, status: 'Paid', erp_outstanding_amount: 0 }] });
      const user = userEvent.setup();
      renderPage();
      await pickInvoice(user);
      await user.click(screen.getByRole('button', { name: 'Record payment' }));
      await waitFor(() => expect(h.toast).toHaveBeenCalled());
      return h.toast.mock.calls.at(-1);
    };
    it('says the claim left the billing board and where its open steps are', async () => {
      claimSteps.trace.mockResolvedValue({ stages: [step('a', '2026-10-01'), step('b', null), step('c', null)], retention: null, deadline: null });
      expect(await pay()).toEqual(['Payment received. INV-2610070001 is now Paid.',
        "The claim is no longer on the billing board. Its 2 open steps are on the claim, in the project's Contract tab.", 'success']);
      expect(claimSteps.trace).toHaveBeenCalledWith('si-1', 'p-1');
    });
    it('says nothing more when every step is done, or the invoice is not from a claim', async () => {
      claimSteps.trace.mockResolvedValue({ stages: [step('a', '2026-10-01')], retention: null, deadline: null });
      expect(await pay()).toEqual(['Payment received. INV-2610070001 is now Paid.', undefined, 'success']);
    });
    it('still confirms the payment when the steps cannot be read', async () => {
      claimSteps.trace.mockRejectedValue(new Error('offline'));
      expect(await pay()).toEqual(['Payment received. INV-2610070001 is now Paid.', undefined, 'success']);
    });
  });

  it('#3139 after a payment on a PMO invoice, the confirmation names the invoice and its new status', async () => {
    h.invoices.data = [openInvoice];
    h.invoices.refetch.mockResolvedValueOnce({ data: [{ ...openInvoice, status: 'Paid', erp_outstanding_amount: 0 }] });
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('Payment received. INV-2610070001 is now Paid.', undefined, 'success'));
  });

  it('AC-NAR-003 (DD-NAR-17) an amount above the balance is accepted and sent as entered', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    for (const label of [/Amount settled/, /Cash received/]) {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.type(field, '700000');
    }
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).toHaveBeenCalledWith(expect.objectContaining({ paidAmount: 700_000, receivedAmount: 700_000 }));
  });

  it('AC-NAR-003 (DD-NAR-17) the payment date is required, starts at today and cannot be in the future', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    const date = screen.getByLabelText(/Payment date/);
    expect(date).toBeRequired();
    expect(date).toHaveValue(formatIsoDay(TODAY()));
    expect(await latestPickableDay(user, date)).toBe(TODAY());
    // A date typed in the way a person writes it is refused the same way as a picked one never could be.
    await user.clear(date);
    await user.type(date, '1/1/2999');
    await user.tab();
    expect((await screen.findAllByText('The payment date cannot be in the future.')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).not.toHaveBeenCalled();
  });

  it('AC-NAR-003 (DD-NAR-17) a server refusal of the payment date reads as a plain sentence', async () => {
    h.invoices.data = [openInvoice];
    h.createPaymentMutate.mockRejectedValue(new AppError('the payment date cannot be in the future', 'payment-date-future'));
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect((await screen.findAllByText('The payment date cannot be in the future.')).length).toBeGreaterThan(0);
  });

  it('AC-NAR-003 (DD-NAR-17) a server refusal of a missing date asks for the payment date', async () => {
    h.invoices.data = [openInvoice];
    h.createPaymentMutate.mockRejectedValue(new AppError('a receipt needs its payment date', 'payment-date-missing'));
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect((await screen.findAllByText('Enter the payment date.')).length).toBeGreaterThan(0);
  });

  it('AC-NAR-006 a cancelled PMO receipt offers no Cancel', () => {
    h.payments.data = [receipt({ cancelled_at: '2026-10-07T01:00:00Z' })];
    renderPage();
    expect(screen.queryByText('Customer receipts recorded in PMO against approved invoices.')).not.toBeInTheDocument();
    // A row with no available action renders no menu trigger at all (DataTable).
    expect(screen.queryByRole('button', { name: 'Row actions' })).toBeNull();
  });

  it('AC-NAR-003 (I-5) the headline is keyed on the refusal code, never on the message text', async () => {
    h.invoices.data = [openInvoice];
    h.createPaymentMutate.mockRejectedValue(new AppError('the payment date cannot be in the future', '23514'));
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByTestId('entity-modal-save-error')).toBeInTheDocument();
    expect(screen.queryByText('The payment date cannot be in the future.')).toBeNull();
  });

  it('AC-NAR-003 (I-5) a receipt refusal is shown once, in the dialog — no toast as well', async () => {
    h.invoices.data = [openInvoice];
    h.createPaymentMutate.mockRejectedValue(new AppError('received plus withheld must equal the amount', 'receipt-amount-invalid'));
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByTestId('entity-modal-save-error')).toHaveTextContent('Check the receipt amounts.');
    expect(h.toast).not.toHaveBeenCalled();
  });

  it('AC-NAR-003 (I-5) a PMO receipt shows the invoice it settles', () => {
    h.invoices.data = [openInvoice];
    h.payments.data = [receipt()];
    renderPage();
    expect(rowFor('RCV-2610070001')).toHaveTextContent('INV-2610070001');
  });

  it('AC-NAR-006 (I-5) PMO mode filters by Received and Cancelled — receipts are never Scheduled', async () => {
    h.payments.data = [receipt(), receipt({ id: 'ip-2', pmo_number: 'RCV-2610070002', cancelled_at: '2026-10-07T01:00:00Z' })];
    const user = userEvent.setup();
    renderPage();
    const filters = screen.getByRole('tablist', { name: 'Filter by status' });
    expect(within(filters).queryByRole('tab', { name: 'Scheduled' })).toBeNull();
    expect(within(rowFor('RCV-2610070001')).getByText('Received')).toBeInTheDocument();
    await user.click(within(filters).getByRole('tab', { name: 'Cancelled' }));
    expect(screen.queryByText('RCV-2610070001')).toBeNull();
    expect(screen.getByText('RCV-2610070002')).toBeInTheDocument();
    await user.click(within(filters).getByRole('tab', { name: 'Received' }));
    expect(screen.getByText('RCV-2610070001')).toBeInTheDocument();
    expect(screen.queryByText('RCV-2610070002')).toBeNull();
  });

  it('AC-NPA-004 every Receive payment choice is accepted for apply in that invoice currency', async () => {
    const submitted = { ...openInvoice, id: 'si-submitted', pmo_number: 'INV-SUBMITTED', status: 'Submitted' } as SalesInvoiceRow;
    const unknownBalance = { ...openInvoice, id: 'si-unknown', pmo_number: 'INV-UNKNOWN', erp_outstanding_amount: null } as SalesInvoiceRow;
    const otherCurrency = { ...openInvoice, id: 'si-usd', pmo_number: 'INV-USD', currency: 'USD' } as SalesInvoiceRow;
    const erpInvoice = { ...openInvoice, id: 'si-erp', pmo_native: false, pmo_number: null, si_number: 'ACC-SINV-0001' } as SalesInvoiceRow;
    const invoices = [openInvoice, submitted, unknownBalance, otherCurrency, erpInvoice];
    h.invoices.data = invoices;
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    await user.click(screen.getByRole('combobox', { name: /Sales Invoice/ }));
    const list = await screen.findByRole('listbox');
    const offeredInvoiceIds = invoices
      .filter((invoice) => within(list).queryByRole('option', { name: new RegExp(invoice.pmo_number ?? invoice.si_number ?? '') }))
      .map((invoice) => invoice.id);
    const acceptedInvoiceIds = invoices
      .filter((invoice) => applicableInvoices({ ...receipt(), customer_id: invoice.customer_id, currency: invoice.currency }, [invoice]).length > 0)
      .map((invoice) => invoice.id);

    expect(offeredInvoiceIds).toEqual(acceptedInvoiceIds);
    expect(offeredInvoiceIds).toEqual(['si-1', 'si-usd']);
    expect(within(list).queryByRole('option', { name: /ACC-SINV-0001/ })).toBeNull();
  });

  it('explains that the native receipt picker needs an approved invoice with a reported balance', async () => {
    h.invoices.data = [{ ...openInvoice, status: 'Submitted', pmo_number: 'INV-WAITING' }];
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    await user.click(screen.getByRole('combobox', { name: /Sales Invoice/ }));

    expect(await screen.findByText('No approved invoice with a reported balance is available for this customer. Create or approve an invoice, or refresh its balance, then try again.')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /INV-WAITING/ })).toBeNull();
  });

  it('AC-NAR-003 (I-5) cash received follows the paid amount while nothing is withheld, so a part payment just works', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await setAmount(user, /Amount settled/, '500000');
    expect(screen.getByLabelText(/Cash received/)).toHaveValue('500,000');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).toHaveBeenCalledWith(expect.objectContaining({ paidAmount: 500_000, receivedAmount: 500_000 }));
  });

  it('AC-NAR-003 (I-5) received + withheld must equal paid even with nothing withheld — refused before the round trip', async () => {
    h.invoices.data = [openInvoice];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    await setAmount(user, /Amount settled/, '500000');
    await setAmount(user, /Cash received/, '400000');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect((await screen.findAllByText('Cash received plus withheld tax must equal the amount allocated to the invoice.')).length).toBeGreaterThan(0);
    expect(h.createPaymentMutate).not.toHaveBeenCalled();
  });

  it('(I-5) ERP mode: the invoice is optional — a payment on account is recorded with no invoice', async () => {
    h.route = 'external';
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: /Receive payment/i })[0]);
    expect(screen.getByRole('combobox', { name: /Sales Invoice \(optional\)/ })).not.toBeRequired();
    await user.click(screen.getByRole('combobox', { name: 'Customer' }));
    await user.click(await screen.findByRole('option', { name: /Acme Energy/ }));
    await setAmount(user, /Amount settled/, '100');
    await setAmount(user, /Cash received/, '100');
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(h.createPaymentMutate).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'cust-1', salesInvoiceId: null, paidAmount: 100, receivedAmount: 100 }));
  });

  it('NFR-NAR-006 (M-6) the receipt form and its invoice picker are translated', async () => {
    h.invoices.data = [openInvoice];
    await financeTestI18n.changeLanguage('id');
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getAllByRole('button', { name: financeTestI18n.t('financeCopy.receivePayment') })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: financeTestI18n.t('financeCopy.recordPayment') })).toBeInTheDocument();
    expect(financeTestI18n.t('financeCopy.recordPayment')).not.toBe('Record payment');
  });

  it('AC-NAR-003 (I-5) the payment date cannot be before the invoice date — the picker says so and refuses it', async () => {
    h.invoices.data = [{ ...openInvoice, invoice_date: '2026-10-01' }];
    const user = userEvent.setup();
    renderPage();
    await pickInvoice(user);
    const date = screen.getByLabelText(/Payment date/);
    expect(await earliestPickableDay(user, date)).toBe('2026-10-01');
    await user.clear(date);
    await user.type(date, '30 Sep 2026');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Record payment' }));
    expect((await screen.findAllByText('The payment date cannot be before the invoice date.')).length).toBeGreaterThan(0);
    expect(h.createPaymentMutate).not.toHaveBeenCalled();
  });
});

// ── S-06: what cash settled (RF-030..RF-034) ─────────────────────────────────────────────────────────────
const alloc = (invoice_number: string, amount: string | null, invoice_id: string | null = null, currency: string | null = 'IDR') =>
  ({ invoice_id, invoice_number, amount, currency });
const erpReceipt = (over: Partial<IncomingPaymentRow> = {}) => receipt({
  id: 'ip-erp', pmo_native: false, pmo_number: null, ip_number: 'ACC-PAY-0001', sales_invoice_id: 'si-a',
  erp_docstatus: 1, amount: 75_000, received_amount: 75_000, withheld_amount: 0, ...over,
});
const renderAt = (path: string) => render(
  <FinanceI18nTestProvider>
    <ImpersonationProvider realRole="Finance">
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/incoming-payments" element={<IncomingPayments />} />
            <Route path="/incoming-payments/:receiptId" element={<IncomingPayments />} />
            <Route path="/sales-invoices/:invoiceId" element={<p>invoice record</p>} />
          </Routes>
          <LocationProbe />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>
  </FinanceI18nTestProvider>,
);
const twoInvoices = [alloc('ACC-SINV-A', '25000.00', 'si-a'), alloc('ACC-SINV-B', '30000.00', 'si-b')];

describe('Incoming Payments list — what cash settled (S-06)', () => {
  beforeEach(() => { h.route = 'external'; });

  it('RF-033 an ERP receipt reads Received / Expected, never the invoice words Paid / Scheduled', () => {
    h.payments.data = [
      erpReceipt({ allocation_details: twoInvoices }),
      erpReceipt({ id: 'ip-2', ip_number: 'ACC-PAY-0002', status: 'Scheduled', erp_docstatus: 0, allocation_details: [] }),
    ];
    renderAt('/incoming-payments');
    expect(within(rowFor('ACC-PAY-0001')).getByText('Received')).toBeInTheDocument();
    expect(within(rowFor('ACC-PAY-0002')).getByText('Expected')).toBeInTheDocument();
    const filters = screen.getByRole('tablist', { name: 'Filter by status' });
    expect(within(filters).getByRole('tab', { name: 'Expected' })).toBeInTheDocument();
    expect(within(filters).queryByRole('tab', { name: 'Scheduled' })).toBeNull();
    expect(within(filters).queryByRole('tab', { name: 'Paid' })).toBeNull();
  });

  it('RF-030 a multi-invoice receipt names its first invoice and how many more, not just one', () => {
    h.payments.data = [erpReceipt({ allocation_details: twoInvoices })];
    renderAt('/incoming-payments');
    expect(rowFor('ACC-PAY-0001')).toHaveTextContent('ACC-SINV-A +1 more');
  });

  it('RF-032 FIN-S5 the list no longer carries withheld, unapplied or cash-received columns (they stay in the download)', () => {
    h.payments.data = [erpReceipt({ allocation_details: twoInvoices, withheld_amount: 0 })];
    renderAt('/incoming-payments');
    for (const gone of ['Tax withheld', 'Not yet applied', 'Cash received', 'Withholding slip']) {
      expect(screen.queryByRole('columnheader', { name: gone })).toBeNull();
    }
    expect(rowFor('ACC-PAY-0001')).not.toHaveTextContent('Not reported');
  });

  it('RF-034 opening a row goes to its read-only receipt page', async () => {
    h.payments.data = [erpReceipt({ allocation_details: twoInvoices })];
    const user = userEvent.setup();
    renderAt('/incoming-payments');
    await user.click(within(rowFor('ACC-PAY-0001')).getByRole('link', { name: /ACC-PAY-0001/ }));
    expect(await screen.findByRole('heading', { name: /ACC-PAY-0001/ })).toBeInTheDocument();
  });
});

describe('Receipt page — every allocation (S-06)', () => {
  beforeEach(() => { h.route = 'external'; });

  it('RF-030/034 lists each invoice the receipt settled with its own amount, linked to the invoice', () => {
    h.payments.data = [erpReceipt({ amount: 95_000, received_amount: 95_000, allocation_details: twoInvoices })];
    renderAt('/incoming-payments/ip-erp');
    const allocations = screen.getByRole('table', { name: 'Invoices this payment settled' });
    expect(within(allocations).getByRole('link', { name: 'ACC-SINV-A' })).toHaveAttribute('href', '/sales-invoices/si-a');
    expect(within(allocations).getByRole('link', { name: 'ACC-SINV-B' })).toHaveAttribute('href', '/sales-invoices/si-b');
    expect(within(allocations).getByText(formatCurrency(25_000, 'IDR', { precision: 'minor' }).replace(/\u00a0/g, ' '))).toBeInTheDocument();
    expect(within(allocations).getByText(formatCurrency(30_000, 'IDR', { precision: 'minor' }).replace(/\u00a0/g, ' '))).toBeInTheDocument();
  });

  it('keeps settled invoice allocations in cards on phones', () => {
    h.payments.data = [erpReceipt({ amount: 95_000, received_amount: 95_000, allocation_details: twoInvoices })];
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderAt('/incoming-payments/ip-erp');
    const cards = screen.getByTestId('dt-card-branch');
    expect(within(cards).getByRole('link', { name: 'ACC-SINV-A' })).toHaveAttribute('href', '/sales-invoices/si-a');
    expect(within(cards).getByText(formatCurrency(25_000, 'IDR', { precision: 'minor' }).replace(/\u00a0/g, ' '))).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
  it('does not assign the receipt currency to an allocation whose currency was not reported', () => {
    h.payments.data = [erpReceipt({ allocation_details: [alloc('ACC-SINV-A', '25000.00', 'si-a', null)] })];
    renderAt('/incoming-payments/ip-erp');
    const allocations = screen.getByRole('table', { name: 'Invoices this payment settled' });
    expect(within(allocations).getByText('Not reported')).toBeInTheDocument();
    expect(within(allocations).queryByText(/25,000/)).toBeNull();
  });

  it('RF-031 states the cash not yet applied to any invoice, separate from the matched cash', () => {
    h.payments.data = [erpReceipt({ amount: 95_000, received_amount: 95_000, allocation_details: twoInvoices })];
    renderAt('/incoming-payments/ip-erp');
    expect(screen.getByTestId('receipt-unapplied')).toHaveTextContent(/40,000/);
  });

  it('RF-032 unreported withheld tax appears as a labelled header fact, never a zero', () => {
    h.payments.data = [erpReceipt({ withheld_amount: null, allocation_details: twoInvoices })];
    renderAt('/incoming-payments/ip-erp');
    expect(screen.queryByTestId('receipt-withheld')).toBeNull();
    const header = screen.getByTestId('record-header');
    for (const label of ['Tax withheld', 'Not yet applied']) {
      const fact = within(header).getByText(label).parentElement!;
      expect(within(fact).getByText('Not reported')).toBeInTheDocument();
    }
    expect(screen.queryByText(/^Not reported:/)).not.toBeInTheDocument();
  });

  it('a fully applied receipt shows neither a withheld nor an unapplied fact', () => {
    h.payments.data = [erpReceipt({ sales_invoice_id: null, amount: 50_000, received_amount: 50_000, withheld_amount: 0, allocation_details: [alloc('ACC-SINV-A', '50000.00', 'si-a', 'IDR')] })];
    renderAt('/incoming-payments/ip-erp');
    expect(screen.queryByTestId('receipt-unapplied')).toBeNull();
    expect(screen.queryByTestId('receipt-withheld')).toBeNull();
  });

  it('RF-031 a receipt the source reports as unapplied to any invoice says so; unknown coverage says it is unknown', () => {
    h.payments.data = [erpReceipt({ sales_invoice_id: null, allocation_details: [] })];
    const { unmount } = renderAt('/incoming-payments/ip-erp');
    expect(screen.getByText(/not applied to any invoice/i)).toBeInTheDocument();
    unmount();
    h.payments.data = [erpReceipt({ allocation_details: null })];
    renderAt('/incoming-payments/ip-erp');
    expect(screen.getByText(/has not reported which invoices/i)).toBeInTheDocument();
  });

  it('a PMO-recorded receipt shows its one invoice with the whole receipt applied', () => {
    h.invoices.data = [openInvoice];
    h.route = 'pmo';
    h.payments.data = [receipt()];
    renderAt('/incoming-payments/ip-1');
    const allocations = screen.getByRole('table', { name: 'Invoices this payment settled' });
    expect(within(allocations).getByRole('link', { name: 'INV-2610070001' })).toHaveAttribute('href', '/sales-invoices/si-1');
    expect(screen.queryByTestId('receipt-unapplied')).toBeNull();
  });

  it('a receipt read error shows a retryable error instead of not found', () => {
    h.payments.isError = true;
    h.payments.refetch.mockClear();
    renderAt('/incoming-payments/ip-erp');
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('Incoming payments could not be loaded.'))).toBe(true);
    expect(screen.queryByText(/couldn.t find this receipt/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /retry|coba lagi/i }));
    expect(h.payments.refetch).toHaveBeenCalled();
  });

  it('an unknown receipt id says it was not found after a successful read', () => {
    h.payments.data = [erpReceipt()];
    h.payments.isError = false;
    renderAt('/incoming-payments/nope');
    expect(screen.getByText(/couldn.t find this receipt/i)).toBeInTheDocument();
  });
});

// ── #1415: apply a payment to invoices (org without an ERP) ───────────────────────────────────────────────────
describe('Incoming Payments — apply a PMO receipt to invoices (#1415)', () => {
  const DRAWER = '/finance/receivables?view=payments&open=ip-1';
  const onAccount = (over: Partial<IncomingPaymentRow> = {}) => receipt({ sales_invoice_id: null, allocations: [], ...over });

  it('AC-NPA-010 Finance sees Apply on a PMO receipt with money left, and the unapplied figure is the whole receipt', () => {
    h.payments.data = [onAccount()];
    renderPage(true, DRAWER);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('button', { name: 'Apply to invoices' })).toBeInTheDocument();
    expect(within(drawer).getAllByText('Not yet applied')).toHaveLength(2);
  });

  it('AC-NPA-010 a role that cannot record receipts has no Apply', () => {
    h.role = 'Project Manager';
    h.payments.data = [onAccount()];
    renderPage(true, DRAWER);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply to invoices' })).toBeNull();
  });

  it('AC-NPA-010 a cancelled receipt has no Apply', () => {
    h.payments.data = [onAccount({ cancelled_at: '2026-10-07T01:00:00Z' })];
    renderPage(true, DRAWER);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply to invoices' })).toBeNull();
  });

  it('AC-NPA-011 an ERP receipt offers no Apply or Unapply, and says where the application is made', () => {
    h.route = 'external';
    h.payments.data = [erpReceipt({ allocation_details: twoInvoices })];
    renderPage(true, '/finance/receivables?view=payments&open=ip-erp');
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).queryByRole('button', { name: /Apply to invoices/ })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: /^Unapply/ })).toBeNull();
    expect(within(drawer).getByText('Allocated in your accounting system; read-only here.')).toBeInTheDocument();
  });

  it('AC-NPA-011 once an ERP owns revenue, even a PMO-recorded receipt with money left has no Apply', () => {
    h.route = 'external';
    h.payments.data = [onAccount()];
    renderPage(true, DRAWER);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply to invoices' })).toBeNull();
  });

  it('AC-NPA-010 a fully applied receipt has no Apply', () => {
    h.payments.data = [receipt()];
    renderPage(true, DRAWER);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply to invoices' })).toBeNull();
  });

  it('AC-NPA-002 Finance applies the receipt: pick the invoice, fill its balance (capped at what the receipt has left), apply', async () => {
    h.invoices.data = [openInvoice];
    h.payments.data = [onAccount()];
    const user = userEvent.setup();
    renderPage(true, DRAWER);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apply to invoices' }));
    const form = screen.getAllByRole('dialog').at(-1)!;
    await user.click(within(form).getByRole('combobox', { name: /Invoice/ }));
    await user.click(await screen.findByRole('option', { name: /INV-2610070001/ }));
    await user.click(within(form).getByRole('button', { name: 'Fill balance' }));
    // The invoice owes 610,000 but the receipt has only 500,000: the smaller of the two.
    expect(within(form).getByLabelText('Amount')).toHaveValue('500,000');
    expect(within(form).getByText(/Left to apply: .*IDR 0/)).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(h.applyMutate).toHaveBeenCalledWith({
      receiptId: 'ip-1', allocations: [{ invoiceId: 'si-1', amount: 500_000 }], requestId: expect.any(String),
    });
  });

  it('AC-NPA-011/007 each live allocation can be unapplied after a confirm', async () => {
    h.invoices.data = [openInvoice];
    h.payments.data = [receipt()];
    const user = userEvent.setup();
    renderPage(true, DRAWER);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unapply INV-2610070001' }));
    expect(h.unapplyMutate).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Take this payment off the invoice?');
    await user.click(within(confirm).getByRole('button', { name: 'Unapply' }));
    expect(h.unapplyMutate).toHaveBeenCalledWith({ allocationId: 'al-1' });
  });

  it('AC-NPA-010 a role that cannot record receipts has no Unapply either', () => {
    h.role = 'Project Manager';
    h.invoices.data = [openInvoice];
    h.payments.data = [receipt()];
    renderPage(true, DRAWER);
    expect(screen.queryByRole('button', { name: /^Unapply/ })).toBeNull();
  });

  it('AC-NPA-001 the list shows an on-account receipt with no invoice, not the invoice it was recorded from', () => {
    h.invoices.data = [openInvoice];
    h.payments.data = [onAccount({ sales_invoice_id: 'si-1' })];
    renderPage();
    expect(rowFor('RCV-2610070001')).not.toHaveTextContent('INV-2610070001');
  });
});
