import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import enWaitingList from '../../public/locales/en/waitingList.json';
import idWaitingList from '../../public/locales/id/waitingList.json';

financeTestI18n.addResourceBundle('en', 'waitingList', enWaitingList, true, true);
financeTestI18n.addResourceBundle('id', 'waitingList', idWaitingList, true, true);

const orderState = vi.hoisted(() => ({ visible: true, payments: [] as unknown[], paymentPending: false, paymentError: false, paymentReads: [] as unknown[][] }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: () => ({ data: orderState.visible ? { id: 'wo1', wo_number: 'WO-1', title: 'Install' } : null }) }));
vi.mock('./SalesInvoiceEvidence', () => ({ SalesInvoiceEvidenceWithPayments: () => null }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoiceEvidence: () => ({ data: { lines: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  // #2442: record the hook args, so an unscoped receipt read cannot come back unnoticed.
  useIncomingPayments: (...args: unknown[]) => {
    orderState.paymentReads.push(args);
    return { data: orderState.payments, isPending: orderState.paymentPending, isError: orderState.paymentError };
  },
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: () => ({ data: [{ value: 'project-1', label: 'Northwind Build', contractualName: 'Northwind Build' }] }),
}));
const assignable = vi.hoisted(() => ({ profiles: [] as { id: string; full_name: string }[] }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: assignable.profiles }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: assignable.profiles }) }));
vi.mock('@/src/components/fx/FxEquivalent', () => ({ default: () => null }));
vi.mock('@/src/components/blocks/RecordActivity', () => ({ RecordActivity: ({ entityType, entityId }: { entityType: string; entityId: string }) => <div data-testid="invoice-activity">{entityType}:{entityId}</div> }));

// The who-next route is the server's answer; this suite mocks the seam at the repository and runs the real
// (shipped) hook + sentence function, so the rendered names are the returned facts, not a test-side label.
const routeRead = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Finance' }),
}));
vi.mock('@/src/lib/repositories/invoiceApprovalRoute', () => ({
  invoiceApprovalRouteRepository: { get: routeRead.get },
}));

import { SalesInvoiceDetail } from './SalesInvoiceDetail';

const target: SalesInvoiceRow = {
  id: 'invoice-1', org_id: 'org-1', project_id: 'project-1', erp_project: null,
  billing_kind: 'contract', customer_id: 'customer-1', customer_name: 'Acme Co',
  si_number: 'SI-2026-0001', pmo_number: 'PMO-2026-0001', pmo_native: false,
  reference_number: 'PO-77', invoice_date: '2026-10-01', amount: 1_110_000,
  currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 110_000,
  erp_outstanding_amount: 1_110_000, status: 'Unpaid', erp_docstatus: 1,
  erp_modified: null, erp_amended_from: null, erp_cancelled_at: null,
  created_at: '2026-10-01T00:00:00Z', author_user_id: 'author-1', author_user_ids: ['author-1'],
  erp_payment_terms_days: 30, erp_due_date: null, received_date: null,
  efaktur_number: null, efaktur_date: null, native_lines: null,
};

afterEach(async () => {
  cleanup();
  orderState.visible = true;
  orderState.payments = [];
  orderState.paymentPending = false;
  orderState.paymentError = false;
  orderState.paymentReads = [];
  assignable.profiles = [];
  routeRead.get.mockReset();
  await financeTestI18n.changeLanguage('en');
});

it('links the project in header facts and keeps Project and Invoice date facts once', () => {
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={target}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[target]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'SI-2026-0001'}
          may={(() => false) as never}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

  const main = screen.getByRole('main');
  const header = screen.getByTestId('record-header');
  const projectLink = within(header).getByRole('link', { name: 'Open Northwind Build' });
  expect(projectLink).toHaveAttribute('href', '/projects/project-1');
  expect(within(main).getAllByText('Project')).toHaveLength(1);
  expect(within(main).getAllByText('Invoice date')).toHaveLength(1);
  expect(within(header).getByRole('button', { name: /History/ })).toBeInTheDocument();
  expect(screen.getByText('Customer PO')).toBeInTheDocument();
  expect(screen.getByTestId('record-shell-side')).toContainElement(screen.getByTestId('invoice-activity'));
  expect(screen.getByTestId('invoice-activity')).toHaveTextContent('sales_invoice:invoice-1');
});

it('keeps all four invoice lifecycle steps named in the timeline', () => {
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={target}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[target]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'SI-2026-0001'}
          may={(() => false) as never}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

  const timeline = screen.getByRole('list', { name: 'Invoice status timeline' });
  expect(within(timeline).getAllByRole('listitem')).toHaveLength(4);
  expect(within(timeline).getByRole('listitem', { name: 'Draft: done' })).toBeInTheDocument();
  expect(within(timeline).getByRole('listitem', { name: 'Submitted: current' })).toBeInTheDocument();
  expect(within(timeline).getByRole('listitem', { name: 'Delivered to client: upcoming' })).toBeInTheDocument();
  expect(within(timeline).getByRole('listitem', { name: 'Paid: upcoming' })).toBeInTheDocument();
});

it('keeps the invoice number in one unbreakable text node in the record title', () => {
  const longNumberTarget = { ...target, si_number: 'DEMO-SI-2401-001' };
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={longNumberTarget}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[longNumberTarget]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'DEMO-SI-2401-001'}
          may={(() => false) as never}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

  const heading = screen.getByRole('heading', { name: 'Invoice DEMO-SI-2401-001' });
  const invoiceNumber = within(heading).getByText('DEMO-SI-2401-001', { exact: true });
  expect(invoiceNumber.childNodes).toHaveLength(1);
  expect(invoiceNumber.firstChild?.nodeType).toBe(Node.TEXT_NODE);
  expect(invoiceNumber).toHaveStyle({ whiteSpace: 'nowrap' });
});

it('a paid invoice no longer prompts "Ready to send" — per the status rules a paid invoice is delivered (#2345 row 2)', () => {
  const paidTarget = { ...target, status: 'Paid' as const, erp_outstanding_amount: 0, received_date: null };
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={paidTarget}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[paidTarget]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'SI-2026-0001'}
          may={(() => false) as never}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

  expect(screen.queryByText('Ready to send')).not.toBeInTheDocument();
  expect(screen.queryByText('Download the PDF and send it to your client yourself.')).not.toBeInTheDocument();
  // No delivery fact and no paid summary: the held line says nobody holds it instead of repeating the paid facts.
  expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Held by no one. No next step.');
});

const mayDownload = ((action: string) => action === 'download_pdf') as never;

it('a paid invoice without a recorded receipt keeps the approved-PDF download while never claiming "Ready to send" (#2345 follow-up)', async () => {
  const paidTarget = { ...target, status: 'Paid' as const, erp_outstanding_amount: 0, received_date: null };
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={paidTarget}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[paidTarget]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'SI-2026-0001'}
          may={mayDownload}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

  expect(screen.queryByText('Ready to send')).not.toBeInTheDocument();
  expect(screen.queryByText('Download the PDF and send it to your client yourself.')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(await screen.findByRole('menuitem', { name: 'Download approved PDF' })).toBeVisible();
});

it('an unpaid invoice keeps the "Ready to send" prompt with its handoff download (#2345 follow-up baseline)', async () => {
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={target}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[target]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'SI-2026-0001'}
          may={mayDownload}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );

  // The held line names no person it cannot know, says so and gives the next step.
  expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Held by Finance. Next: Ready to send · Download the PDF and send it to your client yourself.');
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(await screen.findByRole('menuitem', { name: 'Download approved PDF' })).toBeVisible();
});

it('AC-WORP-004 opens the readable work order named by an invoice', () => {
  render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={{ ...target, work_order_id: 'wo1' }} projectName="Northwind" isPending={false} isError={false} data={[target]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()} recordPrimaryAction={null} invoiceDisplayLabel={() => 'INV'} may={(() => false) as never} pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never} dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
  expect(screen.getByRole('link', { name: 'WO-1' })).toHaveAttribute('href', '/work-orders/wo1');
});

it('does not expose an unreadable work order on the invoice', () => {
  orderState.visible = false;
  render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={{ ...target, work_order_id: 'wo1' }} projectName="Northwind" isPending={false} isError={false} data={[target]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()} recordPrimaryAction={null} invoiceDisplayLabel={() => 'INV'} may={(() => false) as never} pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never} dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
  expect(screen.queryByRole('link', { name: 'WO-1' })).not.toBeInTheDocument();
});

describe('#2442 paid sales invoice wording', () => {
  const renderInvoice = (invoice: SalesInvoiceRow) => render(<FinanceI18nTestProvider><MemoryRouter>
    <SalesInvoiceDetail viewTarget={invoice} projectName="Northwind Build" isPending={false} isError={false}
      data={[invoice]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()} recordPrimaryAction={null}
      invoiceDisplayLabel={() => 'SI-2026-0001'} may={mayDownload}
      pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never} dialogs={null} />
  </MemoryRouter></FinanceI18nTestProvider>);

  it('keeps the delivery fact and the paid facts on a paid invoice, separately (#2442)', () => {
    orderState.payments = [{ id: 'receipt-1', pmo_native: true, status: 'Paid', date: '2026-10-20', cancelled_at: null, erp_cancelled_at: null,
      allocations: [{ id: 'alloc-1', sales_invoice_id: 'invoice-1', amount: 1110000, cash_amount: 1110000, withheld_amount: 0, currency: 'IDR' }] }];
    renderInvoice({ ...target, pmo_native: true, status: 'Paid', erp_outstanding_amount: 0, received_date: '2026-10-15' });
    const header = screen.getByTestId('record-header');
    // The paid facts live in the key facts.
    expect(within(header).getByText('Payment date').parentElement).toHaveTextContent('20 Oct 2026');
    expect(within(header).getByText('Amount paid').parentElement).toHaveTextContent(/1,110,000/);
    // The client-delivery evidence survives, with its own label, in the delivery band.
    const note = screen.getByTestId('invoice-holder');
    expect(note).toHaveTextContent('Received by client');
    expect(note).toHaveTextContent('Client receipt was recorded for 15 Oct 2026.');
    // One fact, one place: the band never repeats the money facts.
    expect(note).not.toHaveTextContent(/1,110,000|20 Oct 2026|Paid/);
    // A paid invoice never reuses the unpaid prompt or the receivable wording.
    expect(within(header).queryByText('Ready to send')).not.toBeInTheDocument();
    expect(within(header).queryByText('Total due')).not.toBeInTheDocument();
    expect(within(header).queryByText('Outstanding')).not.toBeInTheDocument();
    expect(within(header).queryByText('Due date')).not.toBeInTheDocument();
    // The receipt read is scoped to the invoice on screen.
    expect(orderState.paymentReads).toContainEqual([undefined, true, 'invoice-1']);
  });

  it.each([
    { pmo_native: false, amount: 1110000, erp_outstanding_amount: 0 },
    { pmo_native: true, amount: null, erp_outstanding_amount: 0 },
    { pmo_native: true, amount: 1110000, erp_outstanding_amount: null },
  ])('does not fabricate a payment amount or date from invoice facts %#', (facts) => {
    renderInvoice({ ...target, ...facts, status: 'Paid', received_date: '2026-10-15' });
    const header = screen.getByTestId('record-header');
    expect(within(header).getAllByText('Payment date not available')).toHaveLength(1);
    // Plain, neutral copy — never "missing", never a payment derived from the gross or a zero balance.
    expect(within(header).getByText('Not available in this view')).toBeInTheDocument();
    expect(within(header).queryByText('Amount not available')).not.toBeInTheDocument();
    // The band stays a delivery fact: no duplicated money copy and no third negative.
    const note = screen.getByTestId('invoice-holder');
    expect(note).toHaveTextContent('Client receipt was recorded for 15 Oct 2026.');
    expect(note).not.toHaveTextContent(/1,110,000|IDR\s*0|Paid/);
    expect(screen.queryByText('Payment details not available.')).not.toBeInTheDocument();
    expect(within(header).queryByText('Ready to send')).not.toBeInTheDocument();
  });

  it('does not choose between multiple receipt dates', () => {
    const allocation = { id: 'alloc', sales_invoice_id: 'invoice-1', amount: 555000, cash_amount: 555000, withheld_amount: 0, currency: 'IDR' };
    orderState.payments = ['2026-10-20', '2026-10-21'].map((date, index) => ({ id: String(index), pmo_native: true, status: 'Paid', date, cancelled_at: null, erp_cancelled_at: null, allocations: [allocation] }));
    renderInvoice({ ...target, pmo_native: true, status: 'Paid', erp_outstanding_amount: 0 });
    expect(within(screen.getByTestId('record-header')).getByText('Payment date not available')).toBeInTheDocument();
  });

  it('does not present a receipt date as the settlement date when the allocation covers only part', () => {
    orderState.payments = [{ id: 'receipt-1', pmo_native: true, status: 'Paid', date: '2026-10-20', cancelled_at: null, erp_cancelled_at: null,
      allocations: [{ id: 'alloc-1', sales_invoice_id: 'invoice-1', amount: 100, cash_amount: 100, withheld_amount: 0, currency: 'IDR' }] }];
    renderInvoice({ ...target, pmo_native: true, status: 'Paid', erp_outstanding_amount: 0 });
    expect(within(screen.getByTestId('record-header')).getByText('Payment date not available')).toBeInTheDocument();
  });

  it('shows the unavailable facts in Bahasa', async () => {
    await financeTestI18n.changeLanguage('id');
    renderInvoice({ ...target, status: 'Paid', erp_outstanding_amount: 0, received_date: '2026-10-15' });
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Tanggal pembayaran')).toBeInTheDocument();
    expect(within(header).getByText('Tanggal pembayaran tidak tersedia')).toBeInTheDocument();
    expect(within(header).getByText('Tidak tersedia di tampilan ini')).toBeInTheDocument();
    expect(within(header).queryByText('Siap dikirim')).not.toBeInTheDocument();
    // The delivery fact stays its own sentence in Bahasa too.
    expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Penerimaan oleh klien tercatat pada');
  });

  it('keeps the Paid status when a receipt is awaiting ERP confirmation', () => {
    const paid = { ...target, status: 'Paid' as const, erp_outstanding_amount: 0 };
    render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={paid} isPending={false} isError={false}
      data={[paid]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()} recordPrimaryAction={null}
      invoiceDisplayLabel={() => 'INV'} may={mayDownload} pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
      receiptAwaitingOdoo dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
    expect(within(screen.getByTestId('record-header')).queryByText('Receipt sent, awaiting Odoo')).not.toBeInTheDocument();
  });

  it.each(['missing', 'pending', 'error'])('shows an unavailable date for a %s receipt read', (state) => {
    orderState.payments = [{ id: 'receipt-1', pmo_native: true, status: 'Paid', date: state === 'missing' ? null : '2026-10-20', cancelled_at: null, erp_cancelled_at: null,
      allocations: [{ id: 'alloc-1', sales_invoice_id: 'invoice-1', amount: 1110000, cash_amount: 1110000, withheld_amount: 0, currency: 'IDR' }] }];
    orderState.paymentPending = state === 'pending';
    orderState.paymentError = state === 'error';
    renderInvoice({ ...target, pmo_native: true, status: 'Paid', erp_outstanding_amount: 0, received_date: '2026-10-15' });
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Payment date not available')).toBeInTheDocument();
    expect(within(header).queryByText('20 Oct 2026')).not.toBeInTheDocument();
    expect(screen.getByTestId('invoice-holder')).not.toHaveTextContent('20 Oct 2026');
  });

  it('keeps partly paid invoices in the unpaid state', () => {
    renderInvoice({ ...target, pmo_native: true, status: 'Unpaid', erp_outstanding_amount: 500000 });
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Partly paid')).toBeInTheDocument();
    expect(within(header).getByText('Due date')).toBeInTheDocument();
    expect(within(header).queryByText('Payment date')).not.toBeInTheDocument();
  });

  it('shows due date, outstanding, and send prompt for an unpaid invoice in English and Bahasa', async () => {
    await financeTestI18n.changeLanguage('en');
    const { unmount } = render(
      <FinanceI18nTestProvider>
        <MemoryRouter>
          <SalesInvoiceDetail
            viewTarget={target}
            projectName="Northwind Build"
            isPending={false}
            isError={false}
            data={[target]}
            organizationToday="2026-10-16"
            onBack={vi.fn()}
            refetch={vi.fn()}
            recordPrimaryAction={null}
            invoiceDisplayLabel={() => 'SI-2026-0001'}
            may={mayDownload}
            pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
            dialogs={null}
          />
        </MemoryRouter>
      </FinanceI18nTestProvider>,
    );

    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Due date')).toBeInTheDocument();
    expect(within(header).getByText('Outstanding')).toBeInTheDocument();
    expect(within(header).queryByText('Payment date')).not.toBeInTheDocument();
    expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Ready to send');
    unmount();

    await financeTestI18n.changeLanguage('id');
    render(
      <FinanceI18nTestProvider>
        <MemoryRouter>
          <SalesInvoiceDetail
            viewTarget={target}
            projectName="Northwind Build"
            isPending={false}
            isError={false}
            data={[target]}
            organizationToday="2026-10-16"
            onBack={vi.fn()}
            refetch={vi.fn()}
            recordPrimaryAction={null}
            invoiceDisplayLabel={() => 'SI-2026-0001'}
            may={mayDownload}
            pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
            dialogs={null}
          />
        </MemoryRouter>
      </FinanceI18nTestProvider>,
    );

    const idHeader = screen.getByTestId('record-header');
    expect(within(idHeader).getByText('Tanggal jatuh tempo')).toBeInTheDocument();
    expect(within(idHeader).getAllByText('Belum dibayar').length).toBeGreaterThanOrEqual(1);
    expect(within(idHeader).queryByText('Tanggal pembayaran')).not.toBeInTheDocument();
    expect(screen.getByTestId('invoice-holder')).toHaveTextContent('Siap dikirim');
  });

  describe('fix-waiting item 3: native PMO invoice waiting-for who-next note', () => {
    const nativeDraft: SalesInvoiceRow = {
      ...target,
      pmo_native: true,
      status: 'Draft',
      si_number: null,
      pmo_number: 'PMO-2026-0002',
    };

    const renderInvoice = (inv: SalesInvoiceRow) => render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FinanceI18nTestProvider>
          <MemoryRouter>
            <SalesInvoiceDetail
              viewTarget={inv}
              projectName="Northwind Build"
              isPending={false}
              isError={false}
              data={[inv]}
              organizationToday="2026-10-16"
              onBack={vi.fn()}
              refetch={vi.fn()}
              recordPrimaryAction={null}
              invoiceDisplayLabel={() => inv.pmo_number ?? inv.si_number ?? 'INV-1'}
              may={(() => false) as never}
              pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
              dialogs={null}
            />
          </MemoryRouter>
        </FinanceI18nTestProvider>
      </QueryClientProvider>,
    );

    it('names the actual eligible people in English and Bahasa Indonesia', async () => {
      routeRead.get.mockResolvedValue({
        routeKind: 'named',
        approvers: [
          { id: 'u-fin', name: 'Finance Three', role: 'Finance' },
          { id: 'u-admin', name: 'Admin Four', role: 'Admin' },
        ],
      });
      await financeTestI18n.changeLanguage('en');
      renderInvoice(nativeDraft);
      const waiting = await screen.findByTestId('invoice-waiting-for');
      await waitFor(() => expect(waiting).toHaveTextContent('Finance Three, Finance'));
      expect(waiting).toHaveTextContent('Admin Four, Admin');
      expect(waiting).toHaveTextContent('Held by Finance Three, Finance or Admin Four, Admin. Next: approve it.');
      expect(routeRead.get).toHaveBeenCalledWith('invoice-1');

      cleanup();
      await financeTestI18n.changeLanguage('id');
      renderInvoice(nativeDraft);
      const waitingId = await screen.findByTestId('invoice-waiting-for');
      await waitFor(() => expect(waitingId).toHaveTextContent('Finance Three, Keuangan atau Admin Four, Admin'));
    });

    it('keeps the title and gross total visible while a long approval route can be expanded', async () => {
      routeRead.get.mockResolvedValue({
        routeKind: 'named',
        approvers: [
          { id: 'a', name: 'One', role: 'Finance' },
          { id: 'b', name: 'Two', role: 'Admin' },
          { id: 'c', name: 'Three', role: 'Admin' },
        ],
      });
      renderInvoice(nativeDraft);
      const header = screen.getByTestId('record-header');
      expect(within(header).getByRole('heading', { name: /PMO-2026-0002/ })).toBeVisible();
      expect(within(header).getByText('Invoice total')).toBeVisible();
      const waiting = await screen.findByTestId('invoice-waiting-for');
      const more = await within(waiting).findByRole('button', { name: '+1' });
      expect(waiting).not.toHaveTextContent('Three');
      fireEvent.click(more);
      expect(waiting).toHaveTextContent('Three');
    });

    it('names only the server route and never names the primary author or a co-author', async () => {
      assignable.profiles = [
        { id: 'author-1', full_name: 'Author Admin' },
        { id: 'coauthor-2', full_name: 'Coauthor Finance' },
        { id: 'u-fin', full_name: 'Finance Three' },
      ];
      routeRead.get.mockResolvedValue({
        routeKind: 'named',
        approvers: [{ id: 'u-fin', name: 'Finance Three', role: 'Finance' }],
      });
      renderInvoice({ ...nativeDraft, author_user_id: 'author-1', author_user_ids: ['author-1', 'coauthor-2'] });
      const waiting = await screen.findByTestId('invoice-waiting-for');
      await waitFor(() => expect(waiting).toHaveTextContent('Finance Three, Finance'));
      // The same directory names the author in "Raised by", so absence inside the note is a real exclusion.
      expect(within(screen.getByTestId('record-header')).getByText('Author Admin')).toBeInTheDocument();
      expect(waiting).not.toHaveTextContent('Author Admin');
      expect(waiting).not.toHaveTextContent('Coauthor Finance');
    });

    it('shows the key facts beside the held line and no hidden-figure line for this role', async () => {
      routeRead.get.mockResolvedValue({ routeKind: 'named', approvers: [{ id: 'u-fin', name: 'Finance Three', role: 'Finance' }] });
      renderInvoice(nativeDraft);
      const header = screen.getByTestId('record-header');
      expect(within(header).getByText('Invoice total')).toBeVisible();
      expect(within(header).getByText('Project')).toBeVisible();
      expect(within(header).getByText('Invoice date')).toBeVisible();
      await waitFor(() => expect(within(header).getByTestId('invoice-waiting-for')).toHaveTextContent('Held by Finance Three, Finance. Next: approve it.'));
      expect(within(header).queryByTestId('record-header-hidden-line')).toBeNull();
    });

    it('shows no waiting line — and issues no read — on external ERP draft invoices', () => {
      const erpDraft: SalesInvoiceRow = { ...target, pmo_native: false, status: 'Draft', si_number: null };
      renderInvoice(erpDraft);
      expect(screen.queryByTestId('invoice-waiting-for')).toBeNull();
      expect(routeRead.get).not.toHaveBeenCalled();
    });

    it('shows no waiting line — and issues no read — on non-draft native PMO invoices (Unpaid, Paid, Cancelled)', () => {
      for (const nonDraftStatus of ['Unpaid', 'Paid', 'Cancelled'] as const) {
        cleanup();
        renderInvoice({ ...target, pmo_native: true, status: nonDraftStatus });
        expect(screen.queryByTestId('invoice-waiting-for')).toBeNull();
      }
      expect(routeRead.get).not.toHaveBeenCalled();
    });

    it('keeps the held line in place, as a loading state, while the route is still loading', async () => {
      routeRead.get.mockImplementation(() => new Promise(() => {}));
      renderInvoice(nativeDraft);
      const waiting = await screen.findByTestId('invoice-waiting-for');
      expect(within(waiting).getByRole('status', { name: 'Loading holder' })).toBeInTheDocument();
    });

    it('offers a retry on a failed route read and never shows a stale empty or invented names', async () => {
      routeRead.get.mockRejectedValue(new Error('boom'));
      renderInvoice(nativeDraft);
      const waiting = await screen.findByTestId('invoice-waiting-for');
      await waitFor(() => expect(waiting).toHaveTextContent('Could not load who holds this record.'));
      expect(waiting).not.toHaveTextContent(/No other Finance|no recorded author/);
      const retry = within(waiting).getByRole('button', { name: 'Retry' });
      fireEvent.click(retry);
      await waitFor(() => expect(routeRead.get.mock.calls.length).toBeGreaterThan(1));
    });

    it('speaks a proven empty route and a missing-author route as the distinct facts they are', async () => {
      routeRead.get.mockResolvedValue({ routeKind: 'nobody', approvers: [] });
      renderInvoice(nativeDraft);
      const nobody = await screen.findByTestId('invoice-waiting-for');
      await waitFor(() => expect(nobody).toHaveTextContent('No other Finance or Admin can approve this invoice right now.'));

      cleanup();
      routeRead.get.mockResolvedValue({ routeKind: 'missing_author', approvers: [] });
      renderInvoice(nativeDraft);
      const missing = await screen.findByTestId('invoice-waiting-for');
      await waitFor(() => expect(missing).toHaveTextContent('This invoice has no recorded author, so it cannot be approved yet.'));
    });

    it('shows no note at all for the non-leaking unavailable shape', async () => {
      routeRead.get.mockResolvedValue({ routeKind: 'unavailable', approvers: [] });
      renderInvoice(nativeDraft);
      await waitFor(() => expect(routeRead.get).toHaveBeenCalled());
      await waitFor(() => expect(screen.queryByTestId('invoice-waiting-for')).toBeNull());
    });
  });
});


it('renders the invoice inside the record template', () => {
  render(
    <FinanceI18nTestProvider>
      <MemoryRouter>
        <SalesInvoiceDetail
          viewTarget={target}
          projectName="Northwind Build"
          isPending={false}
          isError={false}
          data={[target]}
          organizationToday="2026-10-16"
          onBack={vi.fn()}
          refetch={vi.fn()}
          recordPrimaryAction={null}
          invoiceDisplayLabel={() => 'SI-2026-0001'}
          may={(() => false) as never}
          pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never}
          dialogs={null}
        />
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );
  const shell = screen.getByTestId('record-shell');
  expect(shell).toContainElement(screen.getByTestId('record-header'));
  expect(within(shell).queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
});

it('docks the resolved invoice decision on a phone and keeps PDF download in the header menu', async () => {
  const previous = window.matchMedia;
  window.matchMedia = ((media: string) => ({ media, matches: false, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })) as typeof window.matchMedia;
  const download = vi.fn();
  try {
    render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={target} projectName="Northwind Build" isPending={false} isError={false} data={[target]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()}
      recordPrimaryAction={{ key: 'recordDelivery', label: 'Record delivery', onClick: vi.fn() }} invoiceDisplayLabel={() => 'SI-2026-0001'} may={(() => true) as never} pdfDownload={{ download, inFlightIds: new Set<string>() } as never} dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
    expect(within(screen.getByTestId('record-mobile-primary')).getByRole('button', { name: 'Record delivery' })).toBeVisible();
    const header = within(screen.getByTestId('record-header'));
    fireEvent.click(header.getByRole('button', { name: /more actions/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Download approved PDF' }));
    expect(download).toHaveBeenCalledWith(target);
    expect(header.getByText('Customer PO')).toBeVisible();
  } finally { window.matchMedia = previous; }
});

it('keeps the pending decision slot and disables a PDF already being prepared', async () => {
  const download = vi.fn();
  render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={target} isPending={false} isError={false} data={[target]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()}
    recordPrimaryAction={{ pending: true }} invoiceDisplayLabel={() => 'SI-2026-0001'} may={mayDownload} pdfDownload={{ download, inFlightIds: new Set(['invoice-1']) } as never} dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
  expect(screen.getByTestId('record-action-pending')).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  expect(await screen.findByRole('menuitem', { name: 'Preparing PDF…' })).toHaveAttribute('aria-disabled', 'true');
  expect(download).not.toHaveBeenCalled();
});

it('does not offer a PDF when the viewer lacks download permission', () => {
  render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={target} isPending={false} isError={false} data={[target]} organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()}
    recordPrimaryAction={null} invoiceDisplayLabel={() => 'SI-2026-0001'} may={(() => false) as never} pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never} dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
  expect(within(screen.getByTestId('record-header')).queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
});

describe('#3852 the invoice names who holds it beside its next step', () => {
  const line = (over: Partial<typeof target>, primary: unknown = null) => {
    const invoice = { ...target, ...over };
    render(<FinanceI18nTestProvider><MemoryRouter><SalesInvoiceDetail viewTarget={invoice} projectName="Northwind Build" isPending={false} isError={false} data={[invoice]}
      organizationToday="2026-10-16" onBack={vi.fn()} refetch={vi.fn()} recordPrimaryAction={primary as never} invoiceDisplayLabel={() => 'SI-2026-0001'} may={(() => false) as never}
      pdfDownload={{ download: vi.fn(), inFlightIds: new Set<string>() } as never} dialogs={null} /></MemoryRouter></FinanceI18nTestProvider>);
    return screen.getByTestId('invoice-holder');
  };
  it('an approved PMO invoice waits for Finance to record the delivery', () => {
    expect(line({ pmo_native: true, erp_docstatus: null, status: 'Unpaid', received_date: null })).toHaveTextContent('Held by Finance. Next: record the delivery to the client.');
  });
  it('a delivered invoice waits for Finance to record the payment', () => {
    expect(line({ status: 'Unpaid', received_date: '2026-10-10' })).toHaveTextContent('Held by Finance. Next: wait for payment. Received by client');
  });
  it('a paid invoice is held by no one and names no next step', () => {
    expect(line({ status: 'Paid', received_date: null })).toHaveTextContent('Held by no one. No next step.');
  });
});
