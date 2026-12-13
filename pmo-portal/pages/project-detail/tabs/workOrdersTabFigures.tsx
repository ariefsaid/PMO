import React from 'react';
import { Figure } from '@/src/components/blocks/figures';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import type { TFunction } from 'i18next';
import type { WorkOrderRow, WorkOrderStatus } from '@/src/lib/db/workOrders';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import type { AllocationFacts } from '@/src/lib/progressBilling';
import { summarizeInvoiceSettlement } from '@/src/lib/invoiceSettlement';
import { orgDayNow } from '@/src/hooks/useOrgToday';

export type InvoiceWithWorkOrder = SalesInvoiceRow & { work_order_id?: string | null };

export interface OrderLineView {
  key: string;
  order: WorkOrderRow;
  item: BoqItemRow | null;
  allocation: AllocationFacts;
  rate: number | null;
}

/** A pending status move awaiting its confirm. */
export interface PendingTransition {
  row: WorkOrderRow;
  to: WorkOrderStatus;
}

/** One invoice's settlement in its own currency, on the gross basis (#2204); null figures are unknown or not applicable. */
// eslint-disable-next-line react-refresh/only-export-components -- shared figures/helpers used across the work-orders split.
export function invoiceBalanceFigures(invoice: InvoiceWithWorkOrder): { paid: number | null; unpaid: number | null } {
  if (invoice.status === 'Draft' || invoice.status === 'Cancelled') return { paid: null, unpaid: null };
  if (invoice.amount === null || invoice.erp_outstanding_amount === null) return { paid: null, unpaid: null };
  const summary = summarizeInvoiceSettlement([invoice]);
  if (summary.denomination !== 'single') return { paid: null, unpaid: null };
  // A Paid invoice still reads Unpaid 0 (unchanged); its Paid figure is on the same gross basis as every other row.
  if (invoice.status === 'Paid') return { paid: summary.gross, unpaid: 0 };
  return { paid: summary.settled, unpaid: summary.outstanding };
}

// eslint-disable-next-line react-refresh/only-export-components -- shared figures/helpers used across the work-orders split.
export function thisMonth(): string {
  return `${orgDayNow().slice(0, 7)}-01`;
}

// eslint-disable-next-line react-refresh/only-export-components -- shared figures/helpers used across the work-orders split.
export function treatmentLabel(treatment: string, t: TFunction): string {
  return treatment === 'inclusive'
    ? t('projectDetail.workOrders.tax.inclusive', 'incl. tax')
    : t('projectDetail.workOrders.tax.exclusive', 'excl. tax');
}

// eslint-disable-next-line react-refresh/only-export-components -- shared figures/helpers used across the work-orders split.
export function basisNote(row: WorkOrderRow, t: TFunction): string {
  const numerator = row.tax_base_numerator ?? 1;
  const denominator = row.tax_base_denominator ?? 1;
  if (row.tax_rate != null && numerator === denominator) return treatmentLabel(row.tax_treatment, t);
  return `${treatmentLabel(row.tax_treatment, t)}${row.tax_rate != null ? `\u00a0${row.tax_rate}%` : ` · ${t('tax.details.unknownRate', 'rate not recorded')}`} · DPP\u00a0${numerator}/${denominator}`;
}

export const MoneyFigure: React.FC<{ label: string; value: string; detail?: string; destructive?: boolean; testId?: string }> = ({ label, value, detail, destructive = false, testId }) => (
  <div className="min-w-20" data-testid={testId}>
    <dt className="text-sm text-muted-foreground"><Tooltip content={detail ?? 'Source: billing records for this customer order.'}><span className="cursor-help">{label}</span></Tooltip></dt>
    <dd className="cursor-help"><Tooltip content={detail ?? 'Source: billing records for this customer order.'}><Figure className={destructive ? 'text-destructive-text' : 'text-foreground'}>{value}</Figure></Tooltip></dd>
  </div>
);

export const QuantityFigure: React.FC<{ label: string; value: string; detail?: string }> = ({ label, value, detail }) => (
  <div className="min-w-0">
    <dt className="text-sm text-muted-foreground"><Tooltip content={detail ?? 'Source: project billing records.'}><span className="cursor-help">{label}</span></Tooltip></dt>
    <dd className="mt-1 w-fit cursor-help text-group font-semibold tabular-nums text-foreground"><Tooltip content={detail ?? 'Source: project billing records.'}><span>{value}</span></Tooltip></dd>
  </div>
);
