import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { ErpPurchaseRow } from '@/src/lib/repositories/erpPurchases';
import { buildFinancePosition } from '@/src/lib/finance/financePosition';
import { withLinkedSupplierInvoices } from '@/src/lib/finance/payablesPosition';
import { useSupplierUnpaid } from './financeData';

const state = vi.hoisted(() => ({ documents: [] as unknown[] }));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: state.documents, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useFinancePosition', () => ({ useFinancePosition: () => { throw new Error('home must reuse its purchase rows'); } }));

describe('S14 home supplier figures', () => {
  it('keeps the PMO fallback while the shared rows are unresolved', () => {
    state.documents = [];
    const { result } = renderHook(() => useSupplierUnpaid(false, undefined));
    expect(result.current({ id: 'known', procurement_invoices: [{ amount: 12 }], payments: [] } as unknown as ProcurementWithRefs)).toBe(12);
    expect(result.current({ id: 'unknown', procurement_invoices: [], payments: [] } as unknown as ProcurementWithRefs)).toBeNull();
  });
  for (const hidden of [false, true]) {
    it(`matches the old full-list figures, including linked ERP and unknown balances (prices hidden: ${hidden})`, () => {
      const amount = (value: number) => hidden ? null : value;
      const rows = [
        { id: 'native', status: 'Vendor Invoiced', currency: 'USD', procurement_invoices: [{ amount: amount(100), invoice_date: '2026-01-01' }, { amount: amount(900), voided_at: '2026-02-01' }], payments: [{ amount: amount(25), status: 'Paid' }, { amount: amount(50), status: 'Draft' }] },
        { id: 'linked', status: 'Vendor Invoiced', currency: 'EUR', procurement_invoices: [], payments: [] },
        { id: 'mixed', status: 'Vendor Invoiced', currency: 'USD', procurement_invoices: [{ amount: amount(60) }], payments: [] },
        { id: 'unknown', status: 'Vendor Invoiced', currency: 'USD', procurement_invoices: [{ amount: null }], payments: [] },
        { id: 'zero', status: 'Vendor Invoiced', currency: 'USD', procurement_invoices: [{ amount: amount(20) }], payments: [{ amount: amount(20), status: 'Paid' }] },
        { id: 'paid', status: 'Paid', currency: 'USD' },
      ] as ProcurementWithRefs[];
      state.documents = [
        { procurementId: 'linked', doctype: 'Purchase Invoice', grandTotal: amount(200), outstanding: amount(120), currency: 'EUR' },
        { procurementId: 'mixed', doctype: 'Purchase Invoice', grandTotal: amount(30), outstanding: amount(10), currency: 'USD' },
      ];
      const old = withLinkedSupplierInvoices(buildFinancePosition({ invoices: [], payments: [], procurements: rows, today: '2026-11-30', canApproveDraft: () => false }), state.documents as ErpPurchaseRow[]);
      const homeRows = rows.filter((row) => row.status === 'Vendor Invoiced').map(({ id, title, status, currency, vendor, procurement_invoices, payments }) => ({
        id, title, status, currency, vendor, procurement_invoices, payments,
      } as ProcurementWithRefs));
      const { result } = renderHook(() => useSupplierUnpaid(true, homeRows));
      for (const row of homeRows) {
        const expected = old.payables.find((entry) => entry.procurement.id === row.id)!.amount;
        expect(result.current(row)).toBe(expected === null ? null : expected / 100);
      }
      expect(result.current(homeRows[0])).toBe(hidden ? null : 75);
      expect(result.current(homeRows[1])).toBe(hidden ? null : 120);
      expect(result.current(homeRows[2])).toBe(hidden ? null : 90);
      expect(result.current(homeRows[3])).toBeNull();
      expect(result.current(homeRows[4])).toBe(hidden ? null : 0);
    });
  }
  it('#2191: gives a linked invoice in another currency per currency, in cents, not as a figure in the purchase currency', () => {
    const row = { id: 'drifted', status: 'Vendor Invoiced', currency: 'USD', procurement_invoices: [], payments: [] } as unknown as ProcurementWithRefs;
    state.documents = [{ procurementId: 'drifted', doctype: 'Purchase Invoice', grandTotal: 200, outstanding: 120, currency: 'EUR' }];
    const { result } = renderHook(() => useSupplierUnpaid(true, [row]));
    expect(result.current(row)).toEqual({ EUR: 12_000 });
  });
});
