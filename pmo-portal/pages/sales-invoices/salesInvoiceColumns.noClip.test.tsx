/** Receivables list: the client name, the invoice code and a long status wrap whole; nothing is clipped. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { salesInvoiceColumns } from './salesInvoiceColumns';

afterEach(cleanup);
const row = {
  id: 'si-1', org_id: 'o', project_id: null, customer_id: 'c', customer_name: 'Meridian Steel Fabrication International', si_number: 'DEMO-SI-240-0001-LONG',
  invoice_date: '2026-11-01', amount: 120, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 0, erp_outstanding_amount: null, status: 'Unpaid', erp_docstatus: 1, pmo_native: false,
} as SalesInvoiceRow;

function renderCell(key: string) {
  const t = ((_: string, d?: string) => d ?? _) as never;
  const { displayColumns } = salesInvoiceColumns({
    t, all: [row], embedded: true, native: false, location: { pathname: '/', search: '', hash: '', state: null, key: 'k' }, orgCurrency: 'IDR', sharedTaxBasis: null,
    projectOptionsById: new Map(), projectsById: new Map(), profilesById: new Map(),
    invoiceStatus: () => ({ variant: 'overdue' as never, partlySettled: false, label: '114 days overdue · Partly paid 8 of 10' }),
  });
  const column = displayColumns.find((c) => c.key === key)!;
  return render(<MemoryRouter><FinanceI18nTestProvider>{column.cell(row)}</FinanceI18nTestProvider></MemoryRouter>);
}

describe('receivables list cells hold their text whole', () => {
  it('lets the client name wrap instead of clipping', () => {
    renderCell('client');
    expect(screen.getByText('Meridian Steel Fabrication International').className).toContain('whitespace-normal');
  });
  it('lets the invoice code wrap instead of clipping', () => {
    renderCell('si_number');
    const code = screen.getByText('DEMO-SI-240-0001-LONG');
    expect(code.className).toContain('whitespace-normal');
    expect(code.className).not.toContain('truncate');
  });
  it('lets a long status pill wrap, never clip', () => {
    renderCell('status');
    const pill = screen.getByText('114 days overdue · Partly paid 8 of 10').closest('[class*="min-h-5"]');
    expect(pill?.className).not.toContain('whitespace-nowrap');
    expect(screen.getByText('114 days overdue · Partly paid 8 of 10').className).toContain('break-words');
  });
});
