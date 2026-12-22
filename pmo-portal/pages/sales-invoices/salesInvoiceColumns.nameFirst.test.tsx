/** Receivables invoice list: the client name leads, the invoice code follows in its own column. */
import { describe, expect, it } from 'vitest';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { salesInvoiceColumns } from './salesInvoiceColumns';

const row = {
  id: 'si-1', org_id: 'o', project_id: null, customer_id: 'c', customer_name: 'Meridian Steel', si_number: 'INV-1',
  invoice_date: '2026-11-01', amount: 120, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 0, erp_outstanding_amount: null, status: 'Unpaid', erp_docstatus: 1, pmo_native: false,
} as SalesInvoiceRow;

describe('receivables invoice columns', () => {
  it('lead with the client and keep the invoice code second', () => {
    const t = ((_: string, d?: string) => d ?? _) as never;
    const { displayColumns } = salesInvoiceColumns({
      t, all: [row], embedded: true, native: false, location: { pathname: '/', search: '', hash: '', state: null, key: 'k' }, orgCurrency: 'IDR', sharedTaxBasis: null,
      projectOptionsById: new Map(), projectsById: new Map(), profilesById: new Map(),
      invoiceStatus: () => ({ variant: 'neutral' as never, partlySettled: false, label: 'Unpaid' }),
    });
    expect(displayColumns.slice(0, 2).map((c) => c.key)).toEqual(['client', 'si_number']);
  });
});
