import { describe, expect, it } from 'vitest';
import { createInvoiceReceiptGate } from './salesInvoiceStatus';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';

const invoice = { id: 'si-1', status: 'Unpaid', erp_modified: null, odoo_matched_payment_refs: null } as unknown as SalesInvoiceRow;
const receipt = (over: Record<string, unknown>) => ({
  id: 'rc-1', sales_invoice_id: null, allocation_details: null, push_command_state: 'pending', push_command_created_at: '2026-11-01T00:00:00Z',
  push_command_external_record_id: null, push_command_matched_payment_refs: null, ...over,
}) as unknown as IncomingPaymentRow;

describe('W13 which receipts mark an invoice as waiting for Odoo', () => {
  it('a receipt that only points at the invoice (no live allocation) still gives the mark', () => {
    // The invoice-filtered receipts read leaves this receipt out when it is a PMO receipt (see revenue.lists.test.ts),
    // so the record page cannot narrow the parent's receipts read to the one invoice without losing this mark.
    expect(createInvoiceReceiptGate([receipt({ sales_invoice_id: 'si-1', pmo_native: true })])(invoice)).toBe(true);
  });
  it('a receipt for another invoice gives no mark', () => {
    expect(createInvoiceReceiptGate([receipt({ sales_invoice_id: 'si-2' })])(invoice)).toBe(false);
  });
});
