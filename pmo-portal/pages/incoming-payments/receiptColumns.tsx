import React from 'react';
import { Link, type useLocation } from 'react-router';
import type { useTranslation } from 'react-i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { withCurrencyColumn } from '@/src/components/export';
import { formatCurrency, formatCurrencyCents, formatDayYear } from '@/src/lib/format';
import type { IncomingPaymentRow, IncomingPaymentStatus } from '@/src/lib/db/revenue';
import { statusLabel, statusVariantOf, type StatusTranslate } from '@/src/lib/status/statusMap';
import { receiptNumber } from '@/src/lib/revenue/nativeInvoice';
import { displayAllocations, knownUnappliedCash } from '@/src/lib/revenue/receiptAllocation';
import { OdooReceiptStatus } from './OdooReceiptStatus';

import { type Column } from '@/src/components/templates/table';
/** Status filter segments. "Received"/"Cancelled" are how a PMO receipt reads (I-5): it is recorded as received, never
 *  Scheduled, and a cancelled one keeps its row (DD-NAR-10). */
export type StatusFilter = 'All' | IncomingPaymentStatus | 'Received' | 'Cancelled';
export const ERP_STATUS_FILTERS: StatusFilter[] = ['All', 'Scheduled', 'Paid'];
export const NATIVE_STATUS_FILTERS: StatusFilter[] = ['All', 'Received', 'Cancelled'];

export function incomingPaymentStatusLabel(status: StatusFilter, t: StatusTranslate): string {
  if (status === 'All') return t('financeCopy.statusAll', 'All');
  return statusLabel('receipt', status, t);
}

export function displayStatus(p: IncomingPaymentRow): Exclude<StatusFilter, 'All'> {
  return p.cancelled_at || p.erp_cancelled_at ? 'Cancelled' : p.status;
}

export function matchesStatus(p: IncomingPaymentRow, filter: StatusFilter): boolean {
  const status = displayStatus(p);
  return filter === 'All' || (filter === 'Received' ? status === 'Paid' : status === filter);
}

export function receiptColumns({ t, embedded, location, invoiceNumberById, odoo = false }: {
  t: ReturnType<typeof useTranslation>['t'];
  embedded: boolean;
  location: ReturnType<typeof useLocation>;
  invoiceNumberById: Map<string, string | null>;
  odoo?: boolean;
}) {
  const invoiceNumberOf = (id: string) => invoiceNumberById.get(id) ?? null;
  const notReported = t('uxs06.notReported', 'Not reported');
  // ponytail: lists read in whole units (G1); exact cents stay on the receipt page.
  const listMoney = embedded ? formatCurrency : formatCurrencyCents;
  const clientColumn: Column<IncomingPaymentRow> = {
    key: 'customer_id',
    header: t('finance:receivables.client', 'Client'),
    kind: 'primary',
    keepWhenBlank: true,
    primaryTitle: (p) => p.customer_name ?? receiptNumber(p) ?? '',
    cell: (p) => {
      const client = p.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded');
      const code = receiptNumber(p) ?? '—';
      if (embedded) {
        return (
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="min-w-0 truncate font-medium text-foreground" title={client}>{client}</span>
            <span className="min-w-0 truncate record-id text-muted-foreground" title={receiptNumber(p) ?? ''}>{code}</span>
          </span>
        );
      }
      return (
        <Link
          to={`/incoming-payments/${encodeURIComponent(p.id)}${location.search}`}
          state={{ recordContext: { listPath: `${location.pathname}${location.search}${location.hash}` } }}
          className="flex min-w-0 flex-col gap-0.5 underline-offset-2 hover:underline focus-visible:underline"
        >
          <span className="min-w-0 truncate font-semibold text-foreground" title={client}>{client}</span>
          <span className="min-w-0 truncate record-id text-muted-foreground" title={receiptNumber(p) ?? ''}>{code}</span>
        </Link>
      );
    },
    exportValue: (p) => p.customer_name ?? '',
  };
  const invoiceColumn: Column<IncomingPaymentRow> = {
    key: 'sales_invoice_id',
    header: t('finance:receivables.invoiceColumn', 'Invoice'),
    keepWhenBlank: true,
    cell: (p) => {
      // S-06 (RF-030): a receipt that settled several invoices names the first and how many more.
      const settled = displayAllocations(p, invoiceNumberOf);
      // #1415: a PMO receipt's own invoice pointer is only where it was recorded from; its invoices are its live allocations.
      const first = p.pmo_native && settled
        ? settled[0]?.invoice_number ?? null
        : settled?.[0]?.invoice_number ?? (p.sales_invoice_id ? invoiceNumberById.get(p.sales_invoice_id) ?? null : null);
      const more = settled && settled.length > 1 ? settled.length - 1 : 0;
      const text = first && more > 0 ? t('uxs06.invoiceAndMore', '{{first}} +{{count}} more', { first, count: more }) : first;
      return <span className="truncate record-id" title={settled?.map((a) => a.invoice_number).join(', ') ?? first ?? ''}>{text ?? '—'}</span>;
    },
    exportValue: (p) => (p.pmo_native && displayAllocations(p, invoiceNumberOf) ? displayAllocations(p, invoiceNumberOf)!.map((a) => a.invoice_number).join(', ') : undefined)
      ?? displayAllocations(p, invoiceNumberOf)?.map((a) => a.invoice_number).join(', ')
      ?? (p.sales_invoice_id ? invoiceNumberById.get(p.sales_invoice_id) ?? '' : ''),
  };
  const paymentNumberColumn: Column<IncomingPaymentRow> = {
    key: 'ip_number',
    header: t('financeCopy.payment', "Payment #"),
    cell: (p) => <span className="truncate record-id" title={receiptNumber(p) ?? ''}>{receiptNumber(p) ?? '—'}</span>,
    exportValue: (p) => receiptNumber(p) ?? '',
  };
  const referenceColumn: Column<IncomingPaymentRow> = {
    key: 'reference_number',
    header: t('financeCopy.reference', "Reference"),
    cell: (p) => (
      <span className="truncate text-muted-foreground" title={p.reference_number ?? ''}>
        {p.reference_number ?? '—'}
      </span>
    ),
    exportValue: (p) => p.reference_number ?? '',
  };
  const statusColumn: Column<IncomingPaymentRow> = {
    key: 'status',
    header: t('financeCopy.status', "Status"),
    // #784 AC-NAR-006: a cancelled PMO receipt keeps its row (status stays Paid) and reads Cancelled.
    // I-5: a live PMO receipt reads Received — the same word as its filter.
    cell: (p) => {
      const state = displayStatus(p);
      const fallback = <StatusPill variant={statusVariantOf('receipt', state)}>{statusLabel('receipt', state, t)}</StatusPill>;
      return odoo ? <OdooReceiptStatus receipt={p} fallback={fallback} /> : fallback;
    },
    exportValue: (p) => statusLabel('receipt', displayStatus(p), t),
  };
  const amountColumn: Column<IncomingPaymentRow> = {
    key: 'amount',
    header: t('financeCopy.amount', "Amount"),
    align: 'num',
    cell: (p) => (
      <span className="tabular text-right text-control">
        {p.amount != null ? listMoney(p.amount, p.currency) : '—'}
      </span>
    ),
    // A NUMBER, not its string: a text cell is unsummable and locale-fragile (#701).
    exportValue: (p) => p.amount ?? '',
  };
  const dateColumn: Column<IncomingPaymentRow> = {
    key: 'date',
    header: t('financeCopy.date', "Date"),
    kind: 'date',
    cell: (p) => (p.date ? formatDayYear(p.date) : '—'),
    exportValue: (p) => p.date ?? '',
  };
  const exportDetailColumns: Column<IncomingPaymentRow>[] = [
    {
      key: 'received_amount', header: t('financeCopy.cashReceived', "Cash received"), align: 'num',
      cell: (p) => p.received_amount != null ? listMoney(p.received_amount, p.currency) : '—',
      exportValue: (p) => p.received_amount ?? '',
    },
    {
      // S-06 (RF-032): None = known to be zero; Not reported = the source never said. Unknown is not zero.
      key: 'withheld_amount', header: t('financeCopy.taxWithheld', "Tax withheld"), align: 'num',
      cell: (p) => p.withheld_amount == null ? <span className="text-muted-foreground">{notReported}</span>
        : p.withheld_amount === 0 ? t('uxs06.none', 'None') : listMoney(p.withheld_amount, p.currency),
      exportValue: (p) => p.withheld_amount ?? '',
    },
    {
      // S-06 (RF-031): cash the accounting system has not matched to any invoice.
      key: 'unapplied', header: t('uxs06.unappliedCol', 'Not yet applied'), align: 'num',
      cell: (p) => {
        const unapplied = knownUnappliedCash({ ...p, allocation_details: displayAllocations(p, invoiceNumberOf) });
        return unapplied === null ? <span className="text-muted-foreground">{notReported}</span>
          : unapplied === 0 ? t('uxs06.none', 'None') : <span className="font-medium">{listMoney(unapplied, p.currency)}</span>;
      },
      exportValue: (p) => knownUnappliedCash({ ...p, allocation_details: displayAllocations(p, invoiceNumberOf) }) ?? '',
    },
    {
      key: 'withholding_slip_number', header: t('financeCopy.withholdingSlip', "Withholding slip"),
      cell: (p) => <span className="record-id">{p.withholding_slip_number ?? '—'}</span>,
      exportValue: (p) => p.withholding_slip_number ?? '',
    },
  ];

  // E12-REQ-09 (CE-3): visible table leads with Client (payment code on a muted second line), then Invoice,
  // Reference, Status, Amount, Date; the export keeps every column including the separate Payment # code.
  const columns: Column<IncomingPaymentRow>[] = [
    clientColumn,
    invoiceColumn,
    referenceColumn,
    statusColumn,
    amountColumn,
    dateColumn,
  ];
  // AC-L10N-052: the download carries each row's own ISO code beside amount (export-only).
  const exportColumns = withCurrencyColumn([
    paymentNumberColumn,
    invoiceColumn,
    referenceColumn,
    clientColumn,
    statusColumn,
    amountColumn,
    dateColumn,
    ...exportDetailColumns,
  ], 'amount', (r) => r.currency);

  return { columns, exportColumns };
}
