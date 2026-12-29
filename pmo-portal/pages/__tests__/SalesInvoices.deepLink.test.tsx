import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('@/src/components/blocks/RecordActivity', () => ({ RecordActivity: () => null }));
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';

/** SalesInvoices page — ?q= deep link (#787, AC-AIN-015). */

// Mock hooks to provide stable test data
const hoisted = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  received: vi.fn(async () => {}),
  revenueMode: 'native' as 'native' | 'erp',
  ownership: [] as unknown[],
  odooUnreachable: false,
  odooCommands: [] as unknown[],
  incomingPaymentsArgs: undefined as unknown[] | undefined,
  salesInvoicesArgs: undefined as unknown[] | undefined,
  getInvoice: vi.fn(),
  getProject: vi.fn(),
  projectOptionsArgs: undefined as unknown[] | undefined,
  projectOptions: [{ value: 'project-1', label: 'Northwind Build', contractualName: 'Northwind Build', sub: 'NW-1', clientId: 'cust-1', subjectToVat: false, taxRate: null, archived: false, customerContractRef: 'CLIENT-PO-1' }],
  incomingPaymentsState: {
    data: [{
      id: 'receipt-1', org_id: 'org-1', customer_id: 'cust-1', customer_name: 'Acme Energy',
      sales_invoice_id: null, ip_number: 'SYNTHETIC-RECEIPT-1', reference_number: null,
      date: '2026-10-08', amount: 250, currency: 'USD', status: 'Paid', erp_docstatus: 1,
      erp_modified: null, erp_amended_from: null, erp_cancelled_at: null, created_at: '2026-10-08T00:00:00Z',
      allocation_details: [{ invoice_id: 'inv-1', invoice_number: 'ACC-SINV-2026-00001', amount: '250.00', currency: 'USD' }],
    }] as IncomingPaymentRow[], isPending: false, isError: false,
  },
  invoiceEvidenceState: {
    data: {
      lines: [{ item_code: 'SYNTHETIC-SVC', description: 'Inspection work', qty: 2, rate: 125, amount: 250 }],
      contact: { name: 'Billing Desk', email: 'billing@example.test', phone: '+62-TEST-000' },
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  salesInvoicesState: {
    data: [
      {
        id: 'inv-1',
        org_id: 'org-1',
        project_id: null,
        customer_id: 'cust-1',
        customer_name: 'Acme Energy',
        si_number: 'ACC-SINV-2026-00001',
        reference_number: 'PO-12345',
        invoice_date: '2026-07-01',
        amount: 10000,
        currency: 'USD',
        // #548: 0188 makes tax_treatment NOT NULL. The two fixtures below carry OPPOSITE bases so
        // this file can tell a derived label from a hardcoded one.
        tax_treatment: 'inclusive',
        erp_outstanding_amount: 5000,
        status: 'Submitted',
        erp_docstatus: 1,
        erp_modified: null,
        erp_amended_from: null,
        erp_cancelled_at: null,
        created_at: '2026-07-01T00:00:00Z',
        author_user_id: 'u-pm',
        author_user_ids: ['u-pm'],
        pmo_native: true,
        erp_payment_terms_days: 30,
        erp_due_date: null,
      },
      {
        id: 'inv-2',
        org_id: 'org-1',
        project_id: null,
        customer_id: 'cust-2',
        customer_name: 'Borealis Marine',
        si_number: 'ACC-SINV-2026-00002',
        reference_number: 'PO-67890',
        invoice_date: '2026-07-15',
        amount: 25000,
        currency: 'USD',
        tax_treatment: 'exclusive',
        erp_outstanding_amount: 0,
        status: 'Paid',
        erp_docstatus: 1,
        erp_modified: null,
        erp_amended_from: null,
        erp_cancelled_at: null,
        created_at: '2026-07-15T00:00:00Z',
        author_user_id: 'user-1',
        erp_payment_terms_days: 45,
        erp_due_date: '2026-09-15', // ERP-computed due date (takes precedence)
      },
    ] as SalesInvoiceRow[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

const salesInvoicesState = hoisted.salesInvoicesState;
const invoiceEvidenceState = hoisted.invoiceEvidenceState;
const incomingPaymentsState = hoisted.incomingPaymentsState;
const SEED_INVOICES = structuredClone(salesInvoicesState.data);
const SEED_PAYMENTS = structuredClone(incomingPaymentsState.data);

beforeEach(() => {
  hoisted.received.mockReset().mockResolvedValue(undefined);
  salesInvoicesState.data = structuredClone(SEED_INVOICES);
  // The record address reads its invoice by id: the same row the list holds.
  hoisted.getInvoice.mockReset().mockImplementation(async (id: string) => salesInvoicesState.data?.find((row) => row.id === id) ?? null);
  salesInvoicesState.isPending = false;
  salesInvoicesState.isError = false;
  invoiceEvidenceState.isPending = false;
  invoiceEvidenceState.isError = false;
  incomingPaymentsState.isPending = false;
  incomingPaymentsState.isError = false;
  incomingPaymentsState.data = structuredClone(SEED_PAYMENTS);
  hoisted.revenueMode = 'native';
  hoisted.ownership = [];
  hoisted.odooUnreachable = false;
  hoisted.odooCommands = [];
  hoisted.incomingPaymentsArgs = undefined;
});

afterEach(() => {
  focusManager.setFocused(undefined);
});

vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoiceEvidence: () => invoiceEvidenceState,
  useInvoiceEvidence: () => invoiceEvidenceState,
  useIncomingPayments: (...args: unknown[]) => {
    hoisted.incomingPaymentsArgs = args;
    return incomingPaymentsState;
  },
  useAssignInvoiceProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSalesInvoices: (...args: unknown[]) => { hoisted.salesInvoicesArgs = args; return salesInvoicesState; },
  useRevenueMutations: () => ({
    setReceivedDate: { mutateAsync: hoisted.received, isPending: false },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
    create: { mutateAsync: vi.fn(), isPending: false },
    submitInvoice: { mutateAsync: vi.fn(), isPending: false },
    cancelInvoice: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-pm', org_id: 'org-1' }, role: 'Project Manager' }),
}));

vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...actual, repositories: { ...actual.repositories, revenue: { ...actual.repositories.revenue, getInvoice: hoisted.getInvoice }, project: { ...actual.repositories.project, getWithRefs: hoisted.getProject } } };
});
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({
  routeDomainWrite: vi.fn(() => 'pmo'),
  domainTier: vi.fn((domain: string) => {
    const owner = hoisted.ownership.find((entry) =>
      typeof entry === 'object' && entry !== null && 'domain' in entry && entry.domain === domain,
    ) as { externalTier?: unknown } | undefined;
    return typeof owner?.externalTier === 'string' ? owner.externalTier : null;
  }),
}));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: hoisted.ownership, isError: false }) }));
vi.mock('@/src/hooks/useOdooPurchase', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useOdooUnreachable: (enabled = true) => ({ unreachable: enabled && hoisted.odooUnreachable, lastOkAt: null }) }));
vi.mock('@/src/hooks/useOdooRevenue', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useOdooRevenueCommandsForInvoices: () => ({ data: hoisted.odooCommands }) }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => hoisted.revenueMode }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-16', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: (...args: unknown[]) => { hoisted.projectOptionsArgs = args; return { data: hoisted.projectOptions }; },
  useClientCompanyOptions: () => ({ data: hoisted.customerOptions }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [], isPending: false }) }));
vi.mock('@/pages/approvals/SalesInvoiceApprovalRow', () => ({
  SalesInvoiceApprovalPreview: ({ inv }: { inv: SalesInvoiceRow }) => <div>Invoice preview {inv.si_number}</div>,
}));

vi.mock('@/src/hooks/useInvoicePdfDownload', () => ({
  useInvoicePdfDownload: () => ({ download: vi.fn(), inFlightIds: new Set<string>() }),
}));

vi.mock('@/src/lib/analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/lib/analytics')>()),
  trackFilterApplied: vi.fn(),
  trackSearchUsed: vi.fn(),
}));

// The invoice who-next note (1569) subscribes through its own standalone repository seam. This page proof is not
// about that note; keep the real hook/UI mounted but answer the seam with a settled, typed empty route so no real
// read leaks into this unrelated journey.
vi.mock('@/src/lib/repositories/invoiceApprovalRoute', () => ({
  invoiceApprovalRouteRepository: {
    get: vi.fn(async () => ({ routeKind: 'unavailable', approvers: [] })),
  },
}));

import SalesInvoices from '../../pages/SalesInvoices';

const Location = () => {
  const location = useLocation();
  const recordContext = (location.state as { recordContext?: { recordLabel?: string; listPath?: string } } | null)?.recordContext;
  return <>
    <output data-testid="location">{location.pathname}{location.search}</output>
    <output data-testid="record-label">{recordContext?.recordLabel ?? ''}</output>
    <output data-testid="list-path">{recordContext?.listPath ?? ''}</output>
  </>;
};

const renderAt = (url: string, initialState?: unknown) =>
  render(
    // The page's PDF hook reads the query cache (AC-PDF-011 list invalidation) — give it the
    // standard provider even though `useRevenue` itself is mocked here.
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ImpersonationProvider realRole="Finance">
        <MemoryRouter initialEntries={[initialState === undefined ? url : (() => {
          const [pathname, search = ''] = url.split('?');
          return { pathname, search: search ? `?${search}` : '', state: initialState };
        })()]}>
          <ToastProvider>
            <Location />
            <Routes>
              <Route path="/sales-invoices" element={<SalesInvoices />} />
              <Route path="/finance/receivables" element={<SalesInvoices embedded />} />
              <Route path="/sales-invoices/:invoiceId" element={<SalesInvoices />} />
            </Routes>
          </ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );

describe('SalesInvoices — a paired PMO copy by direct link (ECA-5 M10)', () => {
  it('opens a paired copy the list leaves out and says it counts once with its ERP invoice', async () => {
    hoisted.getInvoice.mockResolvedValue({ ...SEED_INVOICES[0], id: 'inv-paired', pmo_number: 'PMO-P1', paired_erp_invoice_id: 'inv-2', paired_erp_number: 'SI-9' });
    renderAt('/sales-invoices/inv-paired');
    expect(await screen.findByText('Counted once with the ERP invoice SI-9.')).toBeInTheDocument();
    expect(hoisted.getInvoice).toHaveBeenCalledWith('inv-paired');
  });
  it('keeps the open invoice record rendered while a focus refetch is in flight', async () => {
    const pairedInvoice = {
      ...SEED_INVOICES[0],
      id: 'inv-paired',
      pmo_number: 'PMO-P1',
      paired_erp_invoice_id: 'inv-2',
      paired_erp_number: 'SI-9',
    };
    let finishRefetch!: (value: SalesInvoiceRow) => void;
    hoisted.getInvoice
      .mockResolvedValueOnce(pairedInvoice)
      .mockImplementationOnce(() => new Promise((resolve) => { finishRefetch = resolve; }));

    renderAt('/sales-invoices/inv-paired');
    expect(await screen.findByText('Counted once with the ERP invoice SI-9.')).toBeInTheDocument();

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(hoisted.getInvoice).toHaveBeenCalledTimes(2));

    expect(screen.getByText('Counted once with the ERP invoice SI-9.')).toBeInTheDocument();
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();

    await act(async () => finishRefetch(pairedInvoice));
  });
  it('a failed by-id read is an error, never "not found"', async () => {
    hoisted.getInvoice.mockRejectedValue(new Error('network'));
    renderAt('/sales-invoices/inv-paired');
    expect(await screen.findByText('Sales invoices could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Invoice not found')).not.toBeInTheDocument();
  });
  it('a record address names its project by id and leaves the whole project list unread', async () => {
    hoisted.getInvoice.mockReset();
    hoisted.getInvoice.mockResolvedValue({ ...SEED_INVOICES[1], project_id: 'project-9' });
    hoisted.getProject.mockReset().mockResolvedValue({ id: 'project-9', name: 'Harbour Works' });
    renderAt('/sales-invoices/inv-2');
    await waitFor(() => expect(hoisted.getProject).toHaveBeenCalledWith('project-9'));
    expect(hoisted.projectOptionsArgs?.[0]).toEqual({ enabled: false });
  });
  it('a record address reads its one invoice by id and leaves the whole list unread', async () => {
    hoisted.getInvoice.mockReset();
    hoisted.getInvoice.mockResolvedValue({ ...SEED_INVOICES[1] });
    renderAt('/sales-invoices/inv-2');
    await waitFor(() => expect(hoisted.getInvoice).toHaveBeenCalledWith('inv-2'));
    expect(hoisted.salesInvoicesArgs?.[1]).toEqual({ enabled: false });
  });
});

it('publishes the invoice number for the record breadcrumb without dropping list context', async () => {
  const listPath = '/sales-invoices?q=ACC-SINV-2026-00001&status=Unpaid&attribution=unassigned';
  renderAt(
    '/sales-invoices/inv-1?q=ACC-SINV-2026-00001&status=Unpaid&attribution=unassigned',
    { recordContext: { listPath } },
  );

  expect(await screen.findByTestId('record-label')).toHaveTextContent('ACC-SINV-2026-00001');
  expect(screen.getByTestId('list-path')).toHaveTextContent(listPath);
});

it('does not cancel Back to Receivables when project options finish loading during a suspended route transition', async () => {
  const user = userEvent.setup();
  salesInvoicesState.data[0] = {
    ...salesInvoicesState.data[0],
    si_number: null,
    status: 'Draft',
    pmo_native: true,
    project_id: 'project-1',
    customer_name: 'NAR-003 Client',
  };
  const savedProjectOptions = hoisted.projectOptions;
  hoisted.projectOptions = [];

  let resolveReceivables!: (mod: { default: React.ComponentType }) => void;
  const LazyReceivables = React.lazy(() => new Promise<{ default: React.ComponentType }>((resolve) => {
    resolveReceivables = resolve;
  }));

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const Wrapper = ({ tick: _tick }: { tick: number }) => (
    <QueryClientProvider client={queryClient}>
      <ImpersonationProvider realRole="Finance">
        <MemoryRouter initialEntries={[{
          pathname: '/sales-invoices/inv-1',
          search: '?q=NAR-003',
          state: { recordContext: { listPath: '/finance/receivables?q=NAR-003' } },
        }]}>
          <ToastProvider>
            <Location />
            <React.Suspense fallback={<div data-testid="route-loading">Loading route</div>}>
              <Routes>
                <Route path="/finance/receivables" element={<LazyReceivables />} />
                <Route path="/sales-invoices/:invoiceId" element={<SalesInvoices />} />
              </Routes>
            </React.Suspense>
          </ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>
  );

  try {
    const view = render(<Wrapper tick={0} />);
    expect(await screen.findByRole('heading', { name: 'Draft invoice · NAR-003 Client' })).toBeInTheDocument();

    // Click Back to Receivables — React Router starts a transition to /finance/receivables, which suspends.
    await user.click(screen.getByRole('button', { name: 'Back to Receivables' }));

    // While the target route is still suspended, project options resolve and change invoiceRecordLabel.
    hoisted.projectOptions = savedProjectOptions;
    view.rerender(<Wrapper tick={1} />);

    // Now the lazy Receivables chunk finishes loading.
    await act(async () => {
      resolveReceivables({ default: () => <div data-testid="receivables-landed">Receivables</div> });
    });

    expect(await screen.findByTestId('receivables-landed')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/finance/receivables?q=NAR-003');
  } finally {
    hoisted.projectOptions = savedProjectOptions;
  }
});

describe('SalesInvoices — deep link (#787)', () => {
  it('loads incoming receipts for the standalone ERP invoice list so pending receipt status is visible', () => {
    hoisted.revenueMode = 'erp';
    salesInvoicesState.data[0] = { ...salesInvoicesState.data[0], pmo_native: false, status: 'Unpaid', erp_modified: '2026-11-02T09:00:00.000Z' };
    incomingPaymentsState.data[0] = {
      ...incomingPaymentsState.data[0], sales_invoice_id: 'inv-1', push_command_state: 'confirmed',
      push_command_created_at: '2026-11-02T09:00:30.000Z', push_command_updated_at: '2026-11-02T09:01:00.000Z',
    };
    renderAt('/sales-invoices');
    expect(hoisted.incomingPaymentsArgs).toEqual([undefined, true]);
    expect(screen.getByText('ACC-SINV-2026-00001').closest('tr')).toHaveTextContent('Receipt sent, awaiting Odoo');
  });

  it('AC-AIN-015 ?q= seeds the search and filters the list to that invoice', () => {
    renderAt('/sales-invoices?q=ACC-SINV-2026-00002');
    expect(screen.getByDisplayValue('ACC-SINV-2026-00002')).toBeInTheDocument();
    const table = screen.getByRole('table').textContent ?? '';
    expect(table).toContain('ACC-SINV-2026-00002');
    expect(table).not.toContain('ACC-SINV-2026-00001');
  });
  it('filters to overdue unpaid invoices and shows age against the organization day', async () => {
    const user = userEvent.setup();
    renderAt('/finance/receivables');
    await user.click(screen.getByRole('button', { name: 'Overdue only' }));
    const table = screen.getByRole('table').textContent ?? '';
    expect(table).toContain('ACC-SINV-2026-00001');
    expect(table).not.toContain('ACC-SINV-2026-00002');
    // The status pill and the late-days badge are two marks on the desktop list.
    expect(table).toContain('Partly paid');
    expect(table).toContain('77 days overdue');
  });

  it('FIN-S1 search finds an invoice by its project label', async () => {
    const user = userEvent.setup();
    salesInvoicesState.data[0] = { ...salesInvoicesState.data[0], project_id: 'project-1' };
    renderAt('/sales-invoices');
    await user.type(screen.getByRole('searchbox', { name: 'Search sales invoices' }), 'northwind build');
    await waitFor(() => expect(screen.getByRole('table').textContent).not.toContain('ACC-SINV-2026-00002'));
    expect(screen.getByRole('table').textContent).toContain('ACC-SINV-2026-00001');
  });

  it('AC-S05-M1 Overdue only lists the overdue unpaid invoices, oldest first', async () => {
    const user = userEvent.setup();
    salesInvoicesState.data = [
      { ...SEED_INVOICES[0], status: 'Paid', invoice_date: '2020-01-01', erp_outstanding_amount: 0 },
      { ...SEED_INVOICES[1], status: 'Unpaid', invoice_date: '2026-07-15', erp_due_date: '2026-09-15', erp_outstanding_amount: 1 },
      { ...SEED_INVOICES[0], id: 'inv-overdue-oldest', si_number: 'ACC-SINV-2024-OLD', status: 'Unpaid', invoice_date: '2024-01-01', erp_due_date: '2024-02-01', erp_outstanding_amount: 1 },
      { ...SEED_INVOICES[1], id: 'inv-cancelled', si_number: 'ACC-SINV-CANCELLED', status: 'Cancelled', invoice_date: '2020-01-01', erp_due_date: '2020-02-01', erp_outstanding_amount: 0 },
    ];
    renderAt('/sales-invoices');
    await user.click(screen.getByRole('button', { name: 'Overdue only' }));
    const rows = screen.getAllByRole('row');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Invoice #'),
      expect.stringContaining('ACC-SINV-2024-OLD'),
      expect.stringContaining('ACC-SINV-2026-00002'),
    ]);
  });

  it('FIN-S1 shows project attribution under the customer and never a project-reference fallback', () => {
    salesInvoicesState.data[0] = { ...salesInvoicesState.data[0], project_id: 'project-1', reference_number: null };
    renderAt('/sales-invoices?project=project-1');
    const table = screen.getByRole('table').textContent ?? '';
    expect(table).toContain('Northwind Build');
    expect(table).not.toContain('Project reference');
    expect(table).not.toContain('CLIENT-PO-1');
    expect(table).not.toContain('ACC-SINV-2026-00002');
  });

  it('prefers the invoice reference over the project fallback', () => {
    salesInvoicesState.data[0] = { ...salesInvoicesState.data[0], project_id: 'project-1', reference_number: 'INVOICE-PO-9' };
    renderAt('/sales-invoices?project=project-1');
    const table = screen.getByRole('table').textContent ?? '';
    expect(table).toContain('INVOICE-PO-9');
    expect(table).not.toContain('Project reference: CLIENT-PO-1');
  });

  it('makes even a small known residual visibly partly paid without applying a cutoff', () => {
    salesInvoicesState.data[0] = { ...salesInvoicesState.data[0], status: 'Unpaid', erp_outstanding_amount: 1 };
    renderAt('/sales-invoices');
    const row = screen.getByText('ACC-SINV-2026-00001').closest('tr');
    expect(row).toHaveTextContent('Partly paid');
    expect(row).toHaveTextContent('$1');
  });

  it('invoice identity is a direct record link that retains the list query', () => {
    renderAt('/sales-invoices?q=ACC-SINV-2026-00002');
    expect(screen.getByRole('link', { name: 'ACC-SINV-2026-00002' })).toHaveAttribute('href', '/sales-invoices/inv-2?q=ACC-SINV-2026-00002');
  });

  it('labels the consequential action as Cancel invoice in its confirmation', async () => {
    const user = userEvent.setup();
    renderAt('/sales-invoices');
    const row = screen.getByText('ACC-SINV-2026-00001').closest('tr');
    expect(row).not.toBeNull();
    await user.click(within(row as HTMLElement).getByRole('button', { name: 'Row actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Cancel ACC-SINV-2026-00001?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel invoice' })).toBeInTheDocument();
  });

  it('no ?q= → empty search, both invoices', () => {
    renderAt('/sales-invoices');
    const table = screen.getByRole('table').textContent ?? '';
    expect(table).toContain('ACC-SINV-2026-00001');
    expect(table).toContain('ACC-SINV-2026-00002');
  });

  it('retries the failed by-id invoice and opens the recovered record', async () => {
    hoisted.getInvoice.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ...SEED_INVOICES[0], id: 'inv-unlisted' });
    renderAt('/sales-invoices/inv-unlisted');
    await userEvent.click(await screen.findByRole('button', { name: /retry|try again/i }));
    await waitFor(() => expect(hoisted.getInvoice).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('record-label')).toHaveTextContent('ACC-SINV-2026-00001'));
  });
  it('UXS-014 directly addresses an unnumbered draft by its customer and does not offer its author self-approval', () => {
    salesInvoicesState.data[0] = {
      ...salesInvoicesState.data[0],
      si_number: null,
      status: 'Draft',
      pmo_native: true,
      author_user_id: 'u-pm',
      author_user_ids: ['u-pm'],
    };
    renderAt('/sales-invoices/inv-1?q=ACC-SINV-2026-00002');
    expect(screen.getByTestId('location')).toHaveTextContent('/sales-invoices/inv-1?q=ACC-SINV-2026-00002');
    expect(screen.getByRole('heading', { name: 'Draft invoice · Acme Energy' })).toBeInTheDocument();
    expect(screen.getByText('Invoice preview')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to approve' })).not.toBeInTheDocument();
    expect(screen.queryByText('inv-1')).not.toBeInTheDocument();
  });

  it('uses the native PMO number for a paid invoice record without an ERP number', () => {
    salesInvoicesState.data[0] = {
      ...SEED_INVOICES[0],
      si_number: null,
      pmo_number: 'INV-TEST-PAID-001',
      status: 'Paid',
      pmo_native: true,
    };
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByRole('heading', { name: /^Invoice INV-TEST-PAID-001$/ })).toBeInTheDocument();
  });

  it('RF-024 shows invoice dates, status, overdue age, outstanding and customer context on the detail record', () => {
    salesInvoicesState.data[0] = {
      ...SEED_INVOICES[0], status: 'Unpaid', pmo_native: false,
      invoice_date: '2026-07-01', erp_payment_terms_days: 30, erp_due_date: null,
      erp_outstanding_amount: 5000,
    };
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByText('Invoice date')).toBeInTheDocument();
    expect(screen.getByText('1 Jul 2026')).toBeInTheDocument();
    expect(screen.getByText('Due date')).toBeInTheDocument();
    expect(screen.getByText('31 Jul 2026')).toBeInTheDocument();
    expect(screen.getByText('77 days overdue')).toBeInTheDocument();
    expect(screen.getByText('Partly paid · 77 days overdue')).toBeInTheDocument();
    expect(screen.getByText('Acme Energy')).toBeInTheDocument();
    // D4 ruling (owner #1437 exception): a transaction screen shows minor units — USD cents.
    expect(screen.getByText('$5,000.00')).toBeInTheDocument();
    const appliedReceiptsHeading = screen.getByRole('heading', { name: 'Applied receipts' });
    expect(appliedReceiptsHeading.parentElement).toHaveTextContent('SYNTHETIC-RECEIPT-1');
    expect(appliedReceiptsHeading.parentElement).toHaveTextContent('$250.00');
  });

  it('AC-OCI-054 keeps the invoice in awaiting-Odoo status until its ERP read advances past the sent receipt', () => {
    salesInvoicesState.data[0] = {
      ...SEED_INVOICES[0], status: 'Unpaid', pmo_native: false,
      erp_modified: '2026-11-02T09:00:00.000Z', erp_outstanding_amount: 5000,
    };
    incomingPaymentsState.data = ([{
      ...incomingPaymentsState.data[0], sales_invoice_id: 'inv-1', allocation_details: null,
      push_command_state: 'confirmed', push_command_created_at: '2026-11-02T09:00:30.000Z',
      push_command_updated_at: '2026-11-02T09:01:00.000Z',
    }] as unknown) as typeof incomingPaymentsState.data;

    renderAt('/sales-invoices/inv-1');

    expect(screen.getByText('Receipt sent, awaiting Odoo')).toBeInTheDocument();
    expect(screen.queryByText('Partly paid')).not.toBeInTheDocument();
  });

  it('shows only this invoice’s settled receipts for PMO-native detail and ignores scheduled, cancelled, and unrelated unknown rows', () => {
    salesInvoicesState.data[0] = { ...SEED_INVOICES[0], pmo_native: true, status: 'Paid' };
    incomingPaymentsState.data = ([
      ...structuredClone(hoisted.incomingPaymentsState.data),
      { ...hoisted.incomingPaymentsState.data[0], id: 'scheduled', status: 'Scheduled' },
      { ...hoisted.incomingPaymentsState.data[0], id: 'cancelled', erp_cancelled_at: '2026-10-09' },
      { ...hoisted.incomingPaymentsState.data[0], id: 'unrelated-unknown', sales_invoice_id: null, allocation_details: null },
    ] as unknown) as typeof incomingPaymentsState.data;

    renderAt('/sales-invoices/inv-1');

    const receipts = screen.getByRole('heading', { name: 'Applied receipts' }).parentElement!;
    expect(screen.getByRole('heading', { name: 'Bill evidence' })).toBeInTheDocument();
    expect(receipts).toHaveTextContent('SYNTHETIC-RECEIPT-1');
    expect(receipts).not.toHaveTextContent('Receipt allocations have not all been reported.');
    expect(receipts.querySelectorAll('li')).toHaveLength(1);
  });

  it('RF-024 does not turn an unknown due date or outstanding amount into zero', () => {
    salesInvoicesState.data[0] = {
      ...SEED_INVOICES[0], status: 'Unpaid', pmo_native: false,
      invoice_date: null, erp_payment_terms_days: null, erp_due_date: null,
      erp_outstanding_amount: null,
    };
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByText('Due date not available')).toBeInTheDocument();
    expect(screen.queryByText('Outstanding')).not.toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
  });

  it('UX-053 offers the approved PDF as a manual handoff and keeps delivery separate from receipt', async () => {
    salesInvoicesState.data[0] = {
      ...SEED_INVOICES[0], status: 'Submitted', pmo_native: false, erp_docstatus: 1,
      invoice_date: '2026-10-01', received_date: null,
    };
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Ready to send · Download the PDF and send it to your client yourself.');
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Download approved PDF' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Record delivery' })).toBeInTheDocument();
    expect(screen.queryByText('Sent')).not.toBeInTheDocument();
  });

  it('RF-025 renders ERP line evidence and the available billing contact without making the lines editable', () => {
    salesInvoicesState.data[0] = { ...SEED_INVOICES[0], pmo_native: false, status: 'Unpaid' };
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByRole('heading', { name: 'Bill evidence' })).toBeInTheDocument();
    expect(screen.getByText('Inspection work')).toBeInTheDocument();
    expect(screen.getByText('SYNTHETIC-SVC')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Bill evidence' })).toHaveTextContent('2 × $125.00 = $250.00');
    expect(screen.getByText('Billing Desk')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'billing@example.test' })).toHaveAttribute('href', 'mailto:billing@example.test');
    expect(screen.queryByRole('button', { name: /edit line/i })).not.toBeInTheDocument();
  });

  it('RF-025 explains an unavailable ERP line read and offers a retry', async () => {
    const user = userEvent.setup();
    salesInvoicesState.data[0] = { ...SEED_INVOICES[0], pmo_native: false, status: 'Unpaid' };
    invoiceEvidenceState.isError = true;
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByText("Invoice lines could not be loaded.")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry invoice evidence' }));
    expect(invoiceEvidenceState.refetch).toHaveBeenCalled();
  });

  it('UX-053 shows the recorded client-receipt date instead of implying a send action', () => {
    salesInvoicesState.data[0] = {
      ...SEED_INVOICES[0], status: 'Submitted', pmo_native: false, erp_docstatus: 1,
      received_date: '2026-10-10',
    };
    renderAt('/sales-invoices/inv-1');
    expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Received by client · Client receipt was recorded for 10 Oct 2026.');
    expect(screen.queryByRole('button', { name: 'Download approved PDF' })).not.toBeInTheDocument();
  });

  it('UXS-014 opens from the list and browser Back restores the search URL', async () => {
    const userInstance = userEvent.setup();
    renderAt('/sales-invoices?q=ACC-SINV-2026-00002');
    const row = screen.getByText('ACC-SINV-2026-00002').closest('tr');
    expect(row).not.toBeNull();
    await userInstance.click(within(row as HTMLElement).getByRole('button', { name: 'Row actions' }));
    await userInstance.click(screen.getByRole('menuitem', { name: 'View invoice' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/sales-invoices/inv-2?q=ACC-SINV-2026-00002');
    await userInstance.click(screen.getByRole('button', { name: 'Back to Receivables' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/sales-invoices?q=ACC-SINV-2026-00002');
    expect(screen.getByDisplayValue('ACC-SINV-2026-00002')).toBeInTheDocument();
  });

  it('UXS-014 an unknown invoice id reads as not found', async () => {
    hoisted.getInvoice.mockResolvedValue(null); // the list has no such id; the by-id read finds none either
    renderAt('/sales-invoices/inv-missing');
    expect(await screen.findByText('Invoice not found')).toBeInTheDocument();
  });

  it('UXS-014 a failed load on a record link is an error with retry, never "not found"', async () => {
    hoisted.getInvoice.mockRejectedValue(new Error('network'));
    salesInvoicesState.data = undefined as unknown as SalesInvoiceRow[]; // a record address does not read the list
    renderAt('/sales-invoices/inv-1');
    expect(await screen.findByText('Sales invoices could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Invoice not found')).not.toBeInTheDocument();
    const reads = hoisted.getInvoice.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    await waitFor(() => expect(hoisted.getInvoice.mock.calls.length).toBeGreaterThan(reads));
  });
});

it('shows native invoice lines when accounting evidence is disabled', () => {
  salesInvoicesState.data[0] = { ...SEED_INVOICES[0], pmo_native: true, native_lines: [{ item_code: 'NATIVE', description: 'Native service', qty: 2, rate: 125, amount: 250 }] };
  invoiceEvidenceState.isPending = true;
  renderAt('/sales-invoices/inv-1');
  expect(screen.getByText('Native service')).toBeInTheDocument();
  expect(screen.queryByText('Loading invoice evidence…')).not.toBeInTheDocument();
});

it('explains unavailable invoice line evidence for an unposted invoice', () => {
  salesInvoicesState.data[0] = { ...SEED_INVOICES[0], pmo_native: false, erp_docstatus: null };
  invoiceEvidenceState.isPending = true;
  renderAt('/sales-invoices/inv-1');
  expect(screen.getByText('Line details are not available.')).toBeInTheDocument();
  expect(screen.queryByText('Loading invoice evidence…')).not.toBeInTheDocument();
});

it('records the selected invoice receipt from detail', async () => {
  salesInvoicesState.data[0] = { ...SEED_INVOICES[0], status: 'Submitted', pmo_native: false, erp_docstatus: 1, received_date: null };
  hoisted.received.mockRejectedValueOnce(new Error('Save failed'));
  renderAt('/sales-invoices/inv-1');
  await userEvent.click(screen.getByRole('button', { name: 'Record delivery' }));
  const dialog = screen.getByRole('dialog');
  await userEvent.type(within(dialog).getByLabelText('Delivered'), '2026-10-12');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(await within(dialog).findByTestId('entity-modal-save-error')).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Delivered')).toHaveValue('12 Oct 2026');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(hoisted.received).toHaveBeenCalledWith({ siId: 'inv-1', receivedDate: '2026-10-12' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

describe('AC-OCI-090 review: the invoice list with Odoo', () => {
  const odooOrg = () => {
    hoisted.revenueMode = 'erp';
    hoisted.ownership = [{ domain: 'revenue', externalTier: 'odoo' }];
    salesInvoicesState.data = SEED_INVOICES.map((inv) => ({ ...inv, pmo_native: false, odoo_state: 'posted', odoo_read_at: '2026-11-03T10:00:00Z' })) as SalesInvoiceRow[];
  };

  it('keeps each invoice own status instead of replacing it with "In Odoo"', () => {
    odooOrg();
    renderAt('/finance/receivables');
    expect(screen.getByText('ACC-SINV-2026-00002').closest('tr')).toHaveTextContent('Paid');
    expect(screen.queryByText('In Odoo')).toBeNull();
  });

  it('says once, above the list, that Odoo is unreachable', () => {
    odooOrg();
    hoisted.odooUnreachable = true;
    hoisted.odooCommands = [{ id: 'c', recordId: 'inv-1', kind: 'sales-invoice', state: 'pending', lastError: null, updatedAt: '2026-11-03T10:00:00Z', actorUserId: null }];
    renderAt('/finance/receivables');
    expect(screen.getAllByText(/Odoo (cannot be reached|is unavailable)/)).toHaveLength(1);
  });

  it('explains why an invoice record has no primary action while Odoo is unreachable', () => {
    odooOrg();
    hoisted.odooUnreachable = true;

    renderAt('/sales-invoices/inv-1');

    expect(screen.getByText('Odoo is unavailable. You can still view the last data PMO read; no new changes were sent from this screen.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record delivery' })).not.toBeInTheDocument();
  });

});

