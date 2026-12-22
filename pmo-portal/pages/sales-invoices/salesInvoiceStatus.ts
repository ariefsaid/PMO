import type { TFunction } from 'i18next';
import type { StatusVariant } from '@/src/components/blocks/StatusPill';
import { invoiceReceiptAwaitingOdoo } from '@/src/lib/adapterSeam/odoo/revenue/status';
import { clientInvoiceOverdueDays } from '@/src/lib/repositories/revenueDisplay';
import { statusLabel, statusVariantOf, type StatusState } from '@/src/lib/status/statusMap';
import { invoiceGross, isPartlyPaid } from '@/src/lib/revenue/nativeInvoice';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { odooOutcome as deriveOdooOutcome } from '@/src/lib/procurement/odooOutcome';

/** One shared Odoo command row (outbox) for the invoice status derivation. */
export interface OdooCommandRow {
  kind: string;
  recordId: string;
  state?: string | null;
  updatedAt?: string | null;
  lastError?: string | null;
}

/**
 * Whether THIS invoice has a receipt whose Odoo push is still pending (#1825 family). The receipt's
 * own Odoo reference appearing in the invoice read-back clears the flag; the wall-clock comparison
 * inside is only the fallback for commands without that evidence.
 */
export function createInvoiceReceiptGate(paymentRows: IncomingPaymentRow[]) {
  // #2103: one index per payment read. The gate runs per row (status cell, export, cards), so scanning
  // every payment and every allocation inside it per invoice was O(invoices x payments).
  const paymentsByInvoiceId = new Map<string, IncomingPaymentRow[]>();
  const add = (invoiceId: string | null | undefined, payment: IncomingPaymentRow) => {
    if (!invoiceId) return;
    const bucket = paymentsByInvoiceId.get(invoiceId);
    if (!bucket) paymentsByInvoiceId.set(invoiceId, [payment]);
    else if (bucket[bucket.length - 1] !== payment) bucket.push(payment);
  };
  for (const payment of paymentRows) {
    add(payment.sales_invoice_id, payment);
    for (const allocation of payment.allocation_details ?? []) add(allocation.invoice_id, payment);
  }
  return (inv: SalesInvoiceRow) => (paymentsByInvoiceId.get(inv.id) ?? []).some((payment) =>
    invoiceReceiptAwaitingOdoo({
      invoiceStatus: inv.status,
      invoiceErpModified: inv.erp_modified,
      receiptCommandState: payment.push_command_state,
      receiptCommandCreatedAt: payment.push_command_created_at,
      invoiceMatchedPaymentRefs: inv.odoo_matched_payment_refs,
      receiptCommandExternalRef: payment.push_command_external_record_id,
      receiptCommandRecordedReadBack: (payment.push_command_matched_payment_refs?.length ?? 0) > 0,
    }),
  );
}

export interface InvoiceStatusDeps {
  t: TFunction;
  canApproveDraft: (inv: SalesInvoiceRow) => boolean;
  receiptAwaitingOdooForInvoice: (inv: SalesInvoiceRow) => boolean;
  odoo: boolean;
  odooOffline: boolean;
  organizationToday: string | null;
  odooCommandsData: OdooCommandRow[] | undefined;
}

/** The receivables list's status derivation (label + pill variant + partly-settled + Odoo outcome). */
export function createInvoiceStatus(deps: InvoiceStatusDeps) {
  const { t, canApproveDraft, receiptAwaitingOdooForInvoice, odoo, odooOffline, organizationToday, odooCommandsData } = deps;
  // #2103: the first command per invoice, indexed once (a linear `find` per row before).
  const commandByRecordId = new Map<string, OdooCommandRow>();
  for (const row of odooCommandsData ?? []) {
    if (row.kind === 'sales-invoice' && !commandByRecordId.has(row.recordId)) commandByRecordId.set(row.recordId, row);
  }
  return (inv: SalesInvoiceRow) => {
    const command = commandByRecordId.get(inv.id);
    const externalOutcome = odoo ? deriveOdooOutcome({
      erpState: inv.odoo_state,
      erpAttention: inv.odoo_attention,
      erpReadAt: inv.odoo_read_at,
      outboxState: command?.state,
      outboxUpdatedAt: command?.updatedAt,
      lastError: command?.lastError,
    }) : null;
    const result = <T extends { state: StatusState<'salesInvoice'>; label: string; variant: StatusVariant; partlySettled: boolean; lateLabel?: string; stateLabel?: string; stateVariant?: StatusVariant; noteLabel?: string }>(row: T) => ({ ...row, odooOutcome: externalOutcome, odooOffline });
    const gross = invoiceGross(inv);
    const partlySettled = isPartlyPaid(inv) || (
      (inv.status === 'Submitted' || inv.status === 'Unpaid')
      && gross != null
      && inv.erp_outstanding_amount != null
      && inv.erp_outstanding_amount > 0
      && inv.erp_outstanding_amount < gross
    );
    const lateDays = clientInvoiceOverdueDays(inv, organizationToday) ?? 0;
    if (inv.status === 'Draft') return result({
      state: 'Draft',
      label: canApproveDraft(inv)
        ? t('finance:receivables.statusDraftApproval', 'Draft · to approve')
        : t('finance:receivables.statusDraftSecond', 'Draft · needs a second approver'),
      // The pill names the state only ("Draf"); who must act is a muted line under it.
      stateLabel: statusLabel('salesInvoice', 'Draft', t),
      stateVariant: statusVariantOf('salesInvoice', 'Draft'),
      noteLabel: canApproveDraft(inv)
        ? t('finance:receivables.draftNoteApproval', 'To approve')
        : t('finance:receivables.draftNoteSecond', 'Needs a second approver'),
      variant: statusVariantOf('salesInvoice', 'Draft'),
      partlySettled,
    });
    if (inv.status === 'Cancelled') return result({
      state: 'Cancelled',
      label: statusLabel('salesInvoice', 'Cancelled', t),
      variant: statusVariantOf('salesInvoice', 'Cancelled'),
      partlySettled,
    });
    if (inv.status === 'Paid') return result({
      state: 'Paid',
      label: statusLabel('salesInvoice', 'Paid', t),
      variant: statusVariantOf('salesInvoice', 'Paid'),
      partlySettled,
    });
    if (receiptAwaitingOdooForInvoice(inv)) return result({
      state: partlySettled ? 'PartlyPaid' : inv.status,
      label: t('finance:receivables.statusReceiptAwaitingOdoo', 'Receipt sent, awaiting Odoo'),
      variant: 'progress' as const,
      partlySettled,
      receiptAwaitingOdoo: true,
    });
    // One age text everywhere ("118 days overdue" / "Terlambat 18 hari"); a partly paid invoice keeps its own name and shows the late age in red.
    const overdueLabel = () => t('status:age.overdue', { count: lateDays, n: String(lateDays), defaultValue_one: '{{n}} day overdue', defaultValue_other: '{{n}} days overdue' });
    // The late age is its own red pill beside the state's own name (the list shows both).
    const late = lateDays > 0 ? { lateLabel: overdueLabel() } : {};
    if (partlySettled) return result({
      ...late,
      state: 'PartlyPaid',
      label: lateDays > 0
        ? `${statusLabel('salesInvoice', 'PartlyPaid', t)} · ${overdueLabel()}`
        : statusLabel('salesInvoice', 'PartlyPaid', t),
      variant: lateDays > 0 ? statusVariantOf('salesInvoice', 'Overdue') : statusVariantOf('salesInvoice', 'PartlyPaid'),
      stateLabel: statusLabel('salesInvoice', 'PartlyPaid', t),
      stateVariant: statusVariantOf('salesInvoice', 'PartlyPaid'),
      partlySettled,
    });
    if (lateDays > 0) return result({
      ...late,
      stateLabel: statusLabel('salesInvoice', inv.status === 'Submitted' ? 'Submitted' : 'Unpaid', t),
      stateVariant: statusVariantOf('salesInvoice', inv.status === 'Submitted' ? 'Submitted' : 'Unpaid'),
      state: 'Overdue',
      label: overdueLabel(),
      variant: statusVariantOf('salesInvoice', 'Overdue'),
      partlySettled,
    });
    if (inv.status === 'Submitted') return result({
      state: 'Submitted',
      label: statusLabel('salesInvoice', 'Submitted', t),
      variant: statusVariantOf('salesInvoice', 'Submitted'),
      partlySettled,
    });
    return result({
      state: 'Unpaid',
      label: statusLabel('salesInvoice', 'Unpaid', t),
      variant: statusVariantOf('salesInvoice', 'Unpaid'),
      partlySettled,
    });
  };
}
