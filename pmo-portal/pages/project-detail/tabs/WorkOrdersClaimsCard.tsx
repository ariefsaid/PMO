import React from 'react';
import { Figure } from '@/src/components/blocks/figures';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useAfterDraw } from '@/src/hooks/useAfterDraw';
import { formatDay, formatNumberExact, formatTableMoney, formatUtcMonthYear } from '@/src/lib/format';
import type { ProgressClaimWithInvoice } from '@/src/lib/db/progressBilling';
import { claimNet } from '@/src/lib/progressBilling';
import { statusLabel, statusVariantOf } from '@/src/lib/status/statusMap';
import { invoiceBalanceFigures, MoneyFigure, type InvoiceWithWorkOrder } from './workOrdersTabFigures';

import { DataTable, type Column } from '@/src/components/templates/table';
/** The claims & down payment card on the work orders tab (#913/#1640 family). */
const WorkOrdersClaimsCard: React.FC<{
  visible: boolean;
  /** The project currency: every amount on the card carries it. */
  currency: string;
  boqRows: import('@/src/lib/db/progressBilling').BoqItemRow[];
  /** The project billing summary (`summarizeBilling`) or null while unavailable. */
  summary: import('@/src/lib/progressBilling').ProjectBillingSummary | null;
  canAssess: boolean;
  canRecordPercent: boolean;
  canBill: boolean;
  /** A claim whose invoice is raised elsewhere (a time-and-materials claim in a PMO-billed org) offers no Raise here. */
  canRaiseClaim?: (claim: ProgressClaimWithInvoice) => boolean;
  /** Who owns billing: only an ERP-owned organisation's copy names the ERP. */
  revenueMode?: 'erp' | 'native';
  claimsRead: { isPending: boolean; isError: boolean; refetch: () => void };
  claimRows: ProgressClaimWithInvoice[];
  openClaimDrawer: (claim: ProgressClaimWithInvoice) => void;
  onOpenAssessment: () => void;
  onOpenPercent: () => void;
  onOpenNewClaim: () => void;
  onAttachEvidence: (claimId: string) => void;
  onRaiseClaim: (claim: ProgressClaimWithInvoice) => void;
  onWithdrawClaim: (claim: ProgressClaimWithInvoice) => void;
}> = ({
  visible,
  currency,
  boqRows,
  summary,
  canAssess,
  canRecordPercent,
  canBill,
  canRaiseClaim = () => true,
  revenueMode,
  claimsRead,
  claimRows,
  openClaimDrawer,
  onOpenAssessment,
  onOpenPercent,
  onOpenNewClaim,
  onAttachEvidence,
  onRaiseClaim,
  onWithdrawClaim,
}) => {
  const { t } = useTranslation('project');
  // The card's buttons show first; the table is drawn right after them (#3512).
  const tableReady = useAfterDraw(visible);
  if (!visible) return null;
  const money = (value: number) => formatTableMoney(value, currency) ?? String(value);
  const emptySub = revenueMode === 'erp'
    ? t('projectDetail.billing.claims.emptySub', 'A claim bills a down payment or accepted quantities as one invoice.')
    : t('projectDetail.billing.claims.emptySubNative', 'A claim bills a down payment or accepted quantities as one invoice.');

  const projectClaimColumns: Column<ProgressClaimWithInvoice>[] = [
    { key: 'claim', header: t('projectDetail.billing.claims.column.claim', 'Claim'), kind: 'primary', rowHeader: true, size: 240,
      cell: (claim) => claim.kind === 'down_payment' ? t('projectDetail.billing.claims.kind.downPayment', 'Down payment') : t('projectDetail.billing.claims.kind.progress', 'Progress'),
      secondaryCell: (claim) => formatDay(claim.created_at) },
    { key: 'gross', header: t('projectDetail.billing.claims.column.gross', 'Gross'), align: 'num', kind: 'money',
      cell: (claim) => <Tooltip content={t('projectDetail.billing.claims.source.gross', 'Source: the progress claim gross amount, copied from accepted quantities and contract rates.') }><span className="cursor-help tabular-nums">{money(Number(claim.gross_amount))}</span></Tooltip>,
      exportValue: (claim) => Number(claim.gross_amount) },
    { key: 'recovery', header: t('projectDetail.billing.claims.column.recovery', 'DP recovery'), align: 'num', kind: 'money',
      cell: (claim) => <Tooltip content={t('projectDetail.billing.claims.source.recovery', 'Source: the down-payment amount recovered on this claim.') }><span className="cursor-help tabular-nums">{money(Number(claim.dp_recovery_amount))}</span></Tooltip>,
      exportValue: (claim) => Number(claim.dp_recovery_amount) },
    { key: 'net', header: t('projectDetail.billing.claims.column.net', 'Net'), align: 'num', kind: 'money',
      cell: (claim) => <Tooltip content={t('projectDetail.billing.claims.source.net', 'Computed as gross less down-payment recovery.') }><span className="cursor-help tabular-nums font-semibold">{money(claimNet(Number(claim.gross_amount), Number(claim.dp_recovery_amount)))}</span></Tooltip>,
      exportValue: (claim) => claimNet(Number(claim.gross_amount), Number(claim.dp_recovery_amount)) },
    { key: 'invoice', header: t('projectDetail.billing.claims.column.invoice', 'Invoice'), size: 176, cell: (claim) => {
      const invoiceId = claim.invoice ? claim.id : null;
      const label = claim.withdrawn_at ? t('projectDetail.billing.claims.withdrawn', 'Withdrawn') : claim.invoice ? statusLabel('salesInvoice', claim.invoice.status, t) : t('projectDetail.billing.claims.notRaised', 'Not raised');
      const variant: StatusVariant = claim.withdrawn_at ? 'lost' : claim.invoice ? statusVariantOf('salesInvoice', claim.invoice.status) : 'neutral';
      // A claim ready to bill shows its one action in place of "Not raised": the same gate and handler as the row menu's Raise invoice.
      if (!claim.withdrawn_at && !claim.invoice && canBill && canRaiseClaim(claim) && (claim.evidence?.length ?? 0) > 0) {
        return <Button variant="outline" size="sm" className="whitespace-nowrap" onClick={() => onRaiseClaim(claim)}>{t('projectDetail.billing.claims.raise', 'Raise invoice')}</Button>;
      }
      // Without evidence, its next step is the evidence (the row menu's Attach evidence, same gate).
      if (!claim.withdrawn_at && !claim.invoice && canBill && (claim.evidence?.length ?? 0) === 0) {
        return <Button variant="outline" size="sm" className="whitespace-nowrap" onClick={() => onAttachEvidence(claim.id)}>{t('projectDetail.billing.claims.attachEvidence', 'Attach evidence')}</Button>;
      }
      return <Tooltip content={t('projectDetail.billing.claims.source.invoice', 'Source: invoice status linked to this claim.') }>
        {invoiceId ? <Link to={`/sales-invoices/${encodeURIComponent(invoiceId)}`} className="cursor-help"><StatusPill variant={variant} wrap={false}>{claim.invoice?.si_number ?? label}</StatusPill></Link> : <StatusPill variant={variant} wrap={false}>{label}</StatusPill>}
      </Tooltip>;
    } },
    { key: 'evidence', header: t('projectDetail.billing.claims.column.evidence', 'Evidence'), align: 'num', kind: 'number',
      cell: (claim) => <Tooltip content={t('projectDetail.billing.claims.source.evidence', 'Source: linked evidence documents on the claim.') }><span className="cursor-help tabular-nums">{formatNumberExact(claim.evidence?.length ?? 0)}</span></Tooltip>,
      exportValue: (claim) => claim.evidence?.length ?? 0 },
  ];

  return (
    <Card className="min-w-0">
      <CardHead level={2} className="text-base" actions={<div className="flex flex-wrap items-center gap-2">
        {canAssess && boqRows.length > 0 && <Button variant="outline" size="sm" onClick={onOpenAssessment}>
          {t('projectDetail.billing.assessment.record', 'Record progress')}
        </Button>}
        {canRecordPercent && <Button variant="outline" size="sm" onClick={onOpenPercent}>
          {t('projectDetail.billing.assessment.record', 'Record progress')}
        </Button>}
        {canBill && <Button variant="primary" size="sm" onClick={onOpenNewClaim}>
          {t('projectDetail.billing.claims.new', 'New claim')}
        </Button>}
      </div>}>
        {t('projectDetail.billing.claims.title', 'Claims & down payment')}
      </CardHead>
      <CardPad className="space-y-4 pt-0">
        {claimRows.some((claim) => !claim.withdrawn_at && !claim.invoice && (claim.evidence?.length ?? 0) === 0) && <p className="text-sm text-muted-foreground">
          {t('projectDetail.billing.claims.evidenceFirst', 'Claims need evidence attached before an invoice draft can be raised.')}
        </p>}
        {!claimsRead.isPending && !claimsRead.isError && claimRows.length === 0 ? <ListState variant="empty" quiet
          title={t('projectDetail.billing.claims.empty', 'No billing claims yet')}
          sub={emptySub} /> : !tableReady ? <ListState variant="loading" shape="table" rows={6} /> : <DataTable<ProgressClaimWithInvoice>
          embedded
          rows={claimRows}
          columns={projectClaimColumns}
          rowKey={(claim) => claim.id}
          rowLabel={(claim) => t('projectDetail.billing.claims.openLabel', 'Open {{kind}} claim from {{date}}', {
            kind: claim.kind === 'down_payment' ? t('projectDetail.billing.claims.kind.downPayment', 'Down payment') : t('projectDetail.billing.claims.kind.progress', 'Progress'),
            date: formatDay(claim.created_at),
          })}
          accessibleName={t('projectDetail.billing.claims.title', 'Claims & down payment')}
          onActivate={openClaimDrawer}
          rowMenu={(claim) => {
            const open = !claim.withdrawn_at && !claim.invoice;
            return [
              ...(open && canBill && canRaiseClaim(claim) && (claim.evidence?.length ?? 0) > 0 ? [{ label: t('projectDetail.billing.claims.raise', 'Raise invoice'), onClick: () => onRaiseClaim(claim) }] : []),
              ...(open && canBill ? [{ label: t('projectDetail.billing.claims.attachEvidence', 'Attach evidence'), onClick: () => onAttachEvidence(claim.id) }] : []),
              ...(open && canBill ? [{ label: t('projectDetail.billing.claims.withdraw', 'Withdraw'), danger: true, onClick: () => onWithdrawClaim(claim) }] : []),
            ];
          }}
          state={claimsRead.isPending ? 'loading' : claimsRead.isError ? 'error' : claimRows.length === 0 ? 'empty' : undefined}
          emptyTitle={t('projectDetail.billing.claims.empty', 'No billing claims yet')}
          emptySub={emptySub}
          errorTitle={t('projectDetail.billing.claims.error', 'The billing claims could not be loaded.')}
          errorSub={t('projectDetail.billing.claims.errorSub', 'Retry, or reopen the project.')}
          onRetry={() => void claimsRead.refetch()}
          cardBelow={1000}
          tableId="project-detail-claims-register"
        />}
        <dl className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          {/* C4: an unknown figure is left out, never a "—"; N13: billing ahead of the work done reads as that, not a negative. */}
          {summary?.unbilledWork !== null && summary?.unbilledWork !== undefined && <div data-testid="claims-gap">
            <dt className="text-sm text-muted-foreground">{summary.unbilledWork < 0
              ? t('projectDetail.billing.summary.billedAhead', 'Billed ahead of progress')
              : t('projectDetail.billing.summary.gap', 'Work done, not yet billed')}</dt>
            <dd className="mt-1 w-fit max-w-full cursor-help break-words"><Tooltip content={t('projectDetail.billing.claims.source.unbilled', 'Computed as earned work from the latest assessment or accepted quantities, less work billed to date.') }><Figure>{money(Math.abs(summary.unbilledWork))}</Figure></Tooltip></dd>
          </div>}
          {summary && <div>
            <dt className="text-sm text-muted-foreground">{t('projectDetail.billing.summary.dpHeld', 'Down payment held')}</dt>
            <dd className="mt-1 w-fit max-w-full cursor-help break-words"><Tooltip content={t('projectDetail.billing.claims.source.dpHeld', 'Computed as invoiced down payment less recovered down payment.') }><Figure>{money(summary.dpHeld)}</Figure></Tooltip></dd>
          </div>}
        </dl>
        <details className="border-t border-border pt-4">
          <summary className="touch-target w-fit cursor-pointer rounded-sm text-sm font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            {t('projectDetail.billing.summary.details', 'Billing summary details')}
          </summary>
          {summary ? <dl data-testid="work-orders-billing-detail" className="mt-4 grid min-w-0 grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <MoneyFigure label={t('projectDetail.billing.summary.billed', 'Billed to date')} value={money(summary.workBilled)} detail={t('projectDetail.billing.source.billed', 'Source: work and down-payment claims billed to date.')} />
            <MoneyFigure label={t('projectDetail.billing.summary.contract', 'Contract value')} value={money(summary.contractNet)} detail={t('projectDetail.billing.source.contract', 'Source: net contract value from the project billing summary.')} />
            <MoneyFigure label={t('projectDetail.billing.summary.remaining', 'Contract not yet billed')} value={money(summary.remaining)} detail={t('projectDetail.billing.source.remaining', 'Computed as net contract value less claims billed to date.')} />
            <MoneyFigure
              testId={summary.contractLines.length > 0 ? 'work-orders-earned' : undefined}
              label={summary.contractLines.length > 0
                ? t('projectTabs:contractQuantities.billing.summary.earned', 'Earned to date')
                : t('projectDetail.billing.summary.assessed', 'Assessed to date')}
              value={summary.assessedToDate === null ? '—' : money(summary.assessedToDate)}
              detail={t('projectDetail.billing.source.assessed', 'Source: earned contract line value or the latest recorded progress assessment.')} />
            {summary.assessment && <p className="col-span-full text-sm text-muted-foreground" data-testid="work-orders-assessment-period">
              {t('projectDetail.billing.summary.assessedAsOf', 'as of {{month}}, {{pct}}% complete', { month: formatUtcMonthYear(new Date(`${summary.assessment.month}T00:00:00Z`)), pct: formatNumberExact(summary.assessment.pctComplete) })}
            </p>}
            {!summary.assessment && <p className="col-span-full text-sm text-muted-foreground" data-testid="work-orders-no-assessment">{t('projectTabs:contractQuantities.billing.summary.noAssessment', 'No assessment yet')}</p>}
            <MoneyFigure label={t('projectDetail.billing.summary.notSubmitted', 'Claims raised, not yet submitted')} value={money(summary.notSubmitted)} detail={t('projectDetail.billing.source.notSubmitted', 'Source: claim invoices created in accounting but not yet submitted.')} />
          </dl> : <p className="mt-3 text-sm text-muted-foreground">{t('projectDetail.billing.summary.unavailable', 'Billing summary is unavailable.')}</p>}
        </details>
      </CardPad>
    </Card>
  );
};

/** Invoices without a customer order, listed under the claims card on the work orders tab. */
export const WorkOrdersOrderlessInvoices: React.FC<{
  orderlessInvoices: InvoiceWithWorkOrder[];
  /** The project currency, for an invoice that does not name its own. */
  currency: string;
  invoicesRead: { isPending: boolean; isError: boolean; refetch: () => void };
  openInvoiceDrawer: (invoice: InvoiceWithWorkOrder) => void;
}> = ({ orderlessInvoices, currency, invoicesRead, openInvoiceDrawer }) => {
  const { t } = useTranslation('project');
  const orderlessColumns: Column<InvoiceWithWorkOrder>[] = [
    { key: 'invoice', header: t('projectDetail.cascade.invoiceNumber', 'Invoice'), kind: 'text', minSize: 150, rowHeader: true,
      cell: (invoice) => <span className="font-medium">{invoice.si_number ?? t('projectDetail.cascade.invoiceDraft', 'Invoice draft')}</span>,
      exportValue: (invoice) => invoice.si_number ?? '' },
    { key: 'date', header: t('projectDetail.cascade.invoiceDate', 'Date'), kind: 'date',
      cell: (invoice) => invoice.invoice_date ? <Tooltip content={t('projectDetail.cascade.invoiceDateSource', 'Source: invoice date from accounting.')}><span className="cursor-help tabular-nums">{formatDay(invoice.invoice_date)}</span></Tooltip> : null,
      exportValue: (invoice) => invoice.invoice_date ?? '' },
    { key: 'amount', header: t('projectDetail.cascade.invoiceAmount', 'Amount'), kind: 'money', align: 'num',
      cell: (invoice) => invoice.amount === null ? null : <Tooltip content={t('projectDetail.cascade.source.invoiceAmount', 'Source: invoice amount mirrored from accounting.')}><span className="cursor-help tabular-nums">{formatTableMoney(invoice.amount, invoice.currency || currency)}</span></Tooltip>,
      exportValue: (invoice) => invoice.amount ?? '' },
    { key: 'status', header: t('projectDetail.cascade.invoiceStatus', 'Status'), kind: 'status',
      cell: (invoice) => <StatusPill variant={statusVariantOf('salesInvoice', invoice.status)}>{statusLabel('salesInvoice', invoice.status, t)}</StatusPill>,
      exportValue: (invoice) => statusLabel('salesInvoice', invoice.status, t) },
    { key: 'paid', header: t('projectDetail.cascade.paid', 'Paid'), kind: 'money', align: 'num',
      cell: (invoice) => {
        const notApplicable = invoice.status === 'Draft' || invoice.status === 'Cancelled';
        const paid = invoiceBalanceFigures(invoice).paid;
        return notApplicable || paid === null ? '—' : <Tooltip content={t('projectDetail.cascade.source.invoicePaid', 'Computed as invoice amount including tax, less accounting balance outstanding.')}><span className="cursor-help tabular-nums">{formatTableMoney(paid, invoice.currency || currency)}</span></Tooltip>;
      } },
    { key: 'unpaid', header: t('projectDetail.cascade.unpaid', 'Unpaid'), kind: 'money', align: 'num',
      cell: (invoice) => {
        const notApplicable = invoice.status === 'Draft' || invoice.status === 'Cancelled';
        const unpaid = invoiceBalanceFigures(invoice).unpaid;
        return notApplicable || unpaid === null ? '—' : <Tooltip content={t('projectDetail.cascade.source.invoiceUnpaid', 'Source: accounting balance outstanding for this invoice.')}><span className="cursor-help tabular-nums">{formatTableMoney(unpaid, invoice.currency || currency)}</span></Tooltip>;
      } },
  ];
  return (
    <section className="panel-card min-w-0" role="region" aria-label={t('projectDetail.workOrders.billing.orderlessHeading', 'Invoices without a customer order')} data-testid="orderless-invoices">
      <CardHead>{t('projectDetail.workOrders.billing.orderlessHeading', 'Invoices without a customer order')}</CardHead>
      <CardPad className="pt-0">
        {invoicesRead.isPending ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
            <span>{t('projectDetail.cascade.invoiceLoading', 'Invoice figures are loading.')}</span>
          </p>
        ) : invoicesRead.isError ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="alert">
            <span>{t('projectDetail.cascade.invoiceError', 'Invoice figures could not be loaded.')}</span>
            <button type="button" className="touch-target min-h-8 rounded-sm text-primary-text underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void invoicesRead.refetch()}>{t('common.retry', 'Retry')}</button>
          </p>
        ) : <>
          {orderlessInvoices.some((invoice) => invoice.status !== 'Draft' && invoice.status !== 'Cancelled' && (invoice.amount === null || invoice.erp_outstanding_amount === null)) && <p className="mb-2 text-sm text-muted-foreground" role="status">
            {t('projectDetail.workOrders.billing.orderlessFiguresIncomplete', 'Paid and unpaid amounts will appear once the accounting system reports an invoice balance.')}
          </p>}
          {/* F10: the shared DataTable (resizable columns, mobile cards, row → drawer). */}
          <DataTable<InvoiceWithWorkOrder>
            embedded
            rows={orderlessInvoices}
            columns={orderlessColumns}
            rowKey={(invoice) => invoice.id}
            rowLabel={(invoice) => t('projectDetail.cascade.openInvoice', 'Open invoice {{invoice}}', { invoice: invoice.si_number ?? invoice.status })}
            onActivate={openInvoiceDrawer}
            accessibleName={t('projectDetail.workOrders.billing.orderlessHeading', 'Invoices without a customer order')}
            cardBelow={720}
            tableId="project-detail-orderless-invoices"
          />
        </>}
      </CardPad>
    </section>
  );
};

export default WorkOrdersClaimsCard;
