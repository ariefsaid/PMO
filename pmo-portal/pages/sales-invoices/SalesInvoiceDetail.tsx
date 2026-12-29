import React from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { BackBar } from '@/src/components/shell';
import { RecordHistoryDrawer } from '@/src/components/history/RecordHistoryLink';
import { canOpenBreadcrumbParent } from '@/src/components/shell/routeMatch';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { Link } from 'react-router';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';
import { useTranslation } from 'react-i18next';
import { LifecycleStepper } from '@/src/components/blocks/LifecycleStepper';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { RecordActivity } from '@/src/components/blocks/RecordActivity';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { invoiceTimelineSteps } from './invoiceTimeline';
import { useGateRoles } from '@/src/hooks/useGateRoles';
import { usePermission } from '@/src/auth/usePermission';
import { invoiceApproverNames, invoiceWaitingForText, useInvoiceApprovalRoute } from '@/src/hooks/useInvoiceApprovalRoute';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import type { UserRole } from '@/src/lib/db/adminUsers';
import { useInvoicePdfDownload } from '@/src/hooks/useInvoicePdfDownload';
import { formatCurrency, formatDayYear } from '@/src/lib/format';
import { statusLabel, statusVariantOf } from '@/src/lib/status/statusMap';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { clientInvoiceOverdueDays, deriveArDueDate } from '@/src/lib/repositories/revenueDisplay';
import { invoiceGross, invoiceNumber, isPartlyPaid } from '@/src/lib/revenue/nativeInvoice';
import { SalesInvoiceApprovalPreview } from '@/pages/approvals/SalesInvoiceApprovalRow';
import FxEquivalent from '@/src/components/fx/FxEquivalent';
import { SalesInvoiceEvidenceWithPayments } from './SalesInvoiceEvidence';
import { useIncomingPayments } from '@/src/hooks/useRevenue';
import { salesInvoicePaymentFacts } from './salesInvoicePaymentFacts';
import { cn } from '@/src/lib/ui/cn';

function WorkOrderReference({ id }: { id: string }) {
  const { t } = useTranslation('finance');
  const order = useWorkOrder(id);
  if (!order.data) return null;
  return <span className="mt-1 block">{t('workOrderReference', 'Work order')} · <Link className="underline" to={`/work-orders/${order.data.id}`}>{order.data.wo_number ?? order.data.title}</Link></span>;
}

/** Who raised a PMO-native invoice (the assignable-profiles read is shared with the approvals preview). */
function RaisedBy({ userId }: { userId: string | null | undefined }) {
  const { data: profiles } = useAssignableProfiles();
  return <span className="text-control font-normal">{profiles?.find((profile) => profile.id === userId)?.full_name ?? '—'}</span>;
}

/** Who a PMO-native Draft invoice waits for, read only while this invoice is on its approval step. */
function InvoiceWaitingNote({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation();
  const roleLabels = useRoleLabels();
  const approvalRoute = useInvoiceApprovalRoute(invoiceId);
  const [showAll, setShowAll] = React.useState(false);
  const route = approvalRoute.data;
  // The held line: the approvers the database names for this draft. Each message below is a fact the route returned.
  if (approvalRoute.isPending) return <RecordHolderLine testId="invoice-waiting-for" state="loading" />;
  if (approvalRoute.isError) return <RecordHolderLine testId="invoice-waiting-for" state="failed" onRetry={() => void approvalRoute.refetch()} />;
  if (route?.routeKind === 'missing_author' || route?.routeKind === 'nobody') {
    return <RecordHolderLine testId="invoice-waiting-for" unavailable={invoiceWaitingForText(route, t, { role: (role) => roleLabels.label(role as UserRole) })} />;
  }
  const people = route ? invoiceApproverNames(route, { role: (role) => roleLabels.label(role as UserRole) }) : [];
  if (people.length === 0) return null;
  const orSeparator = t('waitingList:waitingFor.or', ' or ');
  const hiddenCount = Math.max(0, people.length - 2);
  const shown = showAll ? people : people.slice(0, 2);
  return (
    <RecordHolderLine
      testId="invoice-waiting-for"
      holder={<>{shown.join(orSeparator)}{hiddenCount > 0 && !showAll && <button type="button" className="ml-1 underline" onClick={() => setShowAll(true)}>+{hiddenCount}</button>}</>}
      next={t('finance:invoice.waiting.next', 'approve it.')}
    />
  );
}

export type SalesInvoicePrimaryActionKey = 'approve' | 'recordDelivery' | 'recordPayment';

/** #3270: decorative glyph for the record's one filled header action. It is keyed on the
 *  action's existing branch identity, never on its translated label. */
const PRIMARY_ACTION_ICON: Record<SalesInvoicePrimaryActionKey, IconName> = {
  approve: 'check',
  recordDelivery: 'inbox',
  recordPayment: 'dollar',
};

interface Props {
  viewTarget: SalesInvoiceRow | null;
  /** The invoice id from the address. The payments read starts with it, before the invoice row arrives. */
  routeInvoiceId?: string | null;
  isPending: boolean;
  isError: boolean;
  data: SalesInvoiceRow[] | undefined;
  organizationToday: string | null;
  onBack: () => void;
  refetch: () => unknown;
  /** `pending`: the revenue mode has not answered, so the action's slot is held (a button-sized placeholder). */
  recordPrimaryAction:
    | { key: SalesInvoicePrimaryActionKey; label: string; onClick: () => void; pending?: never }
    | { pending: true; label?: never; onClick?: never; key?: never }
    | null;
  invoiceDisplayLabel: (invoice: SalesInvoiceRow) => string;
  projectName?: string | null;
  receiptAwaitingOdoo?: boolean;
  odoo?: boolean;
  may: ReturnType<typeof usePermission>;
  pdfDownload: ReturnType<typeof useInvoicePdfDownload>;
  dialogs: React.ReactNode;
}
export function SalesInvoiceDetail({ viewTarget, routeInvoiceId = null, isPending, isError, data, organizationToday, onBack, refetch, recordPrimaryAction, invoiceDisplayLabel, projectName = null, receiptAwaitingOdoo = false, odoo = false, may, pdfDownload, dialogs }: Props) {
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const breadcrumbRole = React.useContext(AuthContext)?.role ?? null;
  const { t } = useTranslation();
  const viewTargetNumber = viewTarget ? invoiceNumber(viewTarget) : null;
  const isPaid = viewTarget?.status === 'Paid';
  const payments = useIncomingPayments(undefined, Boolean(viewTarget ?? routeInvoiceId), viewTarget?.id ?? routeInvoiceId ?? undefined);
  const { amount: paidAmount, date: paidDate } = salesInvoicePaymentFacts(viewTarget, payments);
  const dueDate = viewTarget ? deriveArDueDate(viewTarget.invoice_date, viewTarget.erp_payment_terms_days, viewTarget.erp_due_date, viewTarget.received_date) : null;
  // #1457: the one shared overdue rule gates the stat and supplies the day count.
  const overdueDays = viewTarget ? clientInvoiceOverdueDays(viewTarget, organizationToday) : null;
  const timeline = viewTarget ? invoiceTimelineSteps(viewTarget, t) : null;
  // The delivery step (issued ERP invoice): a header note says where it stands, the download sits in the action slot.
  const deliveryStep = viewTarget != null && viewTarget.erp_docstatus === 1 && (viewTarget.status === 'Submitted' || viewTarget.status === 'Unpaid' || viewTarget.status === 'Paid');
  const canDownloadPdf = deliveryStep && !viewTarget.received_date
    && may('download_pdf', 'salesInvoice', { record: { status: viewTarget.status, erp_docstatus: viewTarget.erp_docstatus } });
  // FR-WAIT-006: a native Draft waits on its one approval step (Draft → Unpaid); the note subscribes only then.
  const isWaitingApproval = Boolean(viewTarget?.pmo_native && viewTarget?.status === 'Draft');
  // The held line shows in every state. An invoice with a next step is held by the roles the step's own gate lets act (#3852).
  const gateRoles = useGateRoles();
  let holderProps: RecordHolderLineProps | null = null;
  if (viewTarget && !isWaitingApproval) {
    const none = t('finance:invoice.holder.none', 'No holder is named.');
    if (viewTarget.status === 'Cancelled') holderProps = {};
    else if (deliveryStep && viewTarget.received_date) {
      const received = `${t('uxs17.receivedByClient', 'Received by client')} · ${t('uxs17.receivedDateSummary', 'Client receipt was recorded for {{date}}.', { date: formatDayYear(viewTarget.received_date) })}`;
      holderProps = viewTarget.status === 'Paid'
        ? { unavailable: `${received} ${none}` }
        : { holder: gateRoles('create', 'incomingPayment', {}, { holder: true }), next: `${t('finance:invoice.holder.nextPayment', 'wait for payment.')} ${received}` };
    } else if (deliveryStep && viewTarget.status !== 'Paid') {
      holderProps = { holder: gateRoles('record_received_date', 'salesInvoice', {}, { holder: true }), next: `${t('uxs17.readyToSend', 'Ready to send')} · ${t('uxs17.manualHandoffHelp', 'Download the PDF and send it to your client yourself.')}` };
    } else if (viewTarget.status === 'Paid') holderProps = {};
    else if (viewTarget.status === 'Submitted' || viewTarget.status === 'Unpaid') {
      holderProps = viewTarget.received_date || recordPrimaryAction?.key === 'recordPayment'
        ? { holder: gateRoles('create', 'incomingPayment', {}, { holder: true }), next: t('finance:invoice.holder.nextPayment', 'wait for payment.') }
        : { holder: gateRoles('record_received_date', 'salesInvoice', {}, { holder: true }), next: t('finance:invoice.holder.nextDelivery', 'record the delivery to the client.') };
    } else if (viewTarget.status === 'Draft' && recordPrimaryAction?.key === 'approve') {
      holderProps = { holder: gateRoles('submit_sales_invoice', 'salesInvoice', { author_id: viewTarget.author_user_id, author_ids: viewTarget.author_user_ids }, { holder: true }), next: t('finance:invoice.waiting.next', 'approve it.') };
    } else holderProps = { unavailable: none };
  }
  const invoiceTitleLabel = viewTargetNumber
    ? t('financeCopy.invoiceRecordTitle', 'Invoice {{number}}', { number: '' }).trim()
    : null;
    return (
      <main data-testid="invoice-record" className="w-full" data-first-content={firstContentState({ isPending: isPending && !viewTarget, isError: !viewTarget && (isError || !data) })}>
        <BackBar phoneOnly label={t('finance:receivables.parentName', 'Receivables')} onBack={onBack} />
        {isPending && !viewTarget ? (
          <ListState variant="loading" rows={3} />
        ) : !viewTarget && (isError || !data) ? (
          <ListState
            variant="error"
            title={t('financeCopy.salesInvoicesLoadFailed', 'Sales invoices could not be loaded.')}
            sub={t('financeCopy.theRequestFailedCheckYourConnectionAndTryAgain', "The request failed. Check your connection and try again.")}
            onRetry={() => refetch()}
          />
        ) : viewTarget ? (
          <>
            {/* The record frame (as on the project record): one header panel holding identity, status, facts, the status
                steps, the actions and the delivery note; then the evidence panel. Nothing sits bare on the page. */}
            <RecordShell
              parentInBreadcrumb={canOpenBreadcrumbParent('/finance/receivables', breadcrumbRole)}
              trail={[{ label: t('financeCopy.backToInvoices', 'Back to Receivables'), href: '/finance/receivables' }, { label: viewTargetNumber ?? invoiceDisplayLabel(viewTarget) }]}
              items={[{ value: 'overview', label: t('finance:record.overview', 'Overview') }]}
              value="overview"
              onChange={() => {}}
              ariaLabel={t('finance:record.invoiceSections', 'Invoice sections')}
              idBase="sales-invoice"
              sidePanel={<RecordActivity key={viewTarget.id} title={t('finance:record.activity', 'Activity')} entityType="sales_invoice" entityId={viewTarget.id} />}
              header={<RecordHeader
              panelInset
              showAllStats
              dockPrimaryOnMobile
              holder={isWaitingApproval ? <InvoiceWaitingNote invoiceId={viewTarget.id} /> : holderProps ? <RecordHolderLine testId="invoice-holder" {...holderProps} onHistory={() => setHistoryOpen(true)} /> : undefined}
              className={cn(viewTargetNumber && '[&_h1]:whitespace-normal [&_h1]:overflow-visible [&_h1]:text-clip')}
              icon={null}
              name={viewTargetNumber ? (
                <>
                  <span>{invoiceTitleLabel}</span>{' '}
                  <span style={{ whiteSpace: 'nowrap' }}>{viewTargetNumber}</span>
                </>
              ) : invoiceDisplayLabel(viewTarget)}
              recordPath={`/sales-invoices/${viewTarget.id}`}
              status={<span className="inline-flex flex-wrap items-center gap-x-2">
                {receiptAwaitingOdoo && !isPaid
                  ? <StatusPill variant="progress">{t('finance:receivables.statusReceiptAwaitingOdoo', 'Receipt sent, awaiting Odoo')}</StatusPill>
                  : isPartlyPaid(viewTarget)
                  ? overdueDays !== null && overdueDays > 0
                    ? <StatusPill variant={statusVariantOf('salesInvoice', 'Overdue')}>{`${statusLabel('salesInvoice', 'PartlyPaid', t)} · ${t('status:age.overdue', { count: overdueDays, n: String(overdueDays), defaultValue_one: '{{n}} day overdue', defaultValue_other: '{{n}} days overdue' })}`}</StatusPill>
                    : <StatusPill variant={statusVariantOf('salesInvoice', 'PartlyPaid')}>{statusLabel('salesInvoice', 'PartlyPaid', t)}</StatusPill>
                  : overdueDays !== null && overdueDays > 0
                  ? <StatusPill variant={statusVariantOf('salesInvoice', 'Overdue')}>{t('status:age.overdue', { count: overdueDays, n: String(overdueDays), defaultValue_one: '{{n}} day overdue', defaultValue_other: '{{n}} days overdue' })}</StatusPill>
                  : <StatusPill variant={statusVariantOf('salesInvoice', viewTarget.status)}>{statusLabel('salesInvoice', viewTarget.status, t)}</StatusPill>}
              </span>}
              meta={<>
                {viewTarget.customer_name ?? '—'}
                {viewTarget.work_order_id && <WorkOrderReference id={viewTarget.work_order_id} />}
                {viewTarget.paired_erp_invoice_id && (
                  <span className="mt-1 block text-foreground">
                    {t('finance:receivables.pairedCountedOnce', 'Counted once with the ERP invoice {{number}}.', { number: viewTarget.paired_erp_number ?? '—' })}
                  </span>
                )}
              </>}
              primaryAction={recordPrimaryAction
                ? recordPrimaryAction.pending
                  ? <span data-testid="record-action-pending" aria-busy="true" aria-hidden="true" className="skel inline-block h-8 w-[9.5rem] rounded-md max-sm:h-11" />
                  : <Button variant="primary" size="sm" onClick={recordPrimaryAction.onClick}><Icon name={PRIMARY_ACTION_ICON[recordPrimaryAction.key]} />{recordPrimaryAction.label}</Button>
                : undefined}
              menuItems={canDownloadPdf ? [{
                key: 'download-pdf',
                label: pdfDownload.inFlightIds.has(viewTarget.id) ? t('uxs17.preparingPdf', 'Preparing PDF…') : t('uxs17.downloadApprovedPdf', 'Download approved PDF'),
                disabled: pdfDownload.inFlightIds.has(viewTarget.id),
                onSelect: () => void pdfDownload.download(viewTarget),
              }] : undefined}
              stats={[
                ...(invoiceGross(viewTarget) == null ? [] : [{ label: t('finance:receivables.invoiceTotal', 'Invoice total'), value: formatCurrency(invoiceGross(viewTarget)!, viewTarget.currency, { precision: 'minor' }), figure: true }]),
                { label: t('financeCopy.project', 'Project'), value: <ProjectNameLink projectId={viewTarget.project_id} name={projectName} className="text-control text-primary-text underline underline-offset-4" /> },
                { label: t('uxs17.invoiceDate', 'Invoice date'), value: viewTarget.invoice_date ? formatDayYear(viewTarget.invoice_date) : t('uxs17.dateNotRecorded', 'Not recorded') },
                ...(isPaid ? [
                  // #2442: one name for the fact in both languages, the app's established "Payment date".
                  { label: t('financeCopy.paymentDateLabel', 'Payment date'), value: paidDate ? formatDayYear(paidDate) : t('finance:receivables.paymentDateUnavailable', 'Payment date not available') },
                  {
                    label: t('finance:receivables.paidAmount', 'Amount paid'),
                    // #2442: a neutral statement, never "missing" — the settlement may live in the accounting system.
                    value: paidAmount == null ? t('finance:receivables.paidAmountUnavailable', 'Not available in this view') : <>
                      {formatCurrency(paidAmount, viewTarget.currency, { precision: 'minor' })}
                      <FxEquivalent amount={paidAmount} currency={viewTarget.currency} date="latest" />
                    </>,
                  },
                ] : [
                  { label: t('uxs17.dueDate', 'Due date'), value: dueDate ? formatDayYear(dueDate) : t('uxs17.dueDateUnavailable', 'Due date not available') },
                  // Unknown outstanding is left out; the receivables page carries the one hidden-figures line.
                  ...(viewTarget.erp_outstanding_amount == null ? [] : [{
                    label: t('financeCopy.outstanding', 'Outstanding'),
                    value: <>
                      {formatCurrency(viewTarget.erp_outstanding_amount, viewTarget.currency, { precision: 'minor' })}
                      <FxEquivalent amount={viewTarget.erp_outstanding_amount} currency={viewTarget.currency} date="latest" />
                    </>,
                  }]),
                  ...(overdueDays !== null ? [{ label: t('uxs17.overdue', 'Overdue'), value: t('uxs17.daysOverdue', '{{count}} days overdue', { count: overdueDays }) }] : []),
                ]),
                // The invoice's remaining facts join the header (were boxed cards above the totals).
                ...(viewTarget.pmo_native || viewTarget.reference_number ? [{ label: t('financeCopy.customerPO', 'Customer PO'), value: <span className="text-control font-normal">{viewTarget.reference_number ?? '—'}</span> }] : []),
                ...(viewTarget.pmo_native ? [{ label: t('approvals.salesInvoices.raisedBy', 'Raised by'), value: <RaisedBy userId={viewTarget.author_user_id} /> }] : []),
                ...(!viewTarget.pmo_native && viewTarget.status === 'Draft' && !viewTarget.si_number ? [{ label: t('finance:financeCopy.invoiceNumber', 'Invoice number'), value: <span className="text-control font-normal">{t('finance:financeCopy.odooDraftNumber', 'Draft — Odoo assigns the number on approval')}</span> }] : []),
              ]}
              band={timeline ? <LifecycleStepper
                variant="bar"
                steps={timeline}
                aria-label={t('finance:invoiceTimeline.label', 'Invoice status timeline')}
                className="[&_[data-testid=stepper-scroll-container]>[role=list]]:gap-0 [&_[data-testid=stepper-scroll-container]>[role=list]>.jstep]:min-w-0 [&_[data-testid=stepper-scroll-container]>[role=list]>.jstep>span:first-child]:rounded-none [&_[data-testid=stepper-scroll-container]>[role=list]>.jstep:first-child>span:first-child]:rounded-l-full [&_[data-testid=stepper-scroll-container]>[role=list]>.jstep:last-child>span:first-child]:rounded-r-full [&_[data-testid=stepper-fade]]:hidden [&_[data-testid=stepper-scroll-container]>[role=list]>.jstep>span:nth-child(2)]:pr-2"
              /> : undefined}
            >
              {historyOpen && viewTarget && <RecordHistoryDrawer entityType="sales_invoice" entityId={viewTarget.id} onClose={() => setHistoryOpen(false)} />}
            </RecordHeader>}
            >
            {/* hideLines: the Bill evidence section is the record page's single lines render (AC-991-001's accessible
                "Line items" list lives there); its totals close the same panel, under the lines they sum. The approvals
                panel keeps the preview as its own lines surface. */}
            <SalesInvoiceEvidenceWithPayments invoice={viewTarget} odoo={odoo} payments={payments} totals={(
              <SalesInvoiceApprovalPreview
                inv={viewTarget}
                showFx
                hideLines
                hideProject
                hideInvoiceDate
                hideFacts
              />
            )} />
            </RecordShell>
          </>
        ) : (
          <ListState
            variant="empty"
            framed
            icon="doc"
            action={{ label: t('financeCopy.backToInvoices', 'Back to Receivables'), onClick: onBack }}
            title={t('financeCopy.invoiceRecordNotFound', 'Invoice not found')}
            sub={t('financeCopy.invoiceRecordNotFoundBody', 'This invoice is no longer available.')}
          />
        )}
        {dialogs}
      </main>
    );
}
