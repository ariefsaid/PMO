import { RetryButton } from './RetryButton';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import React from 'react';
import { Figure } from '@/src/components/blocks/figures';
import { ListFigureBandFrame } from '@/src/components/templates/ListFigureBand';
import { useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { CircleAlert, CircleCheck, CircleMinus } from 'lucide-react';
import { HelpPopover } from '@/src/components/blocks/HelpPopover';
import { TextHelp as Tooltip } from '@/src/components/blocks/HelpPopover';
import { Drawer } from '@/src/components/templates/Drawer';
import { CardHead, CardPad } from '@/src/components/blocks/Card';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import { useBoqItems, useProjectBilling } from '@/src/hooks/useProgressBilling';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useSalesInvoices } from '@/src/hooks/useRevenue';
import { useWorkOrderBilling } from '@/src/hooks/useWorkOrderBilling';
import { useAfterDraw } from '@/src/hooks/useAfterDraw';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { clientInvoiceOverdueDays } from '@/src/lib/repositories/revenueDisplay';
import { formatNumberMax2, formatTableMoney } from '@/src/lib/format';
import { cardMoney as shortAndExact } from '@/src/lib/cardMoney';
import { MoneyStep } from './MoneyStep';
import { selectContractInvoiceFigure } from '@/src/lib/projectFinances';
import { contractBases, contractShare } from '@/src/lib/contractShares';
import { outstandingIn, settlementFromFinanceBuckets, settlementIn, sumOutstanding } from '@/src/lib/invoiceSettlement';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import ProjectDrawdown from './ProjectDrawdown';
import { ContractNoteHostContext } from './contractNoteHost';

import { DataTable, type Column, type RowMenuItem } from '@/src/components/templates/table';
import { ContractLineSearch, MatchedCode, MatchedText } from './ContractLineSearch';
type InvoiceRowWithWorkOrder = SalesInvoiceRow & { work_order_id?: string | null };

interface UnorderedLine {
  key: string;
  item: import('@/src/lib/db/progressBilling').BoqItemRow;
  balance: number;
  allocations: import('@/src/lib/progressBilling').AllocationFacts[];
}
const UNORDERED_SEARCH_FIELDS = { code: (line: UnorderedLine) => line.item.item_code ?? '', text: (line: UnorderedLine) => line.item.description ?? '' };

const qty = (n: number) => formatNumberMax2(n);

const BILLABILITY_STATE_ICONS = {
  done: { icon: CircleCheck, className: 'text-success-text' },
  'not-needed': { icon: CircleMinus, className: 'text-muted-foreground' },
  needed: { icon: CircleAlert, className: 'text-warning-foreground' },
} as const;

/** Contract value summary and the customer's ordered → delivered → invoiced reading layer. */
/** `contractTools` = the contract card's own actions (they sit in its header); `timeAndMaterials` = the T&M panel, last on the tab. */

export const ContractCascade: React.FC<{ project: ProjectWithRefs; children?: React.ReactNode; contractTools?: React.ReactNode; timeAndMaterials?: React.ReactNode }> = ({ project, children, contractTools, timeAndMaterials }) => {
  const tableMoney = (value: number) => formatTableMoney(value, project.currency) ?? String(value);
  // A card shows the short amount; the exact one stays in its accessible name and its help (#3849).
  const cardMoney = (amount: number) => { const { short, exact } = shortAndExact(amount, project.currency, (v) => formatTableMoney(v, project.currency)); return { value: short, exact }; };
  const { t } = useTranslation('project');
  const [searchParams, setSearchParams] = useSearchParams();
  const openRecordId = searchParams.get('open');
  const openRecordType = searchParams.get('openType');
  // Work-order links may request an action as soon as the tab opens.
  const openWorkOrder = searchParams.has('wo') || searchParams.has('action') || searchParams.has('invoice') || Boolean(openRecordId && openRecordType?.startsWith('workOrder'));
  const openBillingRecord = Boolean(openRecordId && openRecordType?.startsWith('billing'));
  // Consuming a link must not unmount the panel and close its newly opened drawer.
  // Why a work order link did not open is the first line of the tab; the part that knows the cause draws it here (#3845).
  const [noteHost, setNoteHost] = React.useState<HTMLElement | null>(null);
  const [workOrderStarted, setWorkOrderStarted] = React.useState(openWorkOrder);
  const [billingStarted, setBillingStarted] = React.useState(openBillingRecord);
  React.useEffect(() => { if (openWorkOrder) setWorkOrderStarted(true); }, [openWorkOrder]);
  React.useEffect(() => { if (openBillingRecord) setBillingStarted(true); }, [openBillingRecord]);
  const may = usePermission();
  const { currentUser } = useAuth();
  const boq = useBoqItems(project.id);
  const billing = useProjectBilling(project.id);
  const orders = useProjectWorkOrders(project.id);
  const canViewMoney = useMayViewProjectMoney();
  const projectFinances = useProjectFinances(project.id, { enabled: canViewMoney });
  const invoices = useSalesInvoices(project.id, { enabled: canViewMoney });
  const orderBilling = useWorkOrderBilling(project.id, canViewMoney);
  // #1457: the org's business day (not the viewer's device day) bounds every overdue figure.
  const orgDay = useFxOrgDay(canViewMoney, true).day;
  const cascadeLoading = boq.isPending || billing.isPending || orders.isPending;
  // A cascade that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads.
  const orderBillingHold = useHeldFailure(orderBilling.isError, orderBilling.isPending, { identity: project.id });
  const cascadeHold = useHeldFailure(!cascadeLoading && (boq.isError || billing.isError || orders.isError || !billing.data), cascadeLoading, { identity: project.id });
  const isCascadePending = cascadeHold.pending;
  const isCascadeError = cascadeHold.failed;
  // The parts below the figures draw right after them, with no wait for the page to settle (#3757). When the reads have
  // answered before the section's first draw, the figures and a claim drawer opened by a link still show first (#3512).
  const afterFirstData = useAfterFirstData();
  const lowerReady = useAfterDraw(!isCascadePending || afterFirstData);
  // The contract lines are a table: they are drawn after the figures, the drawer and the buttons above them (#3512).
  const linesReady = useAfterDraw(!isCascadePending, true);

  const items = boq.data ?? [];
  const facts = new Map((billing.data?.contractLines ?? []).map((line) => [line.boqItemId, line]));
  const allocations = (billing.data?.contractLines ?? []).flatMap((line) => line.allocations);
  const hasReadingLayer = items.length > 0;
  const rate = new Map(items.map((item) => [item.id, Number(item.rate)]));
  const contract = items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.rate), 0);
  const ordered = allocations.reduce((sum, allocation) => sum + allocation.quantity * (rate.get(allocation.boqItemId) ?? 0), 0);
  const delivered = allocations.reduce((sum, allocation) => sum + (allocation.acceptedQuantity ?? 0) * (rate.get(allocation.boqItemId) ?? 0), 0);
  const notYetOrdered = items.reduce((sum, item) => sum + (facts.get(item.id)?.contractBalance ?? 0) * Number(item.rate), 0);
  const invoiceRows = (invoices.data ?? []) as InvoiceRowWithWorkOrder[];
  // #2204: Paid reads the server projection's per-currency bucket (gross basis); a second or other currency reads unknown.
  const settlementReading = settlementFromFinanceBuckets(projectFinances.data?.invoices);
  const settlement = settlementReading ? settlementIn(settlementReading, project.currency) : null;
  const contractInvoiceFigure = selectContractInvoiceFigure(projectFinances.data);
  const showSummary = !isCascadePending && !isCascadeError && canViewMoney && (hasReadingLayer || (
    invoices.isPending || invoices.isError || invoiceRows.length > 0 || Number(project.contract_value) > 0
  ));
  const bases = contractBases(project, billing.data?.contractNet ?? 0, hasReadingLayer ? contract : null);
  const contractValue = bases.net;
  // Invoiced is stated in the contract's own tax basis.
  const invoicedShare = contractShare(contractInvoiceFigure.amount === null ? null : Number(contractInvoiceFigure.amount),
    project.tax_treatment === 'inclusive' ? bases.withTax : project.tax_treatment === 'exclusive' ? bases.net : null);
  const contractBasis = project.tax_treatment === 'inclusive'
    ? t('projectDetail.cascade.signedContractInclusive', 'Signed contract · including tax')
    : project.tax_treatment === 'exclusive'
      ? t('projectDetail.cascade.signedContractExclusive', 'Signed contract · excluding tax')
      : t('projectDetail.cascade.signedContractBasisUnknown', 'Signed contract · tax basis unknown');
  const invoiceFiguresMissing = canViewMoney && (
    invoices.isPending || invoices.isError || (settlement !== null
      && !settlement.balancesKnown && invoiceRows.some((invoice) => invoice.status === 'Paid'))
  );
  // A draft customer order is not yet an order: nothing on it is billable, whatever its lines or value say.
  const draftOrderIds = new Set((orders.data ?? []).filter((order) => order.status === 'Draft').map((order) => order.id));
  const orderBillingRows = (orderBilling.data ?? []).filter((order) => order.status !== 'Draft' && !draftOrderIds.has(order.workOrderId));
  const lineCanInvoice = allocations.reduce((sum, allocation) => {
    const item = items.find((candidate) => candidate.id === allocation.boqItemId);
    if (!item || allocation.acceptedQuantity === null || draftOrderIds.has(allocation.workOrderId)) return sum;
    return sum + Math.max(0, allocation.acceptedQuantity - allocation.claimedQuantity) * Number(item.rate);
  }, 0);
  const moneyOrderCanInvoice = orderBillingRows
    .filter((order) => order.lineCount === 0 && order.figuresComplete)
    .reduce((sum, order) => sum + Math.max(0, order.remaining), 0);
  const canInvoice = lineCanInvoice + moneyOrderCanInvoice;
  const customerOrders = orders.data ?? [];
  // A project with no customer order of any status has no order chain to read: ordered, delivered and billable figures would all be zero.
  const hasCustomerOrders = customerOrders.length > 0;
  const issuedCustomerOrders = customerOrders.filter((order) => order.status === 'Issued' || order.status === 'Closed');
  const customerOrderRecorded = issuedCustomerOrders.length > 0;
  const hasContractLines = items.length > 0;
  const hasAllocatedLines = allocations.length > 0;
  const hasAcceptedQuantity = allocations.some((allocation) => allocation.acceptedQuantity !== null && allocation.acceptedQuantity > 0);
  const hasUnclaimedQuantity = allocations.some((allocation) => allocation.acceptedQuantity !== null && allocation.acceptedQuantity > allocation.claimedQuantity);
  const moneyOnlyOrders = orderBillingRows.filter((order) => order.lineCount === 0);
  const hasUnclaimedMoneyOrderValue = moneyOnlyOrders.some((order) => order.figuresComplete && order.remaining > 0);
  const incompleteMoneyOrder = moneyOnlyOrders.some((order) => !order.figuresComplete);
  const billableAmountUnavailable = orderBilling.isPending || orderBilling.isError || orderBilling.data == null || incompleteMoneyOrder;
  const billabilityDataReady = !isCascadePending && !isCascadeError && !billableAmountUnavailable;
  const draftOrder = customerOrders.find((order) => order.status === 'Draft');
  const orderStepAction = !customerOrderRecorded
    ? draftOrder
      ? may('transition', 'workOrder')
        ? { label: t('projectDetail.cascade.openDraftOrder', 'Open draft order'), to: `/projects/${encodeURIComponent(project.id)}/contract?wo=${encodeURIComponent(draftOrder.id)}&action=po` }
        : undefined
      : may('create', 'workOrder')
        ? { label: t('projectDetail.workOrderForm.newTitle', 'New work order'), to: `/projects/${encodeURIComponent(project.id)}/orders` }
        : undefined
    : undefined;
  const allocationOrder = !hasAllocatedLines
    ? customerOrders.find((order) => may('create', 'workOrderLine', { record: { status: order.status } }))
    : undefined;
  const acceptanceOrder = !hasAcceptedQuantity
    ? customerOrders.find((order) => order.status === 'Issued'
      && allocations.some((allocation) => allocation.workOrderId === order.id)
      && may('create', 'workOrderAcceptance', {
        currentUserId: currentUser?.id,
        record: { status: order.status, project_manager_id: project.project_manager_id },
      }))
    : undefined;
  const billabilityReason = canInvoice > 0
    ? null
    : !customerOrderRecorded
      ? draftOrder
        ? t('projectDetail.cascade.reasonDraftOrder', 'The customer order is still a draft.')
        : null
      : hasContractLines && !hasAllocatedLines
        ? t('projectDetail.cascade.reasonNoAllocations', 'No contract lines are allocated.')
        : hasContractLines && !hasAcceptedQuantity
          ? t('projectDetail.cascade.reasonNoAcceptance', 'No accepted quantities.')
          : hasContractLines && !hasUnclaimedQuantity
            ? t('projectDetail.cascade.reasonAlreadyClaimed', 'Accepted quantities are already claimed.')
            : !hasContractLines && moneyOnlyOrders.length > 0 && moneyOnlyOrders.every((order) => order.figuresComplete && order.remaining <= 0)
              ? t('projectDetail.cascade.reasonMoneyOrdersClaimed', 'Customer order value is already invoiced.')
              : t('projectDetail.cascade.reasonComputedZero', 'The billable total is zero at current contract rates.');
  const billabilitySteps = [
    {
      id: 'order',
      label: t('projectDetail.cascade.stepOrder', 'Order'),
      state: customerOrderRecorded ? 'done' as const : 'needed' as const,
    },
    {
      id: 'allocation',
      label: t('projectDetail.cascade.stepAllocation', 'Lines'),
      state: !hasContractLines ? 'not-needed' as const : hasAllocatedLines ? 'done' as const : 'needed' as const,
      action: allocationOrder ? {
        label: t('projectTabs:contractQuantities.workOrders.contractLines.edit', 'Allocate contract lines'),
        to: `/projects/${encodeURIComponent(project.id)}/contract?wo=${encodeURIComponent(allocationOrder.id)}&action=allocate`,
      } : undefined,
    },
    {
      id: 'acceptance',
      label: t('projectDetail.cascade.stepAcceptance', 'Accepted'),
      state: !hasContractLines ? 'not-needed' as const : hasAcceptedQuantity ? 'done' as const : 'needed' as const,
      action: acceptanceOrder ? {
        label: t('projectDetail.cascade.recordAcceptedQuantity', 'Record accepted quantity'),
        to: `/projects/${encodeURIComponent(project.id)}/contract?wo=${encodeURIComponent(acceptanceOrder.id)}&action=delivery`,
      } : undefined,
    },
    {
      id: 'unclaimed',
      label: t('projectDetail.cascade.stepUnclaimed', 'Unclaimed'),
      state: hasUnclaimedQuantity || hasUnclaimedMoneyOrderValue ? 'done' as const : 'needed' as const,
      action: undefined,
    },
  ];
  // #1457: the one shared overdue rule (status + derived due date + org day) decides each row;
  // #2204: balances add up only within the project currency, otherwise the overdue figure is unknown.
  const overdueSum = sumOutstanding(invoiceRows.filter((invoice) => clientInvoiceOverdueDays(invoice, orgDay) !== null));
  const overdue = outstandingIn(overdueSum, project.currency);
  const overdueUnknown = overdueSum.denomination !== 'none' && overdue === null;
  const unorderedRows: UnorderedLine[] = items.flatMap((item) => {
    const balance = facts.get(item.id)?.contractBalance ?? 0;
    return balance > 0 ? [{ key: item.id, item, balance, allocations: facts.get(item.id)?.allocations ?? [] }] : [];
  });
  // With no customer order every line is untouched, so the table is named for what it lists.
  const linesTitle = hasCustomerOrders
    ? t('projectDetail.cascade.notOrderedTitle', 'Not yet ordered')
    : t('projectDetail.cascade.contractLinesTitle', 'Contract lines');
  const selectedUnorderedLine = openRecordType === 'contractBoq'
    ? unorderedRows.find((line) => line.key === openRecordId) ?? null
    : null;
  const openBoqLine = (line: UnorderedLine) => {
    const next = new URLSearchParams(searchParams);
    next.set('open', line.key);
    next.set('openType', 'contractBoq');
    setSearchParams(next);
  };
  const closeUnorderedLine = (id: string) => {
    if (openRecordId !== id || openRecordType !== 'contractBoq') return;
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    next.delete('openType');
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--space-panel-gap)]" data-first-content={firstContentState({ isPending: isCascadePending, isError: isCascadeError })}>
      <div ref={setNoteHost} className="empty:hidden" />
      {isCascadePending && (
        <section aria-label={t('projectDetail.cascade.title', 'Contract')} className="min-w-0">
          <ListState variant="loading" rows={6} section={t('projectDetail.cascade.title', 'Contract')} holdClass="min-h-44" />
        </section>
      )}
      {/* Preserve the tools subtree while the summary siblings are inserted as cascade reads settle. */}
      {(isCascadeError || showSummary || contractTools) && (
        <section key="contract-summary-tools">
        <RecordSection
          headingId="pd-cascade"
          className="min-w-0"
          title={t('projectDetail.cascade.title', 'Contract')}
          actions={<>
              {showSummary && <HelpPopover subject={t('projectDetail.cascade.title', 'Contract')}>
                {t('projectDetail.cascade.percentOfContractSource', 'Computed as this stage value divided by the contract value.')}
              </HelpPopover>}
            </>}>
          {contractTools && <div className="mb-4 min-w-0">{contractTools}</div>}
          {isCascadeError && <ListState variant="error" section={t('projectDetail.cascade.title', 'Contract')} holdClass="min-h-44" retrying={cascadeHold.retrying} onRetry={() => { void boq.refetch(); void billing.refetch(); void orders.refetch(); }} />}
          {showSummary && <React.Fragment key="contract-summary-content">
          <ListFigureBandFrame as="ol" framed aria-label={t('projectDetail.cascade.title', 'Contract')}>
            <MoneyStep lead label={t('projectDetail.cascade.contract', 'Contract value')} {...cardMoney(contractValue)} caption={contractBasis} detail={bases.itemsAreContract ? t('projectDetail.cascade.source.contract', 'Source: priced contract lines (quantity × rate), excluding tax.') : t('projectDetail.cascade.source.contractFallback', 'Source: the project billing summary, excluding tax.')} />
            {hasReadingLayer && hasCustomerOrders && <>
              <MoneyStep label={t('projectDetail.cascade.ordered', 'Ordered')} {...cardMoney(ordered)} percentage={contractShare(ordered, bases.net)} detail={t('projectDetail.cascade.source.ordered', 'Source: contract allocation quantities × contract rates.')} />
              <MoneyStep label={t('projectDetail.cascade.delivered', 'Delivered')} {...cardMoney(delivered)} percentage={contractShare(delivered, bases.net)} detail={t('projectDetail.cascade.source.delivered', 'Source: quantities accepted on confirmed BASTs × contract rates.')} />
            </>}
            {canViewMoney && !projectFinances.isPending && <MoneyStep
              label={t('projectDetail.cascade.invoiced', 'Invoiced')}
              {...(contractInvoiceFigure.amount === null ? { value: '—' } : cardMoney(Number(contractInvoiceFigure.amount)))}
              percentage={invoiceRows.length > 0 ? invoicedShare : null}
              detail={t('projectDetail.cascade.source.invoiced', 'Invoices under the signed contract, in the contract currency and tax basis. Shown as unknown when an invoice currency or tax basis differs from the contract. The percentage is of the signed contract value.')}
            />}
            {canViewMoney && settlementReading !== null && !projectFinances.isPending && (settlement === null || settlement.balancesKnown) && <MoneyStep
              label={t('projectDetail.cascade.paid', 'Paid')}
              {...(settlement?.settled == null ? { value: '—' } : cardMoney(settlement.settled))}
              percentage={invoiceRows.length > 0 ? contractShare(settlement?.settled ?? null, bases.withTax) : null}
              {...(invoiceRows.length === 0 || settlement?.gross == null ? {} : {
                caption: t('projectDetail.cascade.paidOfInvoiced', 'of {{amount}} invoiced, including tax', { amount: cardMoney(settlement.gross).value, interpolation: { escapeValue: false } }),
                captionExact: t('projectDetail.cascade.paidOfInvoiced', 'of {{amount}} invoiced, including tax', { amount: tableMoney(settlement.gross), interpolation: { escapeValue: false } }),
              })}
              detail={t('projectDetail.cascade.source.paid', 'Source: invoice amount including tax, less the accounting balance outstanding.')}
            />}
          </ListFigureBandFrame>
          {canViewMoney && !projectFinances.isPending && settlementReading !== null && settlement === null && <p role="status" data-testid="contract-mixed-currency" className="mt-1 text-sm text-muted-foreground">{contractInvoiceFigure.amount === null ? t('projectDetail.cascade.mixedCurrencyNote', 'Invoiced and paid are left out because the invoices are not all in the project currency') : t('projectDetail.cascade.mixedCurrencyNotePaid', 'Paid is left out because the invoices are not all in the project currency')}</p>}
          {(hasCustomerOrders || (overdue ?? 0) > 0 || overdueUnknown) && <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            {hasCustomerOrders && (billableAmountUnavailable ? (
              <span className="inline-flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role={orderBillingHold.failed && !orderBillingHold.retrying ? 'alert' : 'status'}>
                {orderBillingHold.failed
                  ? <>{t('projectDetail.cascade.orderBillingError', 'The billable amount could not be loaded.')} <RetryButton retrying={orderBillingHold.retrying} onRetry={() => void orderBilling.refetch()} /></>
                  : incompleteMoneyOrder
                    ? t('projectDetail.cascade.orderBillingIncomplete', 'Can invoice is unavailable until the order value is complete.')
                    : t('projectDetail.cascade.orderBillingLoading', 'Can invoice is loading.')}
              </span>
            ) : <Tooltip content={t('projectDetail.cascade.source.canInvoice', 'Accepted quantity not yet claimed, priced at contract rates, plus remaining value on money-only orders.')}>
              <span className="inline-flex cursor-help items-center gap-2 tabular-nums">
                <span className="text-muted-foreground">{t('projectDetail.cascade.canInvoice', 'Can invoice')}</span>
                <strong className="font-semibold text-foreground">{tableMoney(canInvoice)}</strong>
              </span>
            </Tooltip>)}
            {((overdue ?? 0) > 0 || overdueUnknown) && <Tooltip content={overdueUnknown ? t('projectDetail.cascade.source.overdueUnknown', 'Unknown: overdue invoices are in more than one currency, so their balances are not added up.') : t('projectDetail.cascade.source.overdue', 'Sum of positive outstanding balances on invoices past their due date.')}>
              <span data-testid="contract-overdue" className="inline-flex cursor-help items-center gap-2 text-warning-foreground tabular-nums">
                <StatusPill variant="overdue" wrap={false}>{t('projectDetail.cascade.overdue', 'Overdue')}</StatusPill>
                <strong className="font-semibold">{overdue === null ? '—' : tableMoney(overdue)}</strong>
              </span>
            </Tooltip>}
          </div>}
          {((hasReadingLayer && hasCustomerOrders) || Boolean(billing.data && billing.data.dpBilled > 0)) && <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm tabular-nums text-muted-foreground">
            {hasReadingLayer && hasCustomerOrders && <Tooltip content={t('projectDetail.cascade.source.notOrderedValue', 'Source: unallocated contract quantity multiplied by its contract rate.') }><span className="cursor-help">{t('projectDetail.cascade.notOrdered', 'Not yet ordered')} <Figure className="text-foreground">{tableMoney(notYetOrdered)}</Figure></span></Tooltip>}
            {Boolean(billing.data && billing.data.dpBilled > 0) && <Tooltip content={t('projectDetail.cascade.source.downPayment', 'Source: project billing totals for down payment billed and recovered.') }><span className="cursor-help">· {t('projectDetail.cascade.downPaymentSummary', 'Down payment {{billed}} · recovered {{recovered}}', {
              billed: tableMoney(billing.data!.dpBilled),
              recovered: tableMoney(billing.data!.dpRecovered),
              interpolation: { escapeValue: false },
            })}</span></Tooltip>}
          </p>}
          {billabilityDataReady && canViewMoney && hasCustomerOrders && (
            <section className="mt-4 border-t border-border pt-4" aria-labelledby="pd-before-bill">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                <h3 id="pd-before-bill" className="text-base font-semibold text-foreground">
                  {t('projectDetail.cascade.beforeBill', 'Billing')}
                </h3>
                {orderStepAction && (
                  <Link className="touch-target ml-auto inline-flex min-h-11 items-center rounded-sm font-medium text-primary-text underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={orderStepAction.to}>
                    {orderStepAction.label}
                  </Link>
                )}
              </div>
              {canInvoice === 0 && billabilityReason && (
                <p role="status" className="mt-2 text-control text-muted-foreground" data-testid="billability-reason">
                  {billabilityReason}
                </p>
              )}
              <ol aria-label={t('projectDetail.cascade.billingSteps', 'Billing steps')} className="mt-4 divide-y divide-border">
                {billabilitySteps.map((step) => (
                  <li key={step.id} aria-label={step.label} data-testid={`billability-step-${step.id}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-2 text-control">
                    {step.action ? (
                      <Link className="touch-target inline-flex min-h-11 items-center rounded-sm font-medium text-primary-text underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" to={step.action.to}>
                        {step.action.label}
                      </Link>
                    ) : <span className="min-w-0 break-words font-medium text-foreground">{step.label}</span>}
                    {(() => {
                      const { icon: StateIcon, className } = BILLABILITY_STATE_ICONS[step.state];
                      const stateLabel = step.state === 'done'
                        ? t('projectDetail.cascade.done', 'Done')
                        : step.state === 'not-needed'
                          ? t('projectDetail.cascade.notNeeded', 'None')
                          : t('projectDetail.cascade.needed', 'Missing');
                      return (
                        <span className={`ml-auto inline-flex shrink-0 items-center gap-1.5 ${className}`}>
                          <StateIcon aria-hidden="true" className="size-4" />
                          <span>{stateLabel}</span>
                        </span>
                      );
                    })()}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {invoiceFiguresMissing && !children && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role={invoices.isError ? 'alert' : 'status'}>
              <span>{invoices.isError
                ? t('projectDetail.cascade.invoiceError', 'Invoice figures could not be loaded.')
                : invoices.isPending
                  ? t('projectDetail.cascade.invoiceLoading', 'Invoice figures are loading.')
                  : t('projectDetail.cascade.partialPaymentNote', 'Paid and unpaid amounts will appear once the accounting system reports an invoice balance.')}</span>
              {invoices.isError && <button type="button" className="touch-target min-h-8 rounded-sm text-primary-text underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void invoices.refetch()}>
                {t('common.retry', 'Retry')}
              </button>}
            </p>
          )}
          </React.Fragment>}
        </RecordSection>
        </section>
      )}

      {lowerReady && canViewMoney && !isCascadeError && <ProjectDrawdown key={project.id} projectId={project.id} />}

      {(lowerReady || openWorkOrder || workOrderStarted) && !isCascadeError && children && (
        <ContractNoteHostContext.Provider value={noteHost}>
          <WhenNearViewport force={openWorkOrder || workOrderStarted}>{children}</WhenNearViewport>
        </ContractNoteHostContext.Provider>
      )}

      {!isCascadeError && hasReadingLayer && unorderedRows.length > 0 && (() => {
        const columns: Column<UnorderedLine>[] = [
          { key: 'item', header: t('projectDetail.cascade.colItem', 'Item'), kind: 'primary', rowHeader: true, size: 560,
            cell: (line) => <span>{line.item.item_code && <span className="mr-2 text-sm text-muted-foreground"><MatchedCode value={line.item.item_code} /></span>}<MatchedText value={line.item.description} /></span> },
          { key: 'contract', header: t('projectDetail.cascade.colContract', 'Contract'), align: 'num', kind: 'number',
            cell: (line) => <Tooltip content={t('projectDetail.cascade.source.contractQuantity', 'Source: priced contract line quantity.') }><span className="cursor-help tabular-nums">{qty(Number(line.item.quantity))} {line.item.unit}</span></Tooltip>,
            exportValue: (line) => Number(line.item.quantity) },
          // With no customer order, Ordered would read 0 and Remaining the whole contract: both repeat the Contract column.
          ...(hasCustomerOrders ? ([
            { key: 'ordered', header: t('projectDetail.cascade.colOrdered', 'Ordered'), align: 'num', kind: 'number',
              cell: (line) => <Tooltip content={t('projectDetail.cascade.source.customerOrderQuantities', 'Source: quantities allocated to customer orders.') }><span className="cursor-help tabular-nums">{qty(Number(line.item.quantity) - line.balance)} {line.item.unit}</span></Tooltip>,
              exportValue: (line) => Number(line.item.quantity) - line.balance },
            { key: 'left', header: t('projectDetail.cascade.colLeft', 'Remaining'), align: 'num', kind: 'number',
              cell: (line) => <Tooltip content={t('projectDetail.cascade.source.leftToOrder', 'Contract quantity less quantities already allocated to customer orders.') }><span data-testid={`contract-balance-${line.item.id}`} className="cursor-help tabular-nums font-semibold">{qty(line.balance)} {line.item.unit}</span></Tooltip>,
              exportValue: (line) => line.balance },
          ] satisfies Column<UnorderedLine>[]) : []),
          ...(canViewMoney ? [{ key: 'value', header: t('projectDetail.cascade.colValue', 'Value'), align: 'num' as const, kind: 'money' as const,
            cell: (line: UnorderedLine) => <Tooltip content={t('projectDetail.cascade.unorderedValueFormula', 'Unordered contract quantity multiplied by its contract rate.') }><span className="cursor-help tabular-nums">{formatTableMoney(line.balance * Number(line.item.rate), project.currency)}</span></Tooltip>,
            exportValue: (line: UnorderedLine) => line.balance * Number(line.item.rate) }] : []),
        ];
        const menu = (line: UnorderedLine): RowMenuItem[] => [
          { label: t('projectDetail.cascade.viewQuantityHistory', 'View quantity history'), onClick: () => openBoqLine(line) },
        ];
        return (
          <section aria-labelledby="pd-not-ordered" className="panel-card min-w-0">
            <CardHead level={3} id="pd-not-ordered">{linesTitle}</CardHead>
            <CardPad className="pt-0">
            <ContractLineSearch rows={unorderedRows} fields={UNORDERED_SEARCH_FIELDS}>
              {(view) => !linesReady ? <ListState variant="loading" shape="table" rows={6} /> : (
                <>
                  {view.control && <div className="mb-2 flex flex-col gap-1">{view.control}{view.count}</div>}
                  <DataTable<UnorderedLine>
                    embedded
                    rows={view.rows}
                    columns={columns}
                    rowKey={(line) => line.key}
                    rowLabel={(line) => t('projectDetail.cascade.openUnorderedLine', 'Open {{item}} quantity history', { item: line.item.description })}
                    accessibleName={linesTitle}
                    onActivate={openBoqLine}
                    rowMenu={menu}
                    cardBelow={720}
                    tableId="project-detail-not-yet-ordered"
                    state={view.noMatch ? 'empty' : undefined}
                    filteredEmpty={view.filteredEmpty}
                    {...view.paging}
                  />
                </>
              )}
            </ContractLineSearch>
            </CardPad>
          </section>
        );
      })()}

      {(lowerReady || ((openBillingRecord || billingStarted) && openRecordType !== 'billingClaim')) && !isCascadeError && timeAndMaterials && (
        <WhenNearViewport force={openBillingRecord || billingStarted}>{timeAndMaterials}</WhenNearViewport>
      )}

      {!isCascadeError && selectedUnorderedLine && <Drawer open width="lg" title={selectedUnorderedLine.item.description}
        subtitle={`${selectedUnorderedLine.item.item_code} · ${selectedUnorderedLine.item.unit}`}
        status={<StatusPill variant="neutral">{t('projectDetail.billing.boq.lineStatus', 'Contract line')}</StatusPill>}
        onClose={() => closeUnorderedLine(selectedUnorderedLine.key)}
        headerActions={<Link className={buttonClasses('outline', 'sm')} to={`/projects/${encodeURIComponent(project.id)}/billing`} onClick={() => closeUnorderedLine(selectedUnorderedLine.key)}>{t('projectDetail.drawer.openFullPage', 'Open full page')}</Link>}>
        <div className="flex flex-col gap-5 p-4">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <UnorderedFigure label={t('projectDetail.cascade.colContract', 'Contract')} value={`${qty(Number(selectedUnorderedLine.item.quantity))} ${selectedUnorderedLine.item.unit}`} detail={t('projectDetail.cascade.source.contractQuantity', 'Source: priced contract line quantity.')} />
            <UnorderedFigure label={t('projectDetail.cascade.colOrdered', 'Ordered')} value={`${qty(Number(selectedUnorderedLine.item.quantity) - selectedUnorderedLine.balance)} ${selectedUnorderedLine.item.unit}`} detail={t('projectDetail.cascade.source.customerOrderQuantities', 'Source: quantities allocated to customer orders.')} />
            <UnorderedFigure label={t('projectDetail.cascade.colLeft', 'Remaining')} value={`${qty(selectedUnorderedLine.balance)} ${selectedUnorderedLine.item.unit}`} detail={t('projectDetail.cascade.source.leftToOrder', 'Contract quantity less quantities already allocated to customer orders.')} />
            {canViewMoney && <UnorderedFigure label={t('projectDetail.cascade.colValue', 'Value')} value={formatTableMoney(selectedUnorderedLine.balance * Number(selectedUnorderedLine.item.rate), project.currency) ?? ''} detail={t('projectDetail.cascade.unorderedValueFormula', 'Unordered contract quantity multiplied by its contract rate.')} />}
          </dl>
          <section aria-labelledby="unordered-line-history">
            <h3 id="unordered-line-history" className="mb-2 text-sm font-semibold">{t('projectDetail.cascade.quantityHistory', 'Quantity history')}</h3>
            {selectedUnorderedLine.allocations.length === 0 ? <p className="text-sm text-muted-foreground">{t('projectDetail.cascade.noQuantityHistory', 'No customer order quantities yet.')}</p> : <ul className="divide-y divide-border text-sm">
              {selectedUnorderedLine.allocations.map((allocation) => {
                const order = orders.data?.find((candidate) => candidate.id === allocation.workOrderId);
                return <li key={allocation.workOrderId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{order?.wo_number ?? order?.title ?? allocation.workOrderId}</span>
                  <Tooltip content={t('projectDetail.cascade.source.lineOrdered', 'Source: quantity allocated to this work order.')}><span className="cursor-help tabular-nums">{qty(allocation.quantity)} {selectedUnorderedLine.item.unit}</span></Tooltip>
                </li>;
              })}
            </ul>}
          </section>
        </div>
      </Drawer>}

    </div>
  );
};

const UnorderedFigure: React.FC<{ label: string; value: string; detail: string }> = ({ label, value, detail }) => (
  <div><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 w-fit cursor-help"><Tooltip content={detail}><Figure>{value}</Figure></Tooltip></dd></div>
);

