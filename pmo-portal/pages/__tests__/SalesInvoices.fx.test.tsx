vi.mock('@/src/components/blocks/RecordActivity', () => ({ RecordActivity: () => null }));
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  invoices: { data: [] as SalesInvoiceRow[], isPending: false, isError: false, refetch: vi.fn() },
  rateArgs: [] as unknown[][],
  rate: {
    data: null as { rate: number; rate_date: string } | null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  exportColumns: [] as Array<{ key: string; exportValue?: (row: SalesInvoiceRow) => unknown }>,
  exportRows: [] as SalesInvoiceRow[],
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoiceEvidence: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false }),
  useSalesInvoices: () => h.invoices,
  useAssignInvoiceProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevenueMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    setReceivedDate: { mutateAsync: vi.fn(), isPending: false },
    setEfaktur: { mutateAsync: vi.fn(), isPending: false },
    submitInvoice: { mutateAsync: vi.fn(), isPending: false },
    cancelInvoice: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1', role: 'Finance' } }),
}));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string) => action === 'view',
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'IDR',
  useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: (enabled: boolean) => ({
    day: enabled ? '2026-10-12' : null,
    isPending: false,
    isError: false,
    retry: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useFxRates', () => ({
  useFxRate: (base: string, quote: string, day: string | null, enabled: boolean) => {
    h.rateArgs.push([base, quote, day, enabled]);
    if (!enabled) return { ...h.rate, data: null };
    const result =
      day === '2026-10-10'
        ? { rate: 16234.56, rate_date: '2026-10-09' }
        : { rate: 16300, rate_date: '2026-10-12' };
    return { ...h.rate, data: result };
  },
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: () => ({ data: [] }),
  useClientCompanyOptions: () => ({ data: h.customerOptions }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useRecordContext', () => ({
  useRecordContext: () => ({ closeRecord: vi.fn() }),
}));
vi.mock('@/src/hooks/useCommandIntent', () => ({
  useCommandIntent: () => 'intent',
  useCommandIntentMap: () => ({ intentFor: () => 'intent', release: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpItemOptions', () => ({
  useErpItemOptions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
vi.mock('@/src/hooks/useInvoicePdfDownload', () => ({
  useInvoicePdfDownload: () => ({ inFlightIds: new Set<string>(), download: vi.fn() }),
}));
vi.mock('@/src/components/export', async () => {
  const actual =
    await vi.importActual<typeof import('@/src/components/export')>('@/src/components/export');
  return {
    ...actual,
    ExportButton: ({
      columns,
      rows: exportRows,
    }: {
      columns: Array<{ key: string; exportValue?: (row: SalesInvoiceRow) => unknown }>;
      rows: SalesInvoiceRow[];
    }) => {
      h.exportColumns = columns;
      h.exportRows = exportRows;
      return <button type="button">Export invoices</button>;
    },
  };
});

import SalesInvoices from '../SalesInvoices';

const invoice = (overrides: Partial<SalesInvoiceRow>): SalesInvoiceRow => ({
  id: 'inv-usd',
  org_id: 'org-1',
  erp_project: null, billing_kind: 'contract',
  project_id: null,
  customer_id: 'client-1',
  customer_name: 'USD client',
  si_number: 'SI-USD',
  reference_number: 'PO-USD',
  invoice_date: '2026-10-10',
  amount: 100,
  currency: 'USD',
  tax_treatment: 'exclusive',
  tax_amount: 11,
  tax_rate: 11,
  tax_base_numerator: 1,
  tax_base_denominator: 1,
  erp_outstanding_amount: 25,
  status: 'Unpaid',
  erp_docstatus: 1,
  erp_modified: null,
  erp_amended_from: null,
  erp_cancelled_at: null,
  created_at: '2026-10-12T00:00:00Z',
  author_user_id: null,
  author_user_ids: [],
  erp_payment_terms_days: null,
  erp_due_date: null,
  received_date: null,
  pmo_native: true,
  pmo_number: null,
  native_lines: [{ item_code: 'SVC', description: 'Services', qty: 1, rate: 100, amount: 100 }],
  approved_by_id: null,
  approved_at: null,
  overpaid_amount: null,
  erp_opening_amount: null,
  erp_opening_at: null,
  efaktur_number: null,
  efaktur_date: null,
  ...overrides,
});
const rows = [
  invoice({}),
  invoice({
    id: 'inv-usd-old',
    si_number: 'SI-USD-OLD',
    invoice_date: '2026-10-12',
    amount: 100,
    erp_outstanding_amount: 0,
    pmo_native: false,
  }),
  invoice({
    id: 'inv-idr',
    si_number: 'SI-IDR',
    invoice_date: '2026-10-10',
    currency: 'IDR',
    amount: 50,
    tax_amount: 0,
    tax_treatment: 'inclusive',
    erp_outstanding_amount: 10,
    pmo_native: false,
  }),
  invoice({
    id: 'inv-eur',
    si_number: 'SI-EUR',
    currency: 'EUR',
    amount: 80,
    tax_amount: 0,
    tax_treatment: 'inclusive',
    erp_outstanding_amount: 20,
    pmo_native: false,
  }),
  invoice({
    id: 'inv-null',
    si_number: 'SI-NULL',
    amount: null,
    erp_outstanding_amount: null,
    tax_amount: 0,
  }),
];

function renderAt(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/sales-invoices" element={<SalesInvoices />} />
            <Route path="/sales-invoices/:invoiceId" element={<SalesInvoices />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.invoices.data = rows;
  h.invoices.isPending = false;
  h.invoices.isError = false;
  h.rateArgs = [];
  h.exportColumns = [];
  h.exportRows = [];
});
afterEach(() => cleanup());

describe('AC-FX-012 sales invoice equivalents', () => {
  it('adds only display equivalents to USD list amounts, gross and latest outstanding, not to IDR/EUR or null money', () => {
    renderAt('/sales-invoices');
    const table = screen.getByRole('table');
    const usd = within(table).getByText('SI-USD').closest('tr') as HTMLElement;
    expect(usd).toHaveTextContent('≈ IDR 1,623,456 (using IDR 16,234.56 rate)');
    expect(usd).toHaveTextContent('≈ IDR 1,802,036 (using IDR 16,234.56 rate)');
    expect(usd).toHaveTextContent('≈ IDR 407,500 (using IDR 16,300 rate)');
    const idr = within(table).getByText('SI-IDR').closest('tr') as HTMLElement;
    const eur = within(table).getByText('SI-EUR').closest('tr') as HTMLElement;
    const nullMoney = within(table).getByText('SI-NULL').closest('tr') as HTMLElement;
    expect(idr).not.toHaveTextContent('≈');
    expect(eur).not.toHaveTextContent('≈ Rp');
    expect(eur).not.toHaveTextContent('≈'); // FIN-S4: an unsupported pair is silent
    expect(nullMoney).not.toHaveTextContent('≈ Rp');
    expect(h.rateArgs).toContainEqual(['USD', 'IDR', '2026-10-12', true]);
    expect(h.rateArgs).toContainEqual(['USD', 'IDR', '2026-10-10', true]);
    expect(h.rateArgs.some((args) => args[3] === true && args[0] !== 'USD')).toBe(false);
  });

  it('AC-S05-M2 exports invoice rows in the same active overdue sort order as the table', async () => {
    h.invoices.data = [
      invoice({ id: 'recent', si_number: 'SI-RECENT', invoice_date: '2024-01-01', erp_due_date: '2024-01-02', status: 'Unpaid', erp_outstanding_amount: 1 }),
      invoice({ id: 'oldest', si_number: 'SI-OLDEST', invoice_date: '2020-01-01', erp_due_date: '2020-01-02', status: 'Unpaid', erp_outstanding_amount: 1 }),
      invoice({ id: 'paid', si_number: 'SI-PAID', invoice_date: '2019-01-01', erp_due_date: '2019-01-02', status: 'Paid', erp_outstanding_amount: 0 }),
    ];
    // FIN-S1: "Overdue only" is the oldest-overdue-first view; the paid invoice is filtered out.
    renderAt('/sales-invoices?overdue=true');
    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    expect(h.exportRows.map((row) => row.id)).toEqual(['oldest', 'recent']);
    const visibleRows = screen.getAllByRole('row').slice(1).map((row) => row.textContent);
    expect(visibleRows).toHaveLength(2);
    expect(visibleRows[0]).toContain('SI-OLDEST');
    expect(visibleRows[1]).toContain('SI-RECENT');
  });

  it('keeps export columns on original invoice values and shows date-based equivalents on the routable detail preview', async () => {
    renderAt('/sales-invoices');
    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    const amountColumn = h.exportColumns.find((column) => column.key === 'amount');
    expect(h.exportColumns.map((column) => column.key)).not.toContain('fxEquivalent');
    expect(amountColumn?.exportValue?.(rows[0])).toBe(100);
    expect(amountColumn?.exportValue?.(rows[0])).not.toBe(1_630_000);

    cleanup();
    h.rateArgs = [];
    renderAt('/sales-invoices/inv-usd');
    expect(screen.getByRole('heading', { name: 'Invoice SI-USD' })).toBeInTheDocument();
    expect(screen.getByText('≈ IDR 1,623,456 (using IDR 16,234.56 rate)')).toBeInTheDocument();
    expect(screen.getByText('≈ IDR 1,802,036 (using IDR 16,234.56 rate)')).toBeInTheDocument();
    expect(screen.getByText('≈ IDR 407,500 (using IDR 16,300 rate)')).toBeInTheDocument();
    expect(h.rateArgs).toContainEqual(['USD', 'IDR', '2026-10-12', true]);
  });
});
