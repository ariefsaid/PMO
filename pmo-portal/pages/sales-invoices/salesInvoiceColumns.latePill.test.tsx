/** Receivables list: a late invoice shows its own state name plus a separate red "Terlambat N hari" pill. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { createInvoiceStatus } from './salesInvoiceStatus';
import { salesInvoiceColumns } from './salesInvoiceColumns';

afterEach(cleanup);
const t = financeTestI18n.getFixedT('id') as never;
const base = {
  id: 'si-1', org_id: 'o', project_id: null, customer_id: 'c', customer_name: 'PT Contoh', si_number: 'INV-1',
  invoice_date: '2026-11-01', erp_due_date: '2026-12-01', amount: 100, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 0,
  erp_outstanding_amount: 100, status: 'Unpaid', erp_docstatus: 1, pmo_native: false,
} as SalesInvoiceRow;

function statusCell(row: SalesInvoiceRow) {
  const invoiceStatus = createInvoiceStatus({
    t, canApproveDraft: () => true, receiptAwaitingOdooForInvoice: () => false, odoo: false, odooOffline: false,
    organizationToday: '2026-12-19', odooCommandsData: [],
  });
  const { displayColumns } = salesInvoiceColumns({
    t, all: [row], embedded: true, native: false, location: { pathname: '/', search: '', hash: '', state: null, key: 'k' }, orgCurrency: 'IDR', sharedTaxBasis: null,
    projectOptionsById: new Map(), projectsById: new Map(), profilesById: new Map(), invoiceStatus,
  });
  render(<MemoryRouter><FinanceI18nTestProvider>{displayColumns.find((c) => c.key === 'status')!.cell(row)}</FinanceI18nTestProvider></MemoryRouter>);
}

describe('late invoice: the state and the age are two pills', () => {
  it('an unpaid late invoice keeps "Belum dibayar" and adds a red "Terlambat 18 hari"', () => {
    statusCell(base);
    const state = screen.getByText('Belum dibayar').parentElement!;
    const late = screen.getByText('Terlambat 18 hari').parentElement!;
    expect(state).not.toBe(late);
    expect(state.className).not.toContain('danger');
    expect(late.className).toContain('text-hl-badge-danger-ink');
  });

  it('a partly paid late invoice keeps "Dibayar sebagian" in grey and adds the red age pill', () => {
    statusCell({ ...base, erp_outstanding_amount: 40 });
    expect(screen.getByText('Dibayar sebagian').parentElement!.className).not.toContain('danger');
    expect(screen.getByText('Terlambat 18 hari').parentElement!.className).toContain('text-hl-badge-danger-ink');
  });

  it('an invoice that is not late shows one pill only', () => {
    statusCell({ ...base, erp_due_date: '2027-01-01' });
    expect(screen.getByText('Belum dibayar')).toBeInTheDocument();
    expect(screen.queryByText(/Terlambat/)).toBeNull();
  });
});
