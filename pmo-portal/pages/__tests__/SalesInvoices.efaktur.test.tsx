import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider, useEffectiveRole } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { formatDateOnly } from '@/src/lib/format';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';
import { axe } from 'jest-axe';
import en from '../../public/locales/en/finance.json';
import id from '../../public/locales/id/finance.json';
import sameAsEnglish from '../../../scripts/i18n-same-as-english-allowlist.json';

const h = vi.hoisted(() => ({
  // One array for every render, as the real hook's query data is: a fresh one reloads the customer picker mid-click.
  customerOptions: [],
  invoices: [] as SalesInvoiceRow[],
  projectOptions: [{ value: 'project-1', label: 'Project North', contractualName: 'Project North' }],
  projectOptionsPending: false,
  projectOptionsError: false,
  setEfaktur: vi.fn().mockResolvedValue(undefined),
  ownership: [] as { domain: string; externalTier: string }[],
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useAssignInvoiceProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSalesInvoices: () => ({ data: h.invoices, isPending: false, isError: false, refetch: vi.fn() }),
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false }),
  useRevenueMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    setReceivedDate: { mutateAsync: vi.fn(), isPending: false },
    setEfaktur: { mutateAsync: h.setEfaktur, isPending: false },
    submitInvoice: { mutateAsync: vi.fn(), isPending: false },
    cancelInvoice: { mutateAsync: vi.fn(), isPending: false },
    pendingPush: { status: 'idle', lastError: null, lastPushAt: null },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-test', org_id: 'org-test' } }) }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: h.ownership, isError: false }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useInvoiceProjectOptions: () => ({ data: h.projectOptions, isPending: h.projectOptionsPending, isError: h.projectOptionsError }),
  useClientCompanyOptions: () => ({ data: h.customerOptions }),
}));
type Analytics = typeof import('@/src/lib/analytics');
vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackFilterApplied: vi.fn<Analytics['trackFilterApplied']>(),
  trackSaveFailed: vi.fn<Analytics['trackSaveFailed']>(),
} satisfies Analytics));

import SalesInvoices from '../SalesInvoices';

const invoice = (id: string, status: SalesInvoiceRow['status'], number: string | null, date: string | null): SalesInvoiceRow => ({
  id, org_id: 'org-test', project_id: null, erp_project: null, billing_kind: 'contract', customer_id: null, customer_name: 'Customer',
  si_number: `SI-${id}`, reference_number: null, invoice_date: '2026-10-01', amount: 100,
  currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 11, erp_outstanding_amount: 100,
  status, erp_docstatus: status === 'Cancelled' ? 2 : 1, erp_modified: null, erp_amended_from: null,
  erp_cancelled_at: status === 'Cancelled' ? '2026-10-01T00:00:00Z' : null,
  created_at: '2026-10-01T00:00:00Z', author_user_id: null, author_user_ids: [],
  erp_payment_terms_days: null, erp_due_date: null, received_date: null,
  efaktur_number: number, efaktur_date: date,
});

/** `siNumber`'s cell under the column headed `header`. */
function cellOf(siNumber: string, header: string): HTMLElement {
  const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
  const col = headers.indexOf(header);
  expect(col).toBeGreaterThanOrEqual(0);
  const row = screen.getByText(siNumber).closest('tr');
  if (!row) throw new Error(`no table row for ${siNumber}`);
  return within(row).getAllByRole('cell')[col];
}

function renderAs(role: Role) {
  return render(
    // The page's PDF hook (#912) reads the query cache — give it the standard provider.
    <FinanceI18nTestProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ImpersonationProvider realRole={role}>
          <MemoryRouter><ToastProvider><SalesInvoices /></ToastProvider></MemoryRouter>
        </ImpersonationProvider>
      </QueryClientProvider>
    </FinanceI18nTestProvider>,
  );
}

beforeEach(async () => {
  await financeTestI18nReady;
  await financeTestI18n.changeLanguage('en');
  h.invoices = [invoice('one', 'Submitted', '010.001-26.12345678', '2026-09-28'), invoice('two', 'Draft', null, null)];
  h.projectOptions = [{ value: 'project-1', label: 'Project North', contractualName: 'Project North' }];
  h.projectOptionsPending = false;
  h.projectOptionsError = false;
  h.ownership = [];
  h.setEfaktur.mockReset().mockResolvedValue(undefined);
});

describe('SalesInvoices e-Faktur details', () => {
  it('UXS-042 formats invoice amount and outstanding in tabular UI numerals, not the identifier typeface', () => {
    renderAs('Finance');
    for (const header of ['Amount', 'Outstanding']) {
      const money = within(cellOf('SI-one', header)).getByText(/IDR/, { selector: 'span.tabular' });
      expect(money).toHaveClass('tabular');
      expect(money).not.toHaveClass('font-mono');
    }
  });

  it('AC-EFK-004 shows number + date in ONE e-Faktur cell after Due Date, and an honest dash when empty', () => {
    renderAs('Finance');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    // one merged column (a second one pushed the row ⋯ trigger out of the 1440 view), placed after Due Date
    expect(headers).not.toContain('e-Faktur number');
    expect(headers).not.toContain('e-Faktur date');
    expect(headers.indexOf('e-Faktur')).toBe(headers.indexOf('Due Date') + 1);

    const cell = cellOf('SI-one', 'e-Faktur');
    within(cell).getByText('010.001-26.12345678');
    // the e-Faktur date is its own fact (not the 2026-10-01 invoice date), as a muted second line
    const date = within(cell).getByText(formatDateOnly('2026-09-28'));
    expect(date).toHaveClass('text-muted-foreground');
    expect(cellOf('SI-two', 'e-Faktur').textContent?.trim()).toBe('—');
  });

  it('AC-EFK-004 FIN-S3 offers Record e-Faktur to Finance/Admin on issued invoices only (not Draft), never PM/Executive', async () => {
    h.invoices = [invoice('draft', 'Draft', null, null), invoice('issued', 'Submitted', null, null), invoice('paid', 'Paid', null, null)];
    for (const role of ['Finance', 'Admin'] as const) {
      const { unmount } = renderAs(role);
      for (const id of ['draft', 'issued', 'paid']) {
        const row = screen.getByText(`SI-${id}`).closest('tr');
        if (!row) throw new Error(`no table row for SI-${id}`);
        fireEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
        if (id === 'draft') expect(screen.queryByRole('menuitem', { name: 'Record e-Faktur' })).not.toBeInTheDocument();
        else expect(screen.getByRole('menuitem', { name: 'Record e-Faktur' })).toBeInTheDocument();
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
        await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
      }
      unmount();
    }
    renderAs('Project Manager');
    expect(screen.getAllByRole('button', { name: 'Row actions' })).toHaveLength(3);
    await fireEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);
    expect(screen.getByRole('menuitem', { name: 'View invoice' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it.each(['en', 'id'] as const)('AC-UXT-006 keeps sales e-Faktur identities human across project lookup states in %s', async (locale) => {
    await financeTestI18n.changeLanguage(locale);
    const copy = locale === 'en'
      ? {
          issued: 'Issued sales invoice number: SI-issued', draft: 'Draft invoice', project: 'Project: Project North',
          pending: 'Project: Project details loading', unavailable: 'Project: Project details unavailable',
          notRecorded: 'Project: Project not recorded', customer: 'Customer: Acme customer', customerResolved: 'Customer: Customer', customerMissing: 'Customer: Customer not recorded',
          instruction: 'Copy the number from the issued e-Faktur document.',
        }
      : {
          issued: 'Nomor invoice penjualan terbit: SI-issued', draft: 'Draf invoice', project: 'Proyek: Project North',
          pending: 'Proyek: Detail proyek sedang dimuat', unavailable: 'Proyek: Detail proyek tidak tersedia',
          notRecorded: 'Proyek: Proyek belum dicatat', customer: 'Klien: Acme customer', customerResolved: 'Klien: Customer', customerMissing: 'Klien: Klien belum dicatat',
          instruction: 'Salin nomor dari dokumen e-Faktur yang diterbitkan.',
        };
    const scenarios = [
      {
        row: { ...invoice('f29c4a00-3929-4c13-a470-6d2aa43ae001', 'Submitted', '010.001-26.12345678', '2026-09-28'), si_number: 'SI-issued' },
        options: [{ value: 'project-1', label: 'Project North', contractualName: 'Project North' }], pending: false, error: false, expected: [copy.issued],
      },
      {
        row: { ...invoice('resolved', 'Unpaid', null, null), si_number: null, project_id: 'project-1' },
        options: [{ value: 'project-1', label: 'Project North', contractualName: 'Project North' }], pending: false, error: false, expected: [copy.draft, copy.project, copy.customerResolved],
      },
      {
        row: { ...invoice('pending-project', 'Unpaid', null, null), si_number: null, project_id: 'project-pending' },
        options: [], pending: true, error: false, expected: [copy.draft, copy.pending],
      },
      {
        row: { ...invoice('missing-project', 'Unpaid', null, null), si_number: null, project_id: 'project-missing', customer_name: 'Acme customer' },
        options: [], pending: false, error: false, expected: [copy.draft, copy.unavailable, copy.customer],
      },
      {
        row: { ...invoice('no-context', 'Unpaid', null, null), si_number: null, project_id: null, customer_name: null },
        options: [], pending: false, error: false, expected: [copy.draft, copy.notRecorded, copy.customerMissing],
      },
    ];

    for (const scenario of scenarios) {
      h.invoices = [scenario.row];
      h.projectOptions = scenario.options;
      h.projectOptionsPending = scenario.pending;
      h.projectOptionsError = scenario.error;
      const rendered = renderAs('Finance');
      const action = screen.getAllByRole('button').find((button) => button.getAttribute('aria-haspopup') === 'menu' && button.closest('tr'));
      if (!action) throw new Error('No sales invoice row action');
      fireEvent.click(action);
      fireEvent.click(screen.getByRole('menuitem', { name: financeTestI18n.t('efaktur.record') }));
      const dialog = screen.getByRole('dialog');
      for (const text of scenario.expected) expect(dialog).toHaveTextContent(text);
      expect(dialog).not.toHaveTextContent(copy.instruction);
      expect(dialog).not.toHaveTextContent(scenario.row.id);
      rendered.unmount();
    }
  });

  it('AC-EFK-004 does not offer e-Faktur editing on cancelled invoices', () => {
    h.invoices = [invoice('cancelled', 'Cancelled', '010-01', '2026-10-01')];
    renderAs('Finance');
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    expect(screen.getByRole('menuitem', { name: 'View invoice' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Record e-Faktur' })).not.toBeInTheDocument();
  });

  it('AC-EFK-004 saves trimmed values through setEfaktur and keeps a classified failure in the open dialog', async () => {
    renderAs('Finance');
    fireEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Record e-Faktur' }));
    fireEvent.change(screen.getByLabelText('e-Faktur number'), { target: { value: ' 010.001-26.12345678 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.setEfaktur).toHaveBeenCalledWith({
      siId: 'one', efakturNumber: '010.001-26.12345678', efakturDate: '2026-09-28',
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    h.setEfaktur.mockRejectedValueOnce(Object.assign(new Error('save refused'), { code: '42501' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Record e-Faktur' }));
    fireEvent.change(screen.getByLabelText('e-Faktur number'), { target: { value: '010.001-26.12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert', { name: 'Save failed' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('AC-OCI-081 an issued invoice with no VAT offers no e-Faktur control', () => {
    h.invoices = [{ ...invoice('novat', 'Submitted', null, null), tax_amount: 0, project_subject_to_vat: false }];
    renderAs('Finance');
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Record e-Faktur' })).not.toBeInTheDocument();
  });

  it('AC-OCI-081 a zero-rated invoice on a VAT-subject project still offers the e-Faktur control', () => {
    h.invoices = [{ ...invoice('zero', 'Submitted', null, null), tax_amount: 0, project_subject_to_vat: true }];
    renderAs('Finance');
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    expect(screen.getByRole('menuitem', { name: 'Record e-Faktur' })).toBeInTheDocument();
  });

  describe('Odoo tier', () => {
    const odooInvoice = (id: string, status: SalesInvoiceRow['status'], taxAmount: number): SalesInvoiceRow =>
      ({ ...invoice(id, status, null, null), tax_amount: taxAmount, tax_treatment: 'exclusive' });
    beforeEach(() => { h.ownership = [{ domain: 'revenue', externalTier: 'odoo' }]; });

    it('AC-OCI-081 a numbered VAT-bearing invoice accepts an e-Faktur number and date together', async () => {
      h.invoices = [odooInvoice('vat', 'Submitted', 11)];
      renderAs('Finance');
      fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Record e-Faktur' }));
      fireEvent.change(screen.getByLabelText('e-Faktur number'), { target: { value: '010.001-26.12345678' } });
      fireEvent.change(screen.getByLabelText('e-Faktur date'), { target: { value: '2026-09-28' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(h.setEfaktur).toHaveBeenCalledWith({
        siId: 'vat', efakturNumber: '010.001-26.12345678', efakturDate: '2026-09-28',
      }));
    });

    it('AC-OCI-081 an Odoo-tier issued invoice with no VAT offers no e-Faktur control', () => {
      h.invoices = [{ ...odooInvoice('novat', 'Submitted', 0), project_subject_to_vat: false }];
      renderAs('Finance');
      fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
      expect(screen.queryByRole('menuitem', { name: 'Record e-Faktur' })).not.toBeInTheDocument();
    });

    it('AC-OCI-081 an unnumbered (draft) invoice offers no e-Faktur control', () => {
      h.invoices = [odooInvoice('draft', 'Draft', 11)];
      renderAs('Finance');
      fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
      expect(screen.queryByRole('menuitem', { name: 'Record e-Faktur' })).not.toBeInTheDocument();
    });

    describe('AC-OCI-092 role gating, i18n parity and a11y', () => {
      const ViewAs: React.FC<{ role: Role }> = ({ role }) => {
        const { viewAs } = useEffectiveRole();
        return <button onClick={() => viewAs(role)}>View as {role}</button>;
      };
      const menuLabels = () => {
        const trigger = screen.queryByRole('button', { name: 'Row actions' });
        if (!trigger) return []; // no row action is allowed for this role
        fireEvent.click(trigger);
        return screen.getAllByRole('menuitem').map((item) => item.textContent);
      };

      it.each([['Admin', true], ['Finance', true], ['Project Manager', false], ['Executive', false], ['Engineer', false]] as const)(
        'AC-OCI-092 %s sees the Odoo-tier e-Faktur control: %s', (role, allowed) => {
          h.invoices = [odooInvoice('vat', 'Submitted', 11)];
          renderAs(role);
          expect(menuLabels().includes('Record e-Faktur')).toBe(allowed);
        });

      it('AC-OCI-092 an impersonating Admin keeps the real role\'s controls, never the viewed role\'s', () => {
        h.invoices = [odooInvoice('vat', 'Submitted', 11)];
        render(
          <FinanceI18nTestProvider>
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
              <ImpersonationProvider realRole="Admin" demoEligibility="eligible">
                <MemoryRouter><ToastProvider><ViewAs role="Engineer" /><SalesInvoices /></ToastProvider></MemoryRouter>
              </ImpersonationProvider>
            </QueryClientProvider>
          </FinanceI18nTestProvider>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'View as Engineer' }));
        expect(menuLabels()).toContain('Record e-Faktur');
      });

      it('AC-OCI-092 every Odoo string in the finance namespace exists in en and id, translated', () => {
        const flat = (o: Record<string, unknown>, prefix = ''): [string, unknown][] =>
          Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v as Record<string, unknown>, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
        const enOdoo = flat(en).filter(([k]) => /odoo/i.test(k));
        const idFlat = new Map(flat(id));
        expect(enOdoo.length).toBeGreaterThan(0);
        // One list: the terms Indonesian uses as written ("Total") are the catalogue gate's allowlist.
        const sameInBoth = new Set(sameAsEnglish.values.map((entry) => entry.value));
        for (const [key, value] of enOdoo) {
          expect(idFlat.has(key), `id is missing ${key}`).toBe(true);
          if (sameInBoth.has(String(value))) continue;
          expect(idFlat.get(key), `id ${key} is untranslated`).not.toBe(value);
        }
      });

      it('AC-OCI-092 the Odoo-tier invoice list has no axe violations', async () => {
        h.invoices = [odooInvoice('vat', 'Submitted', 11)];
        const { container } = renderAs('Finance');
        expect((await axe(container)).violations).toEqual([]);
      });
    });
  });
});
