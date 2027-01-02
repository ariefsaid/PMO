import { WithheldPrice } from '@/src/components/blocks/figures';
import { Avatar } from '@/src/components/blocks/Avatar';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/src/components/reui/badge';
import { timelineTone, type TimelineTone } from './timelineTone';
import { ActivityPanel } from '@/src/components/blocks/ActivityPanel';
import { ActivityTimeline, ActivityTimelineItem } from '@/src/components/blocks/ActivityTimeline';
import { Figure, FigureHiddenLine, useFigureReport, useFigureScope, type HiddenFigure } from '@/src/components/blocks/figures';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Icon } from '@/src/components/blocks/Icon';
import { formatCurrency, formatDay } from '@/src/lib/format';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import type { LedgerRow } from '@/src/lib/db/procurementLedger';
import type { ErpPurchaseRow } from '@/src/lib/repositories/erpPurchases';
import { useProjectBudget } from '@/src/hooks/useBudget';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useOrderReceiving } from '@/src/hooks/useOrderReceiving';
import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import { wholeBudgetInputs } from '@/src/lib/budget/wholeBudgetInputs';
import { useProjectCommittedSpend, useProjectReservedSpend } from '@/src/hooks/useProcurements';
import { usePermission } from '@/src/auth/usePermission';
import { procurementMoney, unpaidWithTax, type ProcurementMoneyKind } from '@/src/lib/procurement/procurementMoney';
import { stageDates, stageForStatus, type StageKey } from '@/src/lib/procurement/stage';
import { computeBudgetSignal } from '@/src/lib/procurement/computeBudgetSignal';
import { ProcurementFilesSubsection, type EmbeddedProcurementFile } from '../ProcurementFilesSubsection';
import { useProcurementFilesBatch } from '@/src/hooks/useProcurementFilesBatch';
import { procurementFileParentKey, type ProcurementFileParent } from '@/src/lib/db/procurementFiles';
import { recordStatusLabel } from '@/src/lib/procurement/recordStatusLabel';
import { statusLabel } from '@/src/lib/status/statusMap';

const STAGES: { key: StageKey; label: string; ordinal: number }[] = [
  { key: 'request', label: 'Request', ordinal: 0 },
  { key: 'order', label: 'Order', ordinal: 1 },
  { key: 'receive', label: 'Receive', ordinal: 2 },
  { key: 'pay', label: 'Pay', ordinal: 3 },
];

const phaseByType: Record<LedgerRow['type'], 'purchase_request' | 'rfq' | 'quotation' | 'purchase_order' | 'receipt' | 'invoice' | 'payment'> = {
  PR: 'purchase_request', RFQ: 'rfq', Quote: 'quotation', PO: 'purchase_order', GR: 'receipt', Invoice: 'invoice', Payment: 'payment',
};

const typeLabel: Record<LedgerRow['type'], string> = {
  PR: 'Purchase request', RFQ: 'Quote request', Quote: 'Quotation', PO: 'Purchase order', GR: 'Receipt', Invoice: 'Supplier invoice', Payment: 'Payment',
};

function showDate(value: string | null | undefined, missing = 'Date not recorded'): string {
  if (!value) return missing;
  const day = formatDay(value);
  return day === '—' ? missing : day;
}

function totalAmount(values: readonly (number | string | null | undefined)[]): number | null {
  if (values.length === 0) return null;
  let total = 0;
  for (const value of values) {
    if (value == null || !Number.isFinite(Number(value))) return null;
    total += Number(value);
  }
  return total;
}

export interface ProcurementStageTrackerProps {
  procurement: ProcurementDetail;
  linkedDocuments: readonly ErpPurchaseRow[];
  /** Invoices and payments are Finance's: an engineer sees the pay stage's count, never its amount. */
  isEngineer?: boolean;
  /** The received quantities cover every ordered line. Counted receipts are always stored as Partial, so their status cannot say it (#3090). */
  receivedInFull?: boolean;
}

export const ProcurementStageTracker: React.FC<ProcurementStageTrackerProps> = ({ procurement, linkedDocuments, isEngineer = false, receivedInFull = false }) => {
  const { t } = useTranslation('procurementRecord');
  const maySeePrices = useMaySeePrices(); // #2699
  const dates = stageDates(procurement, linkedDocuments.map((doc) => ({ doctype: doc.doctype, docDate: doc.docDate })));
  const current = STAGES.findIndex((stage) => stage.label === stageForStatus(procurement.status));
  const requests = procurement.purchase_requests.map((row) => row.amount);
  const orders = [
    ...procurement.purchase_orders.map((row) => row.amount),
    ...linkedDocuments.filter((doc) => doc.doctype === 'Purchase Order').map((doc) => doc.grandTotal),
  ];
  const receipts = procurement.receipts.length + linkedDocuments.filter((doc) => doc.doctype === 'Purchase Receipt').length;
  const invoices = [
    ...procurement.invoices.map((row) => row.amount),
    ...linkedDocuments.filter((doc) => doc.doctype === 'Purchase Invoice').map((doc) => doc.grandTotal),
  ];
  const payments = [
    ...procurement.payments.map((row) => row.amount),
    ...linkedDocuments.filter((doc) => doc.doctype === 'Payment Entry').map((doc) => doc.grandTotal),
  ];
  const rowsByStage: Record<StageKey, number> = {
    request: requests.length,
    order: orders.length,
    receive: receipts,
    pay: invoices.length + payments.length,
  };
  const amountByStage: Record<StageKey, number | null> = {
    request: totalAmount(requests),
    order: totalAmount(orders),
    receive: null,
    pay: totalAmount(invoices.length > 0 ? invoices : payments),
  };
  // Per order, its latest live receipt decides: a Complete receipt after a Partial one means that order has
  // arrived, but another order on the same purchase may still be owed. Receipts cancelled in the ERP are skipped.
  const latestByOrder = new Map<string, (typeof procurement.receipts)[number]>();
  for (const receipt of procurement.receipts) {
    if (receipt.erp_docstatus === 2 || receipt.erp_cancelled_at != null) continue;
    const key = receipt.po_id ?? '';
    const held = latestByOrder.get(key);
    const stamp = `${receipt.receipt_date ?? ''}|${receipt.created_at ?? ''}`;
    if (!held || stamp.localeCompare(`${held.receipt_date ?? ''}|${held.created_at ?? ''}`) >= 0) latestByOrder.set(key, receipt);
  }
  const partialReceive = !receivedInFull && [...latestByOrder.values()].some((receipt) => receipt.status === 'Partial');

  return (
    // Header band content: it sits on the header panel's inset, so it has no frame of its own.
    <section aria-label={t('stage.trackerLabel', 'Procurement stages')} data-testid="procurement-stage-tracker">
        <ol className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          {STAGES.map((stage, index) => {
            const count = rowsByStage[stage.key];
            // Payments are Finance's rows: an engineer reads the pay stage's state from the purchase's own status, never a count.
            const paidByStatus = stage.key === 'pay' && isEngineer && count === 0 && procurement.status === 'Paid';
            const done = (count > 0 || paidByStatus) && (index < current || (index === current && procurement.status === 'Paid'));
            const isCurrent = index === current && procurement.status !== 'Paid';
            const partial = stage.key === 'receive' && partialReceive;
            const date = dates[stage.key];
            const stageLabel = t(`stage.${stage.key}`, stage.label);
            const state = partial
              // A receipt count says nothing about how much of the order arrived (PU14): one partial receipt is not "1 of 1 received".
              ? t('stage.partlyReceived', 'Partly received')
              : paidByStatus
                ? t('stage.paid', 'Paid')
                : count > 0
                ? (() => {
                    if (stage.key === 'pay') {
                      return [
                        invoices.length > 0 ? `${invoices.length} ${invoices.length === 1 ? t('stage.invoice', 'invoice') : t('stage.invoices', 'invoices')}` : null,
                        // #3090: under "Payments" a lone invoice reads as paid, so the missing payment is said. Not to an engineer,
                        // who cannot read payments, and not on a purchase already marked Paid.
                        payments.length > 0 || (!isEngineer && procurement.status !== 'Paid') ? `${payments.length} ${payments.length === 1 ? t('stage.payment', 'payment') : t('stage.payments', 'payments')}` : null,
                      ].filter(Boolean).join(' · ');
                    }
                    const document = stage.key === 'request'
                      ? count === 1 ? t('stage.purchaseRequest', 'purchase request') : t('stage.purchaseRequests', 'purchase requests')
                      : stage.key === 'order'
                        ? count === 1 ? t('stage.purchaseOrder', 'order') : t('stage.purchaseOrders', 'orders')
                        : stage.key === 'receive'
                          ? count === 1 ? t('stage.receipt', 'receipt') : t('stage.receipts', 'receipts')
                          : invoices.length > 0
                            ? invoices.length === 1 ? t('stage.invoice', 'invoice') : t('stage.invoices', 'invoices')
                            : count === 1 ? t('stage.payment', 'payment') : t('stage.payments', 'payments');
                    return `${count} ${document}`;
                  })()
                : index < current && stage.key === 'request'
                  ? t('money.noPurchaseRequest', 'No purchase request: started at the order')
                  : index !== current
                    // A stage the purchase has not reached, or one it skipped, still says it holds no
                    // record — the tracker never drops a stage's state to a bare label (ADR-0093).
                    ? t('stage.notRecorded', 'Not recorded')
                    : '';
            const meta = [date ? showDate(date, t('timeline.dateMissing', 'Date not recorded')) : null, state].filter(Boolean).join(' · ');
            // The stage's amount reads on its own line, so it never wraps behind a dot.
            const stageAmount = maySeePrices && count > 0 && !partial && !(isEngineer && stage.key === 'pay') ? amountByStage[stage.key] : null;
            return (
              <li key={stage.key} aria-current={isCurrent ? 'step' : undefined} className="min-w-0">
                <div>
                  <span className={`mb-1 block text-sm font-semibold ${isCurrent ? 'text-foreground' : done ? 'text-success-text' : 'text-muted-foreground'}`}>{stageLabel}</span>
                  {/* O14: the current stage reads in neutral ink; blue stays reserved for the one main action. */}
                  <span aria-hidden="true" className={`block h-1.5 rounded-full ${partial ? 'bg-secondary' : done ? 'bg-success' : isCurrent ? 'bg-input' : 'bg-secondary'}`}>
                    {partial && <span className="block h-full w-1/2 rounded-full bg-success" />}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{meta}</p>
                {stageAmount != null && <p><Figure className="text-foreground">{formatCurrency(stageAmount, procurement.currency)}</Figure></p>}
              </li>
            );
          })}
        </ol>
    </section>
  );
};

type StageTrackerWithReceivedProps = Omit<ProcurementStageTrackerProps, 'receivedInFull'> & {
  /** The database returns quantities to purchasing users only; anyone else reads the latest receipt. */
  mayReadQuantities: boolean;
};

/** The tracker with the received quantities behind it, read only for a counted receipt: the one kind that names its order. */
export const StageTrackerWithReceived: React.FC<StageTrackerWithReceivedProps> = ({ mayReadQuantities, ...props }) => {
  const orderId = props.procurement.receipts.find((receipt) => receipt.status === 'Partial' && receipt.po_id)?.po_id;
  return mayReadQuantities && orderId ? <StageTrackerFromQuantities {...props} orderId={orderId} /> : <ProcurementStageTracker {...props} />;
};
const StageTrackerFromQuantities: React.FC<ProcurementStageTrackerProps & { orderId: string }> = ({ orderId, ...props }) => {
  // One order's read returns every line of the purchase, whichever order it was received on; nothing while counted receiving is off.
  const lines = useOrderReceiving(orderId).data?.lines ?? [];
  return <ProcurementStageTracker {...props} receivedInFull={lines.length > 0 && lines.every((line) => line.status === 'fully_received')} />;
};

export interface ProcurementMoneySummaryProps {
  procurement: ProcurementDetail;
  linkedDocuments: readonly ErpPurchaseRow[];
  isEngineer: boolean;
  budgetSignal?: React.ReactNode;
  /** The request total is left out when it equals this amount (the budget impact on the same band already shows it). */
  omitRequestedEqualTo?: number;
}

interface ProcurementBudgetSignalProps {
  projectId: string | null;
  totalValue: number;
  status: ProcurementDetail['status'];
  currency: string;
}

export const ProcurementBudgetSignal: React.FC<ProcurementBudgetSignalProps> = ({ projectId, totalValue, status, currency }) => {
  const { t } = useTranslation(['procurementRecord', 'procurement']);
  const may = usePermission();
  const scopedProjectId = may('view', 'procurement') ? projectId : null;
  const budget = useProjectBudget(scopedProjectId ?? '');
  const committed = useProjectCommittedSpend(scopedProjectId, true);
  const reserved = useProjectReservedSpend(scopedProjectId);
  const positions = useProjectBudgetPositions(scopedProjectId ? [scopedProjectId] : []);

  if (!scopedProjectId) return null;
  if (budget.isPending || committed.isPending || reserved.isPending || positions.isPending || committed.ownershipPending) {
    return <span className="text-sm font-normal text-muted-foreground">{t('money.budgetLoading', 'Budget signal loading')}</span>;
  }
  if (budget.isError || committed.isError || reserved.isError) {
    return <span className="text-sm font-normal text-muted-foreground">{t('money.budgetUnavailable', 'The project budget could not be loaded.')}</span>;
  }
  if (!budget.data) return <span className="text-sm font-normal text-muted-foreground">{t('money.noBudget', 'No active project budget')}</span>;

  if (!currency || !reserved.projectCurrency || !reserved.budgetCurrency ||
      currency !== reserved.projectCurrency || reserved.budgetCurrency !== reserved.projectCurrency) {
    return <span className="text-sm font-normal text-muted-foreground">{t('money.currencyUnavailable', 'Budget comparison unavailable for these currencies')}</span>;
  }

  // Spending and open orders come from the same readings as the approval panel (wholeBudgetInputs). The purchase is
  // already an order here, so it is counted in them and not subtracted again.
  const inputs = wholeBudgetInputs(positions.isError ? undefined : positions.data?.[scopedProjectId], committed, reserved.projectCurrency);
  if (inputs === null) {
    return <span className="text-control font-normal text-muted-foreground">{t('money.budgetLeftUnknown', 'Budget left not known yet')}</span>;
  }
  // Only spending unknown: the amount without it, under the approval panel's own wording and never as "Left in budget".
  const spendingKnown = inputs.spent !== null;
  let signal;
  try {
    signal = computeBudgetSignal({ budget: budget.data, spent: inputs.spent ?? 0, openOrders: inputs.openOrders, reserved: reserved.data ?? 0, totalValue, status, projectCurrency: reserved.projectCurrency, budgetCurrency: reserved.budgetCurrency, requestCurrency: currency });
  } catch {
    return <span className="text-sm font-normal text-muted-foreground">{t('money.amountUnavailable', 'Budget comparison unavailable for these amounts')}</span>;
  }
  const label = spendingKnown
    ? t('money.budgetLeft', 'Left in budget {{left}}', { left: formatCurrency(signal.afterRequest, currency) })
    : t('procurement:decisionSupport.leftWithoutSpending', { defaultValue: 'Without spending: {{amount}} left after orders, reserved and this purchase.', amount: formatCurrency(signal.afterRequest, currency) });
  const otherCurrencyNotice = (reserved.otherCurrencies ?? []).length ? t('money.otherCurrenciesExcluded', ' · Other currencies excluded from comparison') : '';
  // Over budget is an exception: red, like every over-budget figure.
  return <span className={`text-control font-normal ${signal.afterRequest < 0 ? 'text-destructive-text' : 'text-muted-foreground'}`}>{label}{otherCurrencyNotice}</span>;
};

// Amount names, never status words: the header's badge already says Requested / Paid (#2437, the status reads once).
const moneyLabels: Record<ProcurementMoneyKind, string> = {
  requested: 'Request total', ordered: 'Order total', invoiced: 'Invoiced', paid: 'Payments', unpaid: 'Unpaid',
};

/** The document a missing figure comes from, so the hidden-figures line cannot be read as the procurement total. */
const moneySources: Record<ProcurementMoneyKind, string> = {
  requested: 'purchase request', ordered: 'purchase order', invoiced: 'supplier invoice', paid: 'payment', unpaid: 'invoice balance',
};

export const ProcurementMoneySummary: React.FC<ProcurementMoneySummaryProps> = ({ procurement, linkedDocuments, isEngineer, budgetSignal, omitRequestedEqualTo }) => {
  const { t } = useTranslation('procurementRecord');
  const maySeePrices = useMaySeePrices(); // #2699
  const figureScope = useFigureScope();
  const moneyInput = {
    total_value: procurement.total_value,
    purchase_requests: procurement.purchase_requests.map((row) => ({ amount: row.amount })),
    purchase_orders: procurement.purchase_orders.map((row) => ({ amount: row.amount })),
    procurement_invoices: procurement.invoices.map((row) => ({ amount: row.amount, erp_outstanding_amount: row.erp_outstanding_amount })),
    payments: procurement.payments.map((row) => ({ amount: row.amount, status: row.status })),
    erpDocuments: linkedDocuments.map((doc) => ({ doctype: doc.doctype, grand_total: doc.grandTotal, outstanding_amount: doc.outstanding })),
  };
  const money = procurementMoney(moneyInput);
  // #3864: the Unpaid figure is what the next payment settles: the bills with the tax of an exclusive-tax bill, less the withheld tax and the payments.
  // A voided bill is not owed, so it leaves this figure with its tax. The other figures read the bills as they did before.
  const owed = unpaidWithTax({
    ...moneyInput,
    procurement_invoices: procurement.invoices.map((row) => ({
      amount: row.amount, voided_at: row.voided_at, tax_treatment: row.tax_treatment, tax_amount: row.tax_amount, withheld_amount: row.withheld_amount,
    })),
  });
  const unpaidAmount = owed && !money.unpaid.unknown ? owed.amount : money.unpaid.amount;
  const unpaidTaxed = owed !== null && owed.breakdown && owed.tax > 0;
  // One whole sentence for each shape of the sum, so that a translator can reorder it.
  const unpaidSum = () => {
    if (!owed?.breakdown || (owed.tax <= 0 && owed.withheld <= 0)) return null;
    const show = (value: number) => formatCurrency(value, procurement.currency);
    const values = { net: show(owed.net), tax: show(owed.tax), withheld: show(owed.withheld), paid: show(owed.paid) };
    if (owed.withheld <= 0) return owed.paid > 0 ? t('money.unpaidSum', 'Before tax {{net}} + tax {{tax}} − paid {{paid}}', values) : t('money.unpaidSumNoPaid', 'Before tax {{net}} + tax {{tax}}', values);
    if (owed.tax <= 0) return owed.paid > 0 ? t('money.unpaidSumInvoicedWithheld', 'Invoiced {{net}} − withheld tax {{withheld}} − paid {{paid}}', values) : t('money.unpaidSumInvoicedWithheldNoPaid', 'Invoiced {{net}} − withheld tax {{withheld}}', values);
    return owed.paid > 0 ? t('money.unpaidSumWithheld', 'Before tax {{net}} + tax {{tax}} − withheld tax {{withheld}} − paid {{paid}}', values) : t('money.unpaidSumWithheldNoPaid', 'Before tax {{net}} + tax {{tax}} − withheld tax {{withheld}}', values);
  };
  const requestedStartedLater = procurement.purchase_requests.length === 0 && (
    procurement.purchase_orders.length + procurement.invoices.length + procurement.payments.length + linkedDocuments.length > 0
  );
  // #3183: a payment settles the bill with its tax, while every other figure here is before tax. Say how much of the
  // payments the tax is, so the numbers add up on screen. Only live bills whose stated amount excludes the tax count.
  const billTax = procurement.invoices
    .filter((row) => !row.voided_at && row.tax_treatment === 'exclusive')
    .reduce((sum, row) => sum + Number(row.tax_amount ?? 0), 0);
  const kinds: ProcurementMoneyKind[] = isEngineer
    ? ['requested', 'ordered']
    : ['unpaid', 'requested', 'ordered', 'invoiced', 'paid'];
  const outstandingInvoices = linkedDocuments
    .filter((doc) => doc.doctype === 'Purchase Invoice' && (doc.outstanding ?? 0) > 0 && doc.dueDate)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  const nextDueDate = outstandingInvoices[0]?.dueDate;
  const dueDay = nextDueDate ? Date.UTC(Number(nextDueDate.slice(0, 4)), Number(nextDueDate.slice(5, 7)) - 1, Number(nextDueDate.slice(8, 10))) : null;
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const overdueDays = dueDay != null && dueDay < todayUtc ? Math.floor((todayUtc - dueDay) / 86_400_000) : 0;

  // A figure with no value is not drawn (never "—" or 0): a source amount that is missing is reported once, in the
  // page's hidden-figures line; one that simply does not exist yet (nothing ordered, nothing paid) says nothing.
  const shown = kinds.flatMap<{ kind: ProcurementMoneyKind; hidden: boolean }>((kind) => {
    const figure = kind === 'unpaid' ? { ...money.unpaid, amount: unpaidAmount } : money[kind];
    const absent = figure.amount == null && !figure.unknown;
    // #2345 row 6: a purchase that started later (at the order stage) expects no request amount, so
    // "no request" is not a hidden figure — this check must precede the unknown check below, or the
    // missing-PR unknown is reported as a missing figure that was never expected.
    if (kind === 'requested' && requestedStartedLater) return [];
    if (kind === 'requested' && omitRequestedEqualTo != null && figure.amount === omitRequestedEqualTo) return [];
    if (figure.unknown) return [{ kind, hidden: true }];
    if (absent) return [];
    // Nothing owed is not a figure either: "Unpaid 0" on a request says nothing.
    if (kind === 'unpaid' && (figure.amount ?? 0) <= 0) return [];
    return [{ kind, hidden: false }];
  });
  useFigureReport(shown.filter((entry) => entry.hidden).map<HiddenFigure>((entry) => ({
    label: t(`money.${entry.kind}`, moneyLabels[entry.kind]),
    reason: t('money.sourceMissing', '{{figure}} amount not recorded', { figure: t(`money.source.${entry.kind}`, moneySources[entry.kind]) }),
  })));
  const visible = shown.filter((entry) => !entry.hidden);
  // The record's one hidden-figures line lives here, so any figure hidden on the record keeps this block.
  const anyHidden = shown.some((entry) => entry.hidden) || (figureScope?.hidden.length ?? 0) > 0;
  // No figure, no hidden figure and no budget line: no empty block.
  if (!maySeePrices) return <section data-testid="procurement-money-summary" className="@container"><WithheldPrice /></section>;
  if (visible.length === 0 && !anyHidden && !budgetSignal && !isEngineer) return null;
  // When another panel (e.g. Budget impact) already owns the figures and only a hidden-figures line remains,
  // show that line directly without an empty "Money" heading above it.
  if (visible.length === 0 && !budgetSignal && !isEngineer && omitRequestedEqualTo != null) {
    return (
      <section data-testid="procurement-money-summary" className="@container">
        <FigureHiddenLine compact className="text-control text-muted-foreground" />
      </section>
    );
  }

  // Header band content (after the stage track): label, budget line, figures, then the hidden-figures line it reports.
  return (
    <section data-testid="procurement-money-summary" aria-labelledby="procurement-money-heading" className="@container">
      <h2 id="procurement-money-heading" className="text-control font-semibold text-foreground">{t('money.title', { defaultValue: 'Money · {{currency}}, before tax', currency: procurement.currency })}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t('recordFrame.money', 'Requests, orders, invoices and payments.')}</p>
      {budgetSignal != null && budgetSignal !== false && <p className="mt-3 text-control font-normal text-muted-foreground">{budgetSignal}</p>}
      {visible.length > 0 && (
          <div className="mt-3 flex flex-col gap-y-4 @md:flex-row @md:flex-wrap @md:items-end @md:gap-x-8 @md:gap-y-4">
            {visible.map(({ kind }) => {
              const figure = kind === 'unpaid' ? { ...money.unpaid, amount: unpaidAmount } : money[kind];
              return (
                <div key={kind}>
                  <p className="mb-1 text-control font-medium text-foreground">{kind === 'unpaid' && unpaidTaxed ? t('money.unpaidWithTax', 'Unpaid (with tax)') : t(`money.${kind}`, moneyLabels[kind])}</p>
                  <p>
                    <Figure className="whitespace-nowrap text-foreground">
                      {formatCurrency(figure.amount ?? 0, procurement.currency)}
                    </Figure>
                  </p>
                  {kind === 'paid' && billTax > 0 && (figure.amount ?? 0) > 0 && <p className="mt-0.5 text-control text-muted-foreground" data-testid="money-paid-tax">{t('money.paidIncludesTax', 'Includes {{tax}} tax', { tax: formatCurrency(billTax, procurement.currency) })}</p>}
                  {kind === 'unpaid' && unpaidSum() && <p className="mt-0.5 text-control text-muted-foreground" data-testid="money-unpaid-sum">{unpaidSum()}</p>}
                  {kind === 'unpaid' && nextDueDate && <p className={`mt-0.5 text-control ${overdueDays > 0 ? 'font-medium text-destructive' : 'text-muted-foreground'}`}>
                    {overdueDays > 0
                      ? t('money.overdue', { defaultValue: 'Overdue {{days}} days · due {{date}}', days: overdueDays, date: showDate(nextDueDate) })
                      : t('money.due', { defaultValue: 'Due {{date}}', date: showDate(nextDueDate) })}
                  </p>}
                </div>
              );
            })}
          </div>
      )}
      {isEngineer && <p className="mt-3 text-control text-muted-foreground">{t('money.financeOnly', 'Invoices and payments are handled by Finance.')}</p>}
      {/* "N figures hidden · Why" sits under the figures it reports on, never on the page background. */}
      <FigureHiddenLine compact className="mt-3 text-control text-muted-foreground" />
    </section>
  );
};

type TimelineIcon = 'plus' | 'up' | 'check' | 'x' | 'dollar' | 'doc' | 'cart' | 'inbox' | 'invoices' | 'payments';

type TimelineEntry = {
  id: string;
  date: string | null;
  label: string;
  number?: string | null;
  facts?: string[];
  amount?: number | null;
  currency?: string | null;
  note?: string | null;
  actor?: string | null;
  source: 'raised' | 'status' | 'procurement' | 'accounting-system';
  icon: TimelineIcon;
  approval?: boolean;
  statusBadge?: string | null;
  tone?: TimelineTone;
  overdueDays?: number;
  ledger?: LedgerRow;
  erp?: ErpPurchaseRow;
};

function overdueDays(value: string | null | undefined): number {
  if (!value) return 0;
  const due = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(due.getTime())) return 0;
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueDay = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  return dueDay < today ? Math.floor((today - dueDay) / 86_400_000) : 0;
}

export interface ProcurementTimelineProps {
  procurement: ProcurementDetail;
  ledgerRows: readonly LedgerRow[];
  linkedDocuments: readonly ErpPurchaseRow[];
  isEngineer: boolean;
  canWriteFiles: boolean;
  canWriteRequestFiles?: boolean;
  uploadedById: string | null;
  onFullHistory: () => void;
  focusedRecordId?: string;
  workOrderLinks?: Record<string, { id: string; label: string }>;
  /** `section` (default): a record section in the page body. `panel`: the activity panel in the side column. */
  variant?: 'section' | 'panel';
}

const NO_PARENTS: readonly ProcurementFileParent[] = [];

export const ProcurementTimeline: React.FC<ProcurementTimelineProps> = ({ procurement, ledgerRows, linkedDocuments, isEngineer, canWriteFiles, canWriteRequestFiles = false, uploadedById, onFullHistory, focusedRecordId, workOrderLinks = {}, variant = 'section' }) => {
  const { t } = useTranslation('procurementRecord');
  const maySeePrices = useMaySeePrices(); // #2699
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedFilter = searchParams.get('timeline');
  const filter: 'all' | 'financial' | 'has-file' = requestedFilter === 'financial' || requestedFilter === 'has-file' ? requestedFilter : 'all';
  const setFilter = (value: 'all' | 'financial' | 'has-file') => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    if (value === 'all') next.delete('timeline'); else next.set('timeline', value);
    return next;
  }, { replace: true });
  useEffect(() => { if (focusedRecordId) document.getElementById(`cost-${focusedRecordId}`)?.scrollIntoView?.({ block: 'center' }); }, [focusedRecordId]);
  const entries = useMemo(() => {
    const raisedEntry: TimelineEntry = {
      id: `raised-${procurement.id}`,
      date: procurement.created_at,
      label: t('timeline.procurementRaised', 'Procurement raised'),
      actor: procurement.requested_by?.full_name ?? null,
      source: 'raised',
      icon: 'plus',
      statusBadge: t('recordFrame.note', 'Note'), tone: 'info',
    };
    const statusEntries: TimelineEntry[] = procurement.statusEvents.map((event) => {
      const joined = event as typeof event & { actor?: { full_name?: string | null } | null };
      const destination = event.to_status === 'Approved' ? t('timeline.approved', 'Approved')
        : event.to_status === 'Rejected' ? t('timeline.returnedRejected', 'Returned or rejected')
          : event.to_status === 'Cancelled' ? t('timeline.cancelled', 'Cancelled')
            : event.to_status === 'Requested' ? t('timeline.submitted', 'Submitted for approval')
              : event.to_status === 'Paid' ? t('timeline.paid', 'Paid')
                // Any other step reads by the shared status name, so a Bahasa reader never meets the stored English value.
                : statusLabel('procurement', String(event.to_status), t);
      const icon: TimelineIcon = event.to_status === 'Approved' ? 'check'
        : event.to_status === 'Requested' ? 'up'
          : event.to_status === 'Paid' ? 'dollar'
            : event.to_status === 'Rejected' || event.to_status === 'Cancelled' ? 'x'
              : 'doc';
      return {
        id: `status-${event.id}`, date: event.created_at, label: destination, note: event.notes,
        actor: joined.actor?.full_name ?? null, source: 'status', icon,
        approval: event.to_status === 'Approved', tone: timelineTone(String(event.to_status)),
      };
    });
    const recordEntries: TimelineEntry[] = ledgerRows
      .map((row) => ({
        id: row.id, date: row.date, label: t(`timeline.record.${row.type}`, typeLabel[row.type]), number: row.systemNumber,
        facts: [
          row.externalRef,
          // A payment names the supplier bill it was recorded against (stored link only); an older payment with no link says nothing.
          row.paidBill?.kind === 'named' ? t('timeline.paysBill', { defaultValue: 'Pays bill {{bill}}', bill: row.paidBill.label })
            : row.paidBill?.kind === 'unavailable' ? t('timeline.paysBillUnavailable', 'Bill not available to show') : null,
          row.groupRef, row.fileCount ? `${row.fileCount} ${t('timeline.files', 'files')}` : null,
        ].filter((fact): fact is string => Boolean(fact)),
        amount: !maySeePrices || (isEngineer && (row.type === 'Invoice' || row.type === 'Payment')) ? null : row.amount,
        currency: row.currency, source: 'procurement', ledger: row, statusBadge: recordStatusLabel(t, row.status), tone: timelineTone(row.status),
        icon: row.type === 'PO' ? 'cart' : row.type === 'GR' ? 'inbox' : row.type === 'Invoice' ? 'invoices' : row.type === 'Payment' ? 'payments' : 'doc',
      }));
    const erpEntries: TimelineEntry[] = linkedDocuments
      .filter((doc) => !(isEngineer && (doc.doctype === 'Purchase Invoice' || doc.doctype === 'Payment Entry')))
      .map((doc) => ({
        id: `erp-${doc.id}`, date: doc.docDate, label: doc.doctype === 'Purchase Invoice' ? t('timeline.supplierInvoice', 'Supplier invoice') : doc.doctype === 'Purchase Receipt' ? t('timeline.receipt', 'Receipt') : doc.doctype === 'Purchase Order' ? t('timeline.order', 'Order') : t('timeline.payment', 'Payment'), number: doc.name,
        facts: [doc.supplier, doc.billNo ? `${t('timeline.supplierReference', 'Supplier reference')} ${doc.billNo}` : null].filter((fact): fact is string => Boolean(fact)),
        amount: isEngineer || !maySeePrices ? null : doc.grandTotal,
        currency: doc.currency, source: 'accounting-system', erp: doc, statusBadge: /^overdue$/i.test(doc.erpStatus ?? '') ? null : doc.erpStatus, tone: timelineTone(doc.erpStatus), overdueDays: (doc.outstanding ?? 0) > 0 ? overdueDays(doc.dueDate) : 0,
        icon: doc.doctype === 'Purchase Order' ? 'cart' : doc.doctype === 'Purchase Receipt' ? 'inbox' : doc.doctype === 'Purchase Invoice' ? 'invoices' : 'payments',
      }));
    return [raisedEntry, ...statusEntries, ...recordEntries, ...erpEntries]
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.id.localeCompare(b.id));
  }, [procurement.created_at, procurement.id, procurement.requested_by?.full_name, procurement.statusEvents, ledgerRows, linkedDocuments, isEngineer, maySeePrices, t]);
  const visible = entries.filter((entry) => filter === 'all'
    || (filter === 'financial' ? Boolean(entry.ledger?.financial || entry.erp) : (entry.ledger?.fileCount ?? 0) > 0));
  // The purchase already embeds its records' files. Reuse them in the timeline; only older callers
  // that supplied records without an embedded list need the fallback batch when an entry opens.
  const embeddedFiles = useMemo(() => {
    const result = new Map<string, EmbeddedProcurementFile[]>();
    const groups = [
      ['purchase_request', procurement.purchase_requests], ['rfq', procurement.rfqs],
      ['quotation', procurement.quotations], ['purchase_order', procurement.purchase_orders],
      ['receipt', procurement.receipts], ['invoice', procurement.invoices], ['payment', procurement.payments],
    ] as const;
    for (const [phase, records] of groups) {
      for (const record of records ?? []) {
        const withFiles = record as typeof record & { files?: EmbeddedProcurementFile[] };
        if (withFiles.files) result.set(procurementFileParentKey(phase, record.id), withFiles.files);
      }
    }
    return result;
  }, [procurement]);
  const fileParents = useMemo(
    () => entries.flatMap((entry) => {
      if (!entry.ledger) return [];
      const phase = phaseByType[entry.ledger.type];
      const parentId = entry.ledger.recordId;
      return embeddedFiles.has(procurementFileParentKey(phase, parentId)) ? [] : [{ phase, parentId }];
    }),
    [entries, embeddedFiles],
  );
  // Closed entries read nothing: the files (and the upload destination their panel resolves) start when an entry first
  // opens — or at once when the page opened on a focused record, whose entry is already open.
  const [filesWanted, setFilesWanted] = useState(Boolean(focusedRecordId));
  const filesBatch = useProcurementFilesBatch(procurement.id, filesWanted ? fileParents : NO_PARENTS);

  const fullHistory = <button type="button" onClick={onFullHistory} className="shrink-0 text-sm font-medium text-primary-text underline underline-offset-2">{t('timeline.fullHistory', 'Full history')}</button>;
  const filters = (
    <div role="group" aria-label={t('timeline.filterLabel', 'Timeline filter')} className="mb-3 flex flex-wrap gap-1.5">
      {(['all', 'financial', 'has-file'] as const).map((value) => {
        const active = filter === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => setFilter(value)}
            className={[
              'inline-flex h-7 items-center rounded-badge border px-2.5 text-sm font-medium transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              active
                ? 'border-border bg-secondary text-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground',
            ].join(' ')}
          >
            {value === 'all' ? t('timeline.all', 'All') : value === 'financial' ? t('timeline.financial', 'Financial') : t('timeline.hasFile', 'Has file')}
          </button>
        );
      })}
    </div>
  );
  const rows = visible.length === 0 ? <p className="py-4 text-sm text-muted-foreground">{t('timeline.empty', 'No activity recorded yet.')}</p> : (
    <ActivityTimeline>
      {visible.map((entry) => (
        <ActivityTimelineItem
          key={entry.id}
          id={entry.ledger ? `cost-${entry.ledger.recordId}` : undefined}
          data-testid="procurement-timeline-row"
          icon={<Icon name={entry.icon} />}
          tone={entry.tone ?? 'neutral'}
        >
          <details open={Boolean(focusedRecordId && entry.ledger?.recordId === focusedRecordId) || undefined} onToggle={(event) => { if (event.currentTarget.open) setFilesWanted(true); }}>
            <summary className="block cursor-pointer list-none rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              <span className="flex items-baseline justify-between gap-x-3">
                <span className="min-w-0 text-sm font-medium">{entry.label}{entry.number ? <span className="ml-1 record-id text-foreground">{entry.number}</span> : null}{entry.statusBadge && <Badge className="ml-1.5 font-normal" variant={entry.tone === 'success' ? 'success-light' : entry.tone === 'warning' ? 'warning-light' : entry.tone === 'info' ? 'info-light' : 'secondary'}>{entry.statusBadge}</Badge>}</span>
                {entry.amount != null && entry.currency && !isEngineer && maySeePrices && (
                  <Figure className="whitespace-nowrap">{formatCurrency(Number(entry.amount), entry.currency)}</Figure>
                )}
              </span>
              <span className="block text-support text-muted-foreground">{showDate(entry.date, t('timeline.dateMissing', 'Date not recorded'))}</span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                {entry.actor && <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Avatar name={entry.actor} size="xs" decorative fallback="" />
                  <span>{entry.actor}</span>
                </span>}
                {entry.facts?.map((fact) => <span key={fact}>{fact}</span>)}
                {entry.note && <span>{entry.note}</span>}
                {entry.source === 'accounting-system' && <span>{t('timeline.fromAccounting', 'from accounting system')}</span>}
              </span>
            </summary>
            <div className="mt-2 border-l border-border pl-3 text-sm text-muted-foreground">
              {entry.erp && <dl className="mb-2 grid grid-cols-2 gap-x-4 gap-y-1"><dt>{t('details.supplier', 'Supplier')}</dt><dd>{entry.erp.supplier ?? '—'}</dd><dt>{t('timeline.status', 'Status')}</dt><dd>{entry.erp.erpStatus ?? '—'}</dd><dt>{t('timeline.dueDate', 'Due date')}</dt><dd>{showDate(entry.erp.dueDate, t('timeline.dateMissing', 'Date not recorded'))}{entry.overdueDays ? ` · ${t('timeline.overdue', { defaultValue: 'Overdue {{days}} days', days: entry.overdueDays })}` : ''}</dd></dl>}
              {entry.ledger && <>
                {workOrderLinks[entry.ledger.recordId] && <p>{t('timeline.workOrder', 'Work order')} · <Link className="underline" to={`/work-orders/${workOrderLinks[entry.ledger.recordId].id}`}>{workOrderLinks[entry.ledger.recordId].label}</Link></p>}
                {entry.ledger.groupRef && <p>{t('timeline.groupRef', 'Group ref')} · {entry.ledger.groupRef}</p>}
                {(() => {
                  const phase = phaseByType[entry.ledger.type];
                  const canWrite = canWriteFiles || (phase === 'purchase_request' && canWriteRequestFiles);
                  // The attach action stays mounted for a writer, as a closed entry offered it before the read cut; the reads wait for an open.
                  if (!filesWanted && !canWrite) return null;
                  const key = procurementFileParentKey(phase, entry.ledger.recordId);
                  const files = embeddedFiles.get(key) ?? filesBatch.data?.[key];
                  return <ProcurementFilesSubsection phase={phase} parentId={entry.ledger.recordId} procurementId={procurement.id} deferReads={!filesWanted} canWrite={canWrite} canRemove={canWriteFiles} uploadedById={uploadedById} files={files ?? []} loading={files === undefined && !filesBatch.isError} failed={files === null || (files === undefined && filesBatch.isError)} />;
                })()}
              </>}
            </div>
          </details>
        </ActivityTimelineItem>
      ))}
    </ActivityTimeline>
  );

  if (variant === 'panel') {
    return (
      <ActivityPanel data-testid="procurement-timeline" title={t('timeline.title', 'Timeline')} description={t('recordFrame.timeline', 'Status changes and recorded documents.')} countLabel={t('recordFrame.eventCount', { count: visible.length, defaultValue: '{{count}} events' })} actions={fullHistory}>
        {filters}
        {rows}
      </ActivityPanel>
    );
  }
  return (
    <RecordSection data-testid="procurement-timeline" title={t('timeline.title', 'Timeline')} actions={fullHistory}>
      {filters}
      {rows}
    </RecordSection>
  );
};
