import { BillingReconciliation } from './BillingReconciliation';
import { ProjectMoneyScopeContext, useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Figure, TaxBasisLabel } from '@/src/components/blocks/figures';
import { Combobox, SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { formatCurrency, formatNumberExact, formatNumberWhole, currencySymbol } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import {
  isOverCommitmentRefusal,
  type WorkOrderPatch,
  type WorkOrderRow,
  type WorkOrderStatus,
} from '@/src/lib/db/workOrders';
import { useProjectWorkOrders, useWorkOrderMutations } from '@/src/hooks/useWorkOrders';
import { useWorkOrderAcceptanceAge, useWorkOrderBilling } from '@/src/hooks/useWorkOrderBilling';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { useBoqItems, useProgressBillingMutations, useProjectBilling, useProjectClaims } from '@/src/hooks/useProgressBilling';
import { useStagesIncompleteReason } from '@/src/hooks/useBillingStages';
import { useDocuments } from '@/src/hooks/useDocuments';
import {
  useWorkOrderAcceptanceMutations, useWorkOrderAcceptances, useProjectWorkOrderLines,
} from '@/src/hooks/useWorkOrderAcceptances';
import type { WorkOrderAcceptanceWithLines, WorkOrderLineRow } from '@/src/lib/db/workOrderAcceptances';
import type { ProgressAssessmentInput, ProgressClaimWithInvoice } from '@/src/lib/db/progressBilling';
import { summarizeBilling, type AllocationFacts, type ContractLineFacts } from '@/src/lib/progressBilling';
import { useErpItemOptions } from '@/src/hooks/useErpItemOptions';
import { useSalesInvoices } from '@/src/hooks/useRevenue';
import { PROGRESS_RECORDABLE_PROJECT_STATUSES } from '@/src/lib/dashboardConstants';
import { useRevenueMode } from '@/src/hooks/useRevenueMode';
import { useOwnershipCacheSynced, useRevenueRouteReady } from '@/src/hooks/useOwnershipCacheSync';
import {
  canInvoiceWorkOrder,
  summarizeProjectWorkOrderBilling,
} from '@/src/lib/workOrderBilling';
import {
  basisNote,
  type InvoiceWithWorkOrder,
  type OrderLineView,
  type PendingTransition,
} from './workOrdersTabFigures';
import WorkOrderCustomerOrderCard from './WorkOrderCustomerOrderCard';
import { ContractOrderReadsProvider } from '@/src/components/contract/ContractOrderReads';
import { WorkOrderAlertCountsProvider } from './WorkOrderAheadBadge';
import WorkOrdersDraftOrders from './WorkOrdersDraftOrders';
import { WorkOrderLinkNote, type LinkNote } from './WorkOrderLinkNote';
import { asLinkAction, linkCause, linkReads, linkRightHeld, type LinkAction } from './linkCause';
import WorkOrdersClaimsCard, { WorkOrdersOrderlessInvoices } from './WorkOrdersClaimsCard';
import {
  DeliverySelectorDrawer,
  WorkOrderClaimDrawer,
  WorkOrderInvoiceDrawer,
  WorkOrderLineDrawer,
  WorkOrderPoDrawer,
} from './WorkOrdersDrawers';
import WorkOrdersModals from './WorkOrdersModals';
import { useWorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import { WorkOrderImport } from '../WorkOrderImport';
import { WorkOrderListsProvider } from '@/src/components/WorkOrderListsProvider';
import { bucketWorkOrders, type WorkOrderGroupBy } from '@/src/lib/workOrderGrouping';

import { type Column } from '@/src/components/templates/table';
/**
 * The work-order surface for one project (#566) — the client's inbound POs and the drawdown they
 * make against the project's committed ceiling (OD-WO-2 / OD-CR-13).
 *
 * ⚑ NOTHING HERE WRITES ON A SINGLE CLICK, and for the status moves that is more than the house
 * rule: `Issued`, `Closed` and `Cancelled` are one-way. `Closed` and `Cancelled` are TERMINAL, and
 * an issued work order's whole body freezes (DD-WO-5) because `issued_at` is the stamp a later ERP
 * push derives its idempotency key from. There is no undo to fall back on, so each one asks first.
 *
 * ⚑ THE OVER-COMMITMENT PATH IS SERVER-LED AND NEVER AUTO-RETRIED. Issuing goes out with NO
 * acknowledgement. If the total would breach the ceiling the RPC refuses and names the figures; we
 * put THAT sentence in front of the user and offer a second, separately-confirmed action that
 * sends the acknowledgement. Re-sending automatically would turn a stamp that means "a person
 * looked at an over-commitment and chose it" into a checkbox the client always ticks — the exact
 * degradation `DD-WO-10` refuses on the server side.
 *
 * The focused pieces live beside this file: workOrdersTabFigures (figures + pure helpers),
 * WorkOrdersDraftOrders, WorkOrderCustomerOrderCard, WorkOrdersClaimsCard,
 * WorkOrdersOrderlessInvoices, WorkOrdersDrawers and WorkOrdersModals.
 */

export interface WorkOrdersTabProps {
  projectId: string;
  /** The project Contract area keeps billing content; the collection lives on the Orders area. */
  showOrderList?: boolean;
  /** The project's currency. Work orders are pinned to it by a trigger, so they never disagree. */
  currency: string;
  /** The project's client — the invoice customer (OD-BILL-1). No client, no "Invoice" button. */
  clientId?: string | null;
  /** A work order to bring into view on arrival (`?wo=` from a dashboard link): highlighted, scrolled to, focused. */
  focusWorkOrderId?: string | null;
  /** `?wo=…&invoice=1` from the plan's Invoice this: open the shipped invoice flow for this work order once, through the card button's own gate. */
  autoInvoiceWorkOrderId?: string | null;
  /** Decides who may prepare a BAST (the project's own PM or Finance rank). */
  projectManagerId?: string | null;
  /** Standalone legacy surface may explain partial-payment timing; ContractCascade owns the note on its page. */
  showSettlementNote?: boolean;
  /** Shown in the Record progress dialog. */
  projectName?: string;
  /** Month-end percent complete is offered only while the project is in a progress-recordable status. */
  projectStatus?: string | null;
}

/** What a message calls a work order: our number, or its title until it has one. */
const orderName = (row: Pick<WorkOrderRow, 'wo_number' | 'title'>): string => row.wo_number ?? row.title;

/** The labels of the fields an edit changed, as one phrase: "End date, client reference". Undefined when none changed. */
function changedFields(row: WorkOrderRow, patch: WorkOrderPatch, t: TFunction): string | undefined {
  const fields: [unknown, unknown, string][] = [
    [row.title, patch.title, t('projectDetail.workOrderForm.title', 'Title')],
    [row.client_po_number, patch.clientPoNumber, t('projectDetail.workOrderForm.clientPoNumber', 'Client reference')],
    [row.description, patch.description, t('projectDetail.workOrderForm.description', 'Scope')],
    [row.order_date, patch.orderDate, t('projectDetail.workOrderForm.orderDate', 'Order date')],
    [row.start_date, patch.startDate, t('projectDetail.workOrderForm.startDate', 'Start date')],
    [row.end_date, patch.endDate, t('projectDetail.workOrderForm.endDate', 'End date')],
    [row.area_id, patch.areaId, t('projectDetail.workOrderForm.area', 'Area')],
    [row.group_id, patch.groupId, t('projectDetail.workOrderForm.group', 'Group')],
  ];
  const labels = fields.filter(([before, after]) => after !== undefined && (before ?? null) !== (after ?? null)).map(([, , label]) => label);
  return labels.length === 0 ? undefined : labels.map((label, index) => (index === 0 ? label : label.charAt(0).toLocaleLowerCase() + label.slice(1))).join(', ');
}

const ORDER_STATUSES: readonly WorkOrderStatus[] = ['Draft', 'Issued', 'Closed', 'Cancelled'];

const WorkOrdersTabInner: React.FC<WorkOrdersTabProps & { onNeedLists: () => void }> = ({ projectId, currency, clientId = null, focusWorkOrderId = null, autoInvoiceWorkOrderId = null, projectManagerId = null, projectName = '', projectStatus = null, showOrderList = true, onNeedLists }) => {
  const { t } = useTranslation('project');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const may = usePermission();
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const lists = useWorkOrderLists();

  const { data, isPending, isFetching, isError, refetch } = useProjectWorkOrders(projectId);
  const { create, update, setValue, transition } = useWorkOrderMutations(projectId);

  // `undefined` = closed · a row = edit that draft's body. New work orders are created on the Work orders tab.
  const [formFor, setFormFor] = useState<WorkOrderRow | undefined>(undefined);
  const [valueFor, setValueFor] = useState<WorkOrderRow | null>(null);
  const [pending, setPending] = useState<PendingTransition | null>(null);
  // #2079: the order and status filters live in the address; 'all' stays out of it.
  const requestedStatus = searchParams.get('status');
  const statusFilter: WorkOrderStatus | 'all' = ORDER_STATUSES.find((status) => status === requestedStatus) ?? 'all';
  const requestedOrder = searchParams.get('order');
  const orderFilter = requestedOrder && data?.some((row) => row.id === requestedOrder) ? requestedOrder : 'all';
  const setListFilter = (key: 'order' | 'status', value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value && value !== 'all') next.set(key, value); else next.delete(key);
    setSearchParams(next, { replace: true });
  };
  const [deliverySelectorOpen, setDeliverySelectorOpen] = useState(false);
  const [lineDrawerFor, setLineDrawerFor] = useState<OrderLineView | null>(null);
  const [poDrawerFor, setPoDrawerFor] = useState<WorkOrderRow | null>(null);
  useEffect(() => { if (formFor || poDrawerFor) onNeedLists(); }, [formFor, poDrawerFor, onNeedLists]);
  const [invoiceDrawerFor, setInvoiceDrawerFor] = useState<InvoiceWithWorkOrder | null>(null);
  const [claimDrawerFor, setClaimDrawerFor] = useState<ProgressClaimWithInvoice | null>(null);
  const [newClaimOpen, setNewClaimOpen] = useState(false);
  const [assessOpen, setAssessOpen] = useState(false);
  const [percentOpen, setPercentOpen] = useState(false);
  /** The server's own over-ceiling refusal, held until the user answers it. */
  const [overCommit, setOverCommit] = useState<{ row: WorkOrderRow; message: string } | null>(null);
  const openRecordId = searchParams.get('open');
  const openRecordType = searchParams.get('openType');
  const updateOpenRecord = (id: string, type: 'workOrder' | 'workOrderLine' | 'workOrderInvoice' | 'workOrderClaim') => {
    const next = new URLSearchParams(searchParams);
    next.set('open', id);
    next.set('openType', type);
    setSearchParams(next);
  };
  const closeOpenRecord = (id: string, type: 'workOrder' | 'workOrderLine' | 'workOrderInvoice' | 'workOrderClaim') => {
    if (openRecordId === id && openRecordType === type) {
      const next = new URLSearchParams(searchParams);
      next.delete('open');
      next.delete('openType');
      setSearchParams(next, { replace: true });
    }
    if (type === 'workOrder') setPoDrawerFor(null);
    if (type === 'workOrderLine') setLineDrawerFor(null);
    if (type === 'workOrderInvoice') setInvoiceDrawerFor(null);
    if (type === 'workOrderClaim') setClaimDrawerFor(null);
  };
  const openPoDrawer = (row: WorkOrderRow) => { setPoDrawerFor(row); updateOpenRecord(row.id, 'workOrder'); };
  const openLineDrawer = (line: OrderLineView) => { setLineDrawerFor(line); updateOpenRecord(line.key, 'workOrderLine'); };
  const openInvoiceDrawer = (invoice: InvoiceWithWorkOrder) => { setInvoiceDrawerFor(invoice); updateOpenRecord(invoice.id, 'workOrderInvoice'); };
  const openClaimDrawer = (claim: ProgressClaimWithInvoice) => { updateOpenRecord(claim.id, 'workOrderClaim'); };

  const rows = useMemo(() => data ?? [], [data]);
  // These three batched reads feed only the order cards, which the Contract tab does not render.
  const alertCountIds = useMemo(() => showOrderList ? rows.filter((row) => row.status !== 'Draft').map((row) => row.id) : [], [rows, showOrderList]);
  const canIssue = (id: string) => !isPending && !isFetching && !isError && rows.some((row) => row.id === id && row.status === 'Draft' && row.issue_eligibility === 'allowed');
  const requestIssue = (row: WorkOrderRow) => {
    if (canIssue(row.id) && may('transition', 'workOrder')) setPending({ row, to: 'Issued' });
  };
  const prefix = currencySymbol(currency);

  // ── ADR-0091: contract lines (allocations) and BAST per work order. One project-scoped read of each, grouped
  //    here — never one query per row. Every write persists alone; nothing is closed optimistically.
  const boq = useBoqItems(projectId);
  const projectBilling = useProjectBilling(projectId);
  const lines = useProjectWorkOrderLines(projectId);
  const acceptancesQuery = useWorkOrderAcceptances(projectId);
  const quantityMutations = useWorkOrderAcceptanceMutations(projectId);
  const billingMutations = useProgressBillingMutations(projectId);
  const claimsQuery = useProjectClaims(projectId);
  const boqRows = useMemo(() => boq.data ?? [], [boq.data]);
  const claimRows = useMemo(() => claimsQuery.data ?? [], [claimsQuery.data]);
  const summary = projectBilling.data ? summarizeBilling(projectBilling.data) : null;
  const allocationsByWo = useMemo(() => {
    const grouped = new Map<string, WorkOrderLineRow[]>();
    for (const row of lines.data ?? []) grouped.set(row.work_order_id, [...(grouped.get(row.work_order_id) ?? []), row]);
    return grouped;
  }, [lines.data]);
  const boqById = useMemo(() => new Map(boqRows.map((boqItem) => [boqItem.id, boqItem])), [boqRows]);
  // #2103: contract-line allocations indexed by work order once. The per-order re-scan of every contract
  // line, plus a linear BoQ `find` per allocation, was quadratic on a BoQ-heavy project.
  const contractAllocationsByWo = useMemo(() => {
    const grouped = new Map<string, { line: ContractLineFacts; allocation: AllocationFacts }[]>();
    for (const contractLine of projectBilling.data?.contractLines ?? []) {
      for (const allocation of contractLine.allocations) {
        const bucket = grouped.get(allocation.workOrderId);
        if (bucket) bucket.push({ line: contractLine, allocation }); else grouped.set(allocation.workOrderId, [{ line: contractLine, allocation }]);
      }
    }
    return grouped;
  }, [projectBilling.data]);
  const drawerLineRows = useMemo<OrderLineView[]>(() => rows.flatMap((order) =>
    (contractAllocationsByWo.get(order.id) ?? []).map(({ allocation }) => {
      const item = boqById.get(allocation.boqItemId) ?? null;
      return {
        key: `${allocation.boqItemId}-${order.id}`,
        order,
        item,
        allocation,
        rate: item?.rate == null ? null : Number(item.rate),
      };
    }),
  ), [rows, contractAllocationsByWo, boqById]);
  const drawerLineRowsByWo = useMemo(() => {
    const grouped = new Map<string, OrderLineView[]>();
    for (const line of drawerLineRows) {
      const bucket = grouped.get(line.order.id);
      if (bucket) bucket.push(line); else grouped.set(line.order.id, [line]);
    }
    return grouped;
  }, [drawerLineRows]);
  const acceptancesByWo = useMemo(() => {
    const grouped = new Map<string, WorkOrderAcceptanceWithLines[]>();
    for (const row of acceptancesQuery.data ?? []) grouped.set(row.work_order_id, [...(grouped.get(row.work_order_id) ?? []), row]);
    return grouped;
  }, [acceptancesQuery.data]);
  const [linesFor, setLinesFor] = useState<WorkOrderRow | null>(null);
  const [bastFor, setBastFor] = useState<{ row: WorkOrderRow; draft: WorkOrderAcceptanceWithLines | null } | null>(null);
  const [withdrawFor, setWithdrawFor] = useState<WorkOrderAcceptanceWithLines | null>(null);
  const [confirmFor, setConfirmFor] = useState<{ acceptance: WorkOrderAcceptanceWithLines; error: string | null } | null>(null);
  /** The down payment still held after a final BAST closed an order (FR-CQ-012) — persistent until reload. */
  const [dpHeldAfterClose, setDpHeldAfterClose] = useState<number | null>(null);
  const showQuantities = boqRows.length > 0 || (lines.data ?? []).length > 0;
  // Close is replaced by the final BAST for any work order that has contract lines (DD-CQ-9); while the
  // allocations are unknown it is withheld rather than guessed.
  const closeByBast = (id: string): boolean => lines.isPending || lines.isError || allocationsByWo.has(id);
  const dpNotice = dpHeldAfterClose ?? (
    projectBilling.data && projectBilling.data.dpBilled - projectBilling.data.dpRecovered > 0
      && rows.some((r) => r.status === 'Closed' && (acceptancesByWo.get(r.id) ?? []).some((a) => a.status === 'Confirmed' && a.is_final))
      ? projectBilling.data.dpBilled - projectBilling.data.dpRecovered : null
  );

  // ── OD-BILL-1 (#913): billing by work order. Read = the revenue read set; Invoice = the invoice-create authority
  //    (Admin/Finance — the same `can()` the native create's RPC enforces) with a client to invoice, in EITHER revenue
  //    mode: the dialog branches its copy and the repository routes the write. Require the synced repository route to
  //    agree with `useRevenueMode` before exposing the action. UX only — the database refuses
  //    past-the-value invoices before any write (0262), ERP or native.
  const revenueMode = useRevenueMode();
  const revenueRouteReady = useRevenueRouteReady(revenueMode);
  const canViewBilling = useMayViewProjectMoney();
  const moneyInScope = useContext(ProjectMoneyScopeContext);
  // The order's own value follows the work-order page's price rule, and never shows outside the reader's money scope.
  const mayPrices = useMaySeePrices();
  const canSeeValue = canViewBilling || (mayPrices && moneyInScope);
  // Claims carry billing money: withheld on a project outside the person's money scope (DD-R1125-14).
  const canReadClaims = may('view', 'progressClaim') && moneyInScope;
  const canInvoice = may('create', 'salesInvoice') && revenueRouteReady && Boolean(clientId);
  const erp = useErpItemOptions('sales');
  const invoicesQuery = useSalesInvoices(projectId, { enabled: canViewBilling });
  // #1457: the org's business day (not the viewer's device day) bounds the overdue figure.
  const orgDay = useFxOrgDay(canViewBilling, true).day;
  const invoiceRows = useMemo(() => (invoicesQuery.data ?? []) as InvoiceWithWorkOrder[], [invoicesQuery.data]);
  const invoicesByWo = useMemo(() => {
    const grouped = new Map<string, InvoiceWithWorkOrder[]>();
    for (const invoice of invoiceRows) {
      if (!invoice.work_order_id) continue;
      grouped.set(invoice.work_order_id, [...(grouped.get(invoice.work_order_id) ?? []), invoice]);
    }
    return grouped;
  }, [invoiceRows]);
  const billing = useWorkOrderBilling(projectId, canViewBilling);
  const acceptanceAge = useWorkOrderAcceptanceAge(projectId, canViewBilling && showOrderList);
  const ageById = useMemo(() => new Map((acceptanceAge.data ?? []).map((a) => [a.workOrderId, a.days] as const)), [acceptanceAge.data]);
  const billingById = useMemo(
    () => new Map((billing.data ?? []).map((b) => [b.workOrderId, b] as const)),
    [billing.data],
  );
  const billingTotals = useMemo(() => summarizeProjectWorkOrderBilling(billing.data ?? []), [billing.data]);
  const [invoiceFor, setInvoiceFor] = useState<{ row: WorkOrderRow; remaining: number } | null>(null);
  const [createdInvoice, setCreatedInvoice] = useState<{ id: string; native: boolean } | null>(null);
  const [claimFor, setClaimFor] = useState<WorkOrderRow | null>(null);
  const [evidenceFor, setEvidenceFor] = useState<string | null>(null);
  // The order cards use the register; the Contract tab (no cards) needs it only for its claim drawer, BAST form and evidence dialog.
  const documents = useDocuments(projectId, showOrderList || Boolean(claimDrawerFor) || Boolean(bastFor) || Boolean(evidenceFor));
  const [raiseFor, setRaiseFor] = useState<{ claim: ProgressClaimWithInvoice; idempotencyKey: string } | null>(null);
  useEffect(() => { if (raiseFor) safeTrack(() => trackJobStarted('AR-1', 'CF-FIN-3')); }, [raiseFor]);
  const [withdrawClaimFor, setWithdrawClaimFor] = useState<ProgressClaimWithInvoice | null>(null);
  const claimScopeReady = !lines.isPending && !lines.isError && !boq.isPending && !boq.isError && !claimsQuery.isPending && !claimsQuery.isError;
  // No ERP owns revenue: a claim is made, evidenced, withdrawn and invoiced in PMO by whoever may raise a customer invoice.
  const nativeBilling = revenueMode === 'native' && revenueRouteReady && may('create', 'salesInvoice');
  const canBill = may('create', 'progressClaim') && (erp.connected || nativeBilling) && Boolean(clientId) && claimScopeReady && Boolean(summary);
  /** The card's Raise invoice and the plan's Invoice this share ONE gate and ONE opener (#1640 D5). */
  const orderInvoiceAction = (row: WorkOrderRow): (() => void) | null => {
    // Fail closed: if either read that tells claim-path from direct-path failed, we can't know which applies.
    if (lines.isError || projectBilling.isError) return null;
    const hasOrderLines = contractAllocationsByWo.has(row.id)
      || (allocationsByWo.get(row.id) ?? []).length > 0;
    const billingRow = billingById.get(row.id);
    const invoiceable = billingRow && canInvoiceWorkOrder(row.status, billingRow);
    if (!((hasOrderLines ? canBill : canInvoice) && invoiceable && billingRow && billingRow.remaining > 0)) return null;
    return () => {
      setCreatedInvoice(null);
      if (hasOrderLines) setClaimFor(row);
      else setInvoiceFor({ row, remaining: billingRow.remaining });
    };
  };
  const canAssess = may('edit', 'projectProgress', { currentUserId: currentUser?.id, record: { project_manager_id: projectManagerId } });
  // A project without contract lines records its month-end percent complete directly; with contract lines the
  // percent is measured from quantities (the assessment above).
  const canRecordPercent = canAssess && !boq.isPending && !boq.isError && boqRows.length === 0
    && PROGRESS_RECORDABLE_PROJECT_STATUSES.has(projectStatus ?? '');
  const liveDownPayment = claimRows.some((claim) => claim.kind === 'down_payment' && !claim.withdrawn_at && claim.invoice?.status !== 'Cancelled');
  const canPrepareForOrder = (row: WorkOrderRow): boolean => row.status === 'Issued'
    && (allocationsByWo.get(row.id) ?? []).length > 0
    && may('create', 'workOrderAcceptance', { currentUserId: currentUser?.id, record: { status: row.status, project_manager_id: projectManagerId } });

  // ── Arriving from a dashboard link (`?wo=`): bring that work order into view once its row exists.
  const focusedOnce = useRef(false);
  useEffect(() => {
    if (!focusWorkOrderId || focusedOnce.current || !rows.some((r) => r.id === focusWorkOrderId)) return;
    const anchor = document.querySelector<HTMLElement>(`[data-wo-anchor="${CSS.escape(focusWorkOrderId)}"]`);
    if (!anchor) return;
    focusedOnce.current = true;
    anchor.scrollIntoView({ block: 'center' });
    anchor.focus({ preventScroll: true });
  }, [focusWorkOrderId, rows]);

  // #1640 FR-WOMS-031..033: arriving from the plan's Invoice this. Wait until every input of the gate is read, act
  // once, then drop `invoice` from the URL so reload/Back never reopens the dialog. `useRevenueRouteReady` is false
  // until the ownership cache syncs (`useOwnershipCacheSync.ts`), so waiting on `revenueMode` alone would announce
  // a false refusal on a fast arrival and spend the one shot.
  const autoInvoiced = useRef(false);
  const [linkNote, setLinkNote] = useState<LinkNote | null>(null);
  const ownershipSynced = useOwnershipCacheSynced();
  const gateReady = !isPending && !billing.isPending && !lines.isPending && !projectBilling.isPending
    && revenueMode !== undefined && ownershipSynced;
  // #3845: what a link asks for, the reads its answer needs, and why it did not open. The gates below stay the only
  // authority on opening; a read that failed keeps the request, so its Retry can still open the action.
  const requestedAcceptance = (row: WorkOrderRow) => (acceptancesByWo.get(row.id) ?? []).find((candidate) => candidate.id === searchParams.get('acceptance')) ?? null;
  const hasLinesFor = (action: LinkAction, row: WorkOrderRow) => (allocationsByWo.get(row.id) ?? []).length > 0
    || (action === 'invoice' && contractAllocationsByWo.has(row.id));
  const linkRights = (action: LinkAction, row: WorkOrderRow) => ({
    may, currentUserId: currentUser?.id, projectManagerId, acceptance: requestedAcceptance(row), hasLines: hasLinesFor(action, row),
  });
  const linkReadQueries = { lines, boq, projectBilling, acceptances: acceptancesQuery, claims: claimsQuery, billing };
  const linkQueries = (action: LinkAction, row: WorkOrderRow) => linkReads(action, hasLinesFor(action, row)).map((read) => linkReadQueries[read]);
  /** The reads that failed for an action this role may do; empty = the action can be answered. */
  const failedLinkReads = (action: LinkAction, row: WorkOrderRow) => linkRightHeld(action, linkRights(action, row))
    ? linkQueries(action, row).filter((query) => query.isError) : [];
  const noteFor = (action: LinkAction, row: WorkOrderRow): LinkNote => {
    const rights = linkRights(action, row);
    const billingRow = billingById.get(row.id);
    return { kind: 'cause', action, row, cause: linkCause(action, {
      ...rights, row,
      hasConfirmedAcceptance: (acceptancesByWo.get(row.id) ?? []).some((candidate) => candidate.status === 'Confirmed'),
      erpOff: revenueMode === 'erp' && !(action === 'claim' || rights.hasLines ? erp.connected : revenueRouteReady),
      hasClient: Boolean(clientId),
      nothingLeft: Boolean(billingRow?.figuresComplete && billingRow.remaining <= 0),
    }) };
  };
  useEffect(() => {
    if (!autoInvoiceWorkOrderId || autoInvoiced.current || isPending || isError) return;
    const row = rows.find((r) => r.id === autoInvoiceWorkOrderId);
    // A role that may not invoice reads no billing figures, so its answer does not wait for them.
    if (row && linkRightHeld('invoice', linkRights('invoice', row))) {
      if (!gateReady || linkQueries('invoice', row).some((query) => query.isPending) || failedLinkReads('invoice', row).length > 0) return;
    }
    autoInvoiced.current = true;
    const open = row ? orderInvoiceAction(row) : null;
    if (open) open();
    else setLinkNote(row ? noteFor('invoice', row) : { kind: 'notFound' });
    const next = new URLSearchParams(searchParams);
    next.delete('invoice');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on arrival; orderInvoiceAction reads current state.
  }, [autoInvoiceWorkOrderId, gateReady, rows, isPending, isError, lines.isError, projectBilling.isError, billing.isError, boq.isPending, boq.isError, claimsQuery.isPending, claimsQuery.isError]);

  // SPK-row actions now live in the Orders area; contract-owned forms still open here so the
  // list stays in one place while existing project-scoped write flows keep their original gates.
  const requestedOrderAction = searchParams.get('action');
  const requestedActionOrderId = searchParams.get('wo');
  const requestedActionAcceptanceId = searchParams.get('acceptance');
  const actionHandled = useRef(false);
  // #3846: an action that started on the order list or on the work order's page goes back there once its last dialog closes.
  // The customer-PO drawer lives in the address, so `held` keeps the trip waiting until that drawer is closed by hand.
  const [returnTo, setReturnTo] = useState<{ path: string; held: boolean } | null>(null);
  const releaseReturn = () => setReturnTo((current) => current && { ...current, held: false });
  const actionOpen = Boolean(formFor || valueFor || pending || overCommit || linesFor || bastFor || withdrawFor || confirmFor || claimFor || evidenceFor);
  useEffect(() => {
    if (!returnTo || returnTo.held || actionOpen) return;
    setReturnTo(null);
    navigate(returnTo.path, { replace: true });
  }, [returnTo, actionOpen, navigate]);
  useEffect(() => {
    if (!requestedOrderAction || !requestedActionOrderId || actionHandled.current || isPending || isError) return;
    if (requestedOrderAction === 'issue' && isFetching) return;
    if (['allocate', 'delivery', 'close'].includes(requestedOrderAction)
      && (lines.isPending || boq.isPending || projectBilling.isPending)) return;
    if (['editAcceptance', 'withdrawAcceptance', 'confirmAcceptance'].includes(requestedOrderAction) && acceptancesQuery.isPending) return;
    if (requestedOrderAction === 'claim' && (lines.isPending || boq.isPending || projectBilling.isPending || claimsQuery.isPending
      || acceptancesQuery.isPending || (!erp.connected && (revenueMode === undefined || !ownershipSynced)))) return;
    const row = rows.find((candidate) => candidate.id === requestedActionOrderId);
    const linkAction = asLinkAction(requestedOrderAction);
    if (row && linkAction && failedLinkReads(linkAction, row).length > 0) return;
    actionHandled.current = true;
    const next = new URLSearchParams(searchParams);
    next.delete('action');
    next.delete('from');
    if (requestedOrderAction === 'po' && row && !isError) { next.set('open', row.id); next.set('openType', 'workOrder'); }
    setSearchParams(next, { replace: true });
    if (!row) {
      setLinkNote({ kind: 'notFound' });
      return;
    }

    let opened = false;
    const acceptance = (acceptancesByWo.get(row.id) ?? []).find((candidate) => candidate.id === requestedActionAcceptanceId);
    if (requestedOrderAction === 'edit' && may('edit', 'workOrder', { record: { status: row.status } })) {
      setFormFor(row);
      opened = true;
    } else if (requestedOrderAction === 'value' && may('setValue', 'workOrder', { record: { status: row.status } })) {
      setValueFor(row);
      opened = true;
    } else if (requestedOrderAction === 'issue' && may('transition', 'workOrder') && canIssue(row.id)) {
      requestIssue(row);
      opened = true;
    } else if (requestedOrderAction === 'allocate' && !lines.isError && !boq.isError && !projectBilling.isError
      && may('create', 'workOrderLine', { record: { status: row.status } })) {
      setLinesFor(row);
      opened = true;
    } else if (requestedOrderAction === 'delivery' && !lines.isError && canPrepareForOrder(row)) {
      setBastFor({ row, draft: null });
      opened = true;
    } else if (requestedOrderAction === 'close' && !lines.isError && !closeByBast(row.id) && may('transition', 'workOrder')) {
      setPending({ row, to: 'Closed' });
      opened = true;
    } else if (requestedOrderAction === 'cancel' && may('transition', 'workOrder') && (row.status === 'Draft' || row.status === 'Issued')) {
      setPending({ row, to: 'Cancelled' });
      opened = true;
    } else if (requestedOrderAction === 'editAcceptance' && acceptance?.status === 'Draft' && row.status === 'Issued'
      && may('create', 'workOrderAcceptance', { currentUserId: currentUser?.id, record: { status: row.status, project_manager_id: projectManagerId } })) {
      setBastFor({ row, draft: acceptance });
      opened = true;
    } else if (requestedOrderAction === 'withdrawAcceptance' && acceptance?.status === 'Draft'
      && may('withdraw', 'workOrderAcceptance', { currentUserId: currentUser?.id, record: { status: acceptance.status, prepared_by: acceptance.prepared_by } })) {
      setWithdrawFor(acceptance);
      opened = true;
    } else if (requestedOrderAction === 'confirmAcceptance' && acceptance?.status === 'Draft' && row.status === 'Issued'
      && may('confirm', 'workOrderAcceptance', { currentUserId: currentUser?.id, record: { status: acceptance.status, prepared_by: acceptance.prepared_by } })) {
      setConfirmFor({ acceptance, error: null });
      opened = true;
    } else if (requestedOrderAction === 'claim' && canBill
      && (acceptancesByWo.get(row.id) ?? []).some((candidate) => candidate.status === 'Confirmed')) {
      setNewClaimOpen(false);
      setClaimFor(row);
      opened = true;
    } else if (requestedOrderAction === 'po') {
      setPoDrawerFor(row);
      opened = true;
    }

    const from = searchParams.get('from');
    const id = encodeURIComponent(row.id);
    const path = from === 'orders' ? `/projects/${encodeURIComponent(projectId)}/orders?wo=${id}` : from === 'wo' ? `/work-orders/${id}` : null;
    if (opened && path) setReturnTo({ path, held: requestedOrderAction === 'po' });
    if (!opened) setLinkNote(linkAction ? noteFor(linkAction, row) : { kind: 'cause', action: null, row, cause: { kind: 'unknown' } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot entry point; the selected row and gates are read together.
  }, [requestedOrderAction, requestedActionOrderId, requestedActionAcceptanceId, isPending, isFetching, isError, rows, lines.isPending, lines.isError, boq.isPending, boq.isError, projectBilling.isPending, projectBilling.isError, claimsQuery.isPending, claimsQuery.isError, acceptancesQuery.isPending, acceptancesQuery.isError, erp.connected, revenueMode, ownershipSynced]);

  // The request still in the address whose reads failed: the error card with Retry stands in place of a reason.
  const waitingLink = searchParams.get('invoice') === '1' ? 'invoice' : asLinkAction(requestedOrderAction);
  const waitingRow = isPending || isError ? undefined : rows.find((row) => row.id === requestedActionOrderId);
  const failedForLink = waitingLink && waitingRow ? failedLinkReads(waitingLink, waitingRow) : [];

  const valueWithBasis = (row: WorkOrderRow): string => `${formatCurrency(row.order_value, row.currency)} ${basisNote(row, t)}`;

  const fail = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  const runUpdate = async (id: string, patch: Parameters<typeof update.mutateAsync>[0]['patch']) => {
    const before = rows.find((candidate) => candidate.id === id);
    await update.mutateAsync({ id, patch });
    toast(t('projectDetail.workOrders.toast.edited', '{{number}} changed', { number: before?.wo_number ?? patch.title ?? before?.title }),
      before ? changedFields(before, patch, t) : undefined, 'success');
    setFormFor(undefined);
  };

  const runSetValue = async (input: Parameters<typeof setValue.mutateAsync>[0]) => {
    await setValue.mutateAsync(input);
    toast(t('projectDetail.workOrders.toast.valueSet', 'Value of {{number}} set', { number: valueFor ? orderName(valueFor) : '' }), formatCurrency(input.value, currency), 'success');
    setValueFor(null);
  };

  /** Our number is given when the order is issued, so the message reads the row again after the move. */
  const issuedName = async (row: WorkOrderRow) => {
    const fresh = (await refetch({ cancelRefetch: false }))?.data;
    return orderName(fresh?.find((candidate) => candidate.id === row.id) ?? row);
  };

  // The lines window saves line by line and stays open, so its message waits for the close and counts each saved line once.
  const savedLines = useRef(new Set<string>());
  const boqItemOfLine = (id: string) => (lines.data ?? []).find((line) => line.id === id)?.boq_item_id ?? id;
  const closeLines = () => {
    if (linesFor && savedLines.current.size > 0) {
      toast(t('projectDetail.workOrders.toast.allocated', {
        number: orderName(linesFor), count: savedLines.current.size,
        defaultValue_one: '{{number}}: {{count}} contract line allocated', defaultValue_other: '{{number}}: {{count}} contract lines allocated',
      }), undefined, 'success');
    }
    savedLines.current.clear();
    setLinesFor(null);
  };

  /** The confirmed status move. An over-ceiling refusal is re-offered; it is never retried automatically. */
  const runTransition = async ({ row, to }: PendingTransition) => {
    if (to === 'Issued' && (!may('transition', 'workOrder') || !canIssue(row.id))) return;
    try {
      await transition.mutateAsync({ id: row.id, to });
      setPending(null);
      if (to === 'Issued') {
        toast(t('projectDetail.workOrders.toast.issued', '{{number}} issued', { number: await issuedName(row) }), t('projectDetail.workOrders.toast.issuedSub', 'Status: Draft → Issued'), 'success');
      } else {
        toast(t('projectDetail.workOrders.toast.transitioned', 'Work order updated'), orderName(row), 'success');
      }
    } catch (err) {
      const overCeiling = to === 'Issued' && isOverCommitmentRefusal(err);
      if (overCeiling || !returnTo) setPending(null);
      if (overCeiling) {
        setOverCommit({ row, message: err instanceof Error ? err.message : '' });
        return;
      }
      fail(err);
    }
  };

  const runAcknowledgedIssue = async (row: WorkOrderRow) => {
    if (!may('transition', 'workOrder') || !canIssue(row.id)) return;
    try {
      await transition.mutateAsync({ id: row.id, to: 'Issued', overCommitAck: true });
      setOverCommit(null);
      toast(t('projectDetail.workOrders.toast.issuedOver', '{{number}} issued over the ceiling', { number: await issuedName(row) }), t('projectDetail.workOrders.toast.issuedOverCeilingSub', 'Your acknowledgement is recorded against this work order.'), 'success');
    } catch (err) {
      if (!returnTo) setOverCommit(null);
      fail(err);
    }
  };

  const runPrepare = async (input: Omit<Parameters<typeof quantityMutations.prepare.mutateAsync>[0], 'workOrderId'>) => {
    if (!bastFor) return;
    await quantityMutations.prepare.mutateAsync({ ...input, workOrderId: bastFor.row.id });
    toast(
      bastFor.draft
        ? t('projectTabs:contractQuantities.workOrders.acceptances.toast.updated', 'BAST draft updated')
        : t('projectTabs:contractQuantities.workOrders.acceptances.toast.prepared', 'BAST prepared'),
      t('projectTabs:contractQuantities.workOrders.acceptances.toast.preparedSub', 'Someone else confirms it before it counts.'),
      'success',
    );
    setBastFor(null);
  };

  const runWithdrawBast = async () => {
    if (!withdrawFor) return;
    try {
      await quantityMutations.withdraw.mutateAsync(withdrawFor.id);
      toast(t('projectTabs:contractQuantities.workOrders.acceptances.toast.withdrawn', 'BAST withdrawn'), undefined, 'success');
      setWithdrawFor(null);
    } catch (err) {
      if (!returnTo) setWithdrawFor(null);
      fail(err);
    }
  };

  const runConfirmBast = async () => {
    if (!confirmFor) return;
    try {
      const result = await quantityMutations.confirm.mutateAsync(confirmFor.acceptance.id);
      if (confirmFor.acceptance.is_final && result && result.dpHeld > 0) setDpHeldAfterClose(result.dpHeld);
      toast(
        result && result.closingValue !== null
          ? t('projectTabs:contractQuantities.workOrders.acceptances.toast.closed', 'Final BAST confirmed: closed at {{amount}}', { amount: formatCurrency(result.closingValue, currency), interpolation: { escapeValue: false } })
          : t('projectTabs:contractQuantities.workOrders.acceptances.toast.confirmed', 'BAST confirmed'),
        undefined,
        'success',
      );
      setConfirmFor(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
      setConfirmFor({ acceptance: confirmFor.acceptance, error: detail ? `${headline} ${detail}` : headline });
    }
  };

  const stagesIncompleteReason = useStagesIncompleteReason(projectId);
  const failClaim = (err: unknown, overrides?: Record<string, string>) => {
    const { headline, detail } = classifyMutationError(err, overrides);
    toast(headline, detail, 'warning');
  };

  const saveClaim = async (input: Omit<import('@/src/lib/db/progressBilling').ProgressClaimInput, 'projectId'>) => {
    const id = await billingMutations.createClaim.mutateAsync(input);
    toast(t('projectDetail.billing.claims.toast.created', 'Billing claim created'), undefined, 'success');
    setClaimFor(null);
    setNewClaimOpen(false);
    if (typeof id === 'string') setEvidenceFor(id);
  };

  const saveAssessment = async (input: Omit<ProgressAssessmentInput, 'projectId'>) => {
    const pct = await billingMutations.recordAssessment.mutateAsync(input);
    toast(t('projectDetail.billing.assessment.toast.saved', 'Progress recorded: {{pct}}% complete', { pct: formatNumberExact(Number(pct)) }), undefined, 'success');
    setAssessOpen(false);
  };

  const attachEvidence = async (documentId: string) => {
    if (!evidenceFor) return;
    await billingMutations.attachEvidence.mutateAsync({ claimId: evidenceFor, documentId });
  };

  // A time-and-materials claim is invoiced from its own section, so the native raise covers the other claim kinds.
  const nativeRaise = nativeBilling;  // route decided: a failed ownership read in an ERP-owned org keeps the ERP raise
  const runRaiseClaimInvoice = async () => {
    if (!raiseFor || !clientId) return;
    try {
      if (nativeRaise) {
        await billingMutations.raiseNativeInvoice.mutateAsync(raiseFor.claim.id);
        toast(t('projectDetail.billing.claims.toast.raisedNative', 'Invoice drafted in PMO'), undefined, 'success');
      } else {
        await billingMutations.raiseInvoice.mutateAsync({
          claimId: raiseFor.claim.id,
          customerId: clientId,
          intent: { id: raiseFor.claim.id, idempotencyKey: raiseFor.idempotencyKey },
        });
        toast(t('projectDetail.billing.claims.toast.raised', 'Invoice raised in the ERP'), undefined, 'success');
      }
      safeTrack(() => trackJobDone('AR-1', 'CF-FIN-3'));
    } catch (err) {
      // #3151: name the stages the invoice waits for, in the screen's language; the server's English sentence is never shown.
      if ((err as { code?: string } | null)?.code === 'billing-stages-incomplete') {
        toast(await stagesIncompleteReason(raiseFor.claim.id), undefined, 'warning');
        return;
      }
      failClaim(err, {
        '55000': t('projectDetail.billing.claims.errors.claimWithdrawn', "This claim was withdrawn. Its invoice can't be raised."),
        'claim-already-invoiced': t('projectDetail.billing.claims.errors.alreadyInvoiced', 'This claim already has an invoice.'),
        'no-client': t('projectDetail.billing.claims.errors.noClient', 'This project has no client to invoice. Set the client on the project first.'),
        'claim-total-mismatch': t('projectDetail.billing.claims.errors.totalMismatch', "This claim's lines do not add up to its total. Withdraw it and assemble it again."),
        'claim-erp-raise-in-flight': t('projectDetail.billing.claims.errors.erpRaiseInFlight', 'An invoice for this claim is still being raised in the ERP. Wait for it to finish.'),
        'invoice-total-invalid': t('projectDetail.billing.claims.errors.invoiceTotalInvalid', "This claim's net is zero, so there is nothing to invoice. Withdraw it."),
      });
    } finally {
      setRaiseFor(null);
    }
  };

  const runWithdrawClaim = async () => {
    if (!withdrawClaimFor) return;
    try {
      await billingMutations.withdrawClaim.mutateAsync(withdrawClaimFor.id);
      toast(t('projectDetail.billing.claims.toast.withdrawn', 'Claim withdrawn'), undefined, 'success');
    } catch (err) {
      failClaim(err);
    } finally {
      setWithdrawClaimFor(null);
    }
  };

  const customerOrders = rows.filter((row) => row.status !== 'Draft')
    .sort((a, b) => (a.wo_number ?? a.title).localeCompare(b.wo_number ?? b.title));
  const liveOrders = rows.filter((row) => row.status === 'Issued' || row.status === 'Closed')
    .sort((a, b) => (a.wo_number ?? '').localeCompare(b.wo_number ?? ''));
  const draftOrders = rows.filter((row) => row.status === 'Draft')
    .sort((a, b) => (a.wo_number ?? a.title).localeCompare(b.wo_number ?? b.title));
  const orderChoices = rows.map((row) => ({ value: row.id, label: row.wo_number ?? row.title, sub: row.wo_number ? row.title : undefined, wrapLabel: true }));
  const filteredOrders = rows.filter((row) => (orderFilter === 'all' || row.id === orderFilter)
    && (statusFilter === 'all' || row.status === statusFilter));
  const filteredOrderIds = new Set(filteredOrders.map((row) => row.id));
  const visibleCustomerOrders = customerOrders.filter((row) => filteredOrderIds.has(row.id));
  const visibleDraftOrders = draftOrders.filter((row) => filteredOrderIds.has(row.id));
  // #2668 (FR-WAG-005): grouping is view state in the URL; it is offered only for a list the organisation keeps.
  const requestedGroupBy = searchParams.get('groupBy');
  const groupBy: WorkOrderGroupBy | null = lists.hasLists
    && ((requestedGroupBy === 'area' && lists.liveAreas.length > 0) || (requestedGroupBy === 'group' && lists.liveGroups.length > 0))
    ? requestedGroupBy as WorkOrderGroupBy : null;
  const groupBuckets = groupBy
    ? bucketWorkOrders([...visibleDraftOrders, ...visibleCustomerOrders], groupBy === 'area' ? lists.areas : lists.groups, (row) => (groupBy === 'area' ? row.area_id : row.group_id))
    : null;
  const setGroupBy = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === 'area' || value === 'group') next.set('groupBy', value); else next.delete('groupBy');
    setSearchParams(next, { replace: true });
  };
  const deliveryCandidates = liveOrders.filter(canPrepareForOrder);
  const orderExportColumns: Column<WorkOrderRow>[] = [
    { key: 'number', header: t('projectDetail.workOrders.export.number', 'Work order'), cell: (row) => row.wo_number ?? row.title, exportValue: (row) => row.wo_number ?? row.title },
    { key: 'title', header: t('projectDetail.workOrders.export.title', 'Title'), cell: (row) => row.title, exportValue: (row) => row.title },
    { key: 'customerPo', header: t('projectDetail.workOrders.export.customerPo', 'Customer PO'), cell: (row) => row.client_po_number ?? '', exportValue: (row) => row.client_po_number ?? '' },
    { key: 'status', header: t('projectDetail.workOrders.export.status', 'Status'), cell: (row) => row.status, exportValue: (row) => row.status },
    ...(canSeeValue ? [{ key: 'value', header: t('projectDetail.workOrders.export.value', 'Order value'), cell: (row: WorkOrderRow) => row.order_value ?? '', align: 'num' as const, exportValue: (row: WorkOrderRow) => row.order_value ?? '' }] : []),
  ];
  const orderlessInvoices = invoiceRows.filter((invoice) => !invoice.work_order_id);
  const billingSummary = canViewBilling && rows.length > 0 && billing.data && billing.data.length > 0 && billingTotals.complete ? (
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 px-[var(--panel-inset)] text-sm" role="status">
      <span data-testid="wo-billing-summary" aria-label={t('common:projectDetail.workOrders.billing.summaryTitle', 'Billing against work orders')} className="flex flex-wrap gap-x-4 gap-y-1">
        {billing.data.length > 1 && <span>
          <span className="text-muted-foreground">{t('common:projectDetail.workOrders.billing.stillToInvoice', 'Still to invoice')}</span>
          <Figure data-testid="wo-billing-total-still" className="ml-2">{formatNumberWhole(billingTotals.stillToInvoice)}</Figure>
        </span>}
        {billingTotals.inDraft > 0 && <span>
          <span className="text-muted-foreground">{t('common:projectDetail.workOrders.billing.notSubmitted', 'Not yet submitted')}</span>{' '}
          <Figure data-testid="wo-billing-total-draft" className="ml-1">{formatNumberWhole(billingTotals.inDraft)}</Figure>
        </span>}
      </span>
    </div>
  ) : null;
  const lineReadsPending = boq.isPending || projectBilling.isPending || lines.isPending;
  const lineReadsFailed = boq.isError || projectBilling.isError || lines.isError;
  const invoiceReadReady = !canViewBilling || (!invoicesQuery.isPending && !invoicesQuery.isError);
  const canEditOrderLines = (row: WorkOrderRow) => may('create', 'workOrderLine', { record: { status: row.status } });
  const retryLineReads = () => { void boq.refetch(); void projectBilling.refetch(); void lines.refetch(); };

  useEffect(() => {
    setPoDrawerFor(openRecordType === 'workOrder' ? rows.find((row) => row.id === openRecordId) ?? null : null);
    setLineDrawerFor(openRecordType === 'workOrderLine' ? drawerLineRows.find((line) => line.key === openRecordId) ?? null : null);
    setInvoiceDrawerFor(openRecordType === 'workOrderInvoice' ? invoiceRows.find((invoice) => invoice.id === openRecordId) ?? null : null);
    setClaimDrawerFor(openRecordType === 'workOrderClaim' && canReadClaims ? claimRows.find((claim) => claim.id === openRecordId) ?? null : null);
  }, [openRecordId, openRecordType, rows, drawerLineRows, invoiceRows, claimRows, canReadClaims]);

  // #2668: the draft list and the order cards as functions of the rows they show, so a group heading can wrap each bucket.
  const renderDrafts = (list: WorkOrderRow[]) => list.length > 0 && (
              <section aria-labelledby="pd-draft-orders" className="mb-4 mt-4">
                <h3 id="pd-draft-orders" className="px-[var(--panel-inset)] text-sm font-medium text-muted-foreground">
                  {t('projectDetail.workOrders.drafts', 'Draft orders')}
                </h3>
                <WorkOrdersDraftOrders
                  rows={list}
                  readsPending={isPending}
                  readsFetching={isFetching}
                  readsError={isError}
                  lineReadsPending={lineReadsPending}
                  lineReadsFailed={lineReadsFailed}
                  canSeeValue={canSeeValue}
                  openPoDrawer={openPoDrawer}
                  onEdit={setFormFor}
                  onSetValue={setValueFor}
                  onIssue={requestIssue}
                  onCancel={(row) => setPending({ row, to: 'Cancelled' })}
                  onAllocateLines={setLinesFor}
                />
              </section>
            );
  const renderCards = (list: WorkOrderRow[]) => list.length > 0 && <div data-testid="customer-order-card" className="flex flex-col gap-4 p-[var(--panel-inset)] pt-4">{list.map((row) => <WorkOrderCustomerOrderCard
              key={row.id}
              row={row}
              onStartClaim={canBill ? () => { setNewClaimOpen(false); setClaimFor(row); } : undefined}
              currency={currency}
              canViewBilling={canViewBilling}
              orgDay={orgDay}
              boqRows={boqRows}
              documentRows={documents.data ?? []}
              projectManagerId={projectManagerId}
              allocationsByWo={allocationsByWo}
              acceptancesByWo={acceptancesByWo}
              invoicesByWo={invoicesByWo}
              billingById={billingById}
              ageById={ageById}
              drawerLineRowsByWo={drawerLineRowsByWo}
              contractAllocationsByWo={contractAllocationsByWo}
              boqById={boqById}
              lineReadsPending={lineReadsPending}
              lineReadsFailed={lineReadsFailed}
              invoiceReadReady={invoiceReadReady}
              invoicesRead={invoicesQuery}
              billingRead={billing}
              contractLines={projectBilling.data?.contractLines}
              retryLineReads={retryLineReads}
              canPrepareForOrder={canPrepareForOrder}
              orderInvoiceAction={orderInvoiceAction}
              closeByBast={closeByBast}
              currentUserId={currentUser?.id ?? null}
              openPoDrawer={openPoDrawer}
              openLineDrawer={openLineDrawer}
              openInvoiceDrawer={openInvoiceDrawer}
              setFormFor={setFormFor}
              setPending={setPending}
              setBastFor={setBastFor}
              setConfirmFor={setConfirmFor}
              setWithdrawFor={setWithdrawFor}
              setLinesFor={setLinesFor}
              acceptancesRead={acceptancesQuery}
              linesRead={lines}
            />)}</div>;

  return (
    <ContractOrderReadsProvider orderIds={alertCountIds}>
    <WorkOrderAlertCountsProvider workOrderIds={alertCountIds}>
    <div className="space-y-[var(--space-panel-gap)]">
      <WorkOrderLinkNote note={linkNote} onClose={() => setLinkNote(null)}
        onRetry={failedForLink.length > 0 ? () => { for (const query of failedForLink) void query.refetch(); } : null} />
      {canViewBilling && dpNotice !== null && (
        <div role="status" data-testid="wo-dp-held-notice" className="border-b border-border pb-3 text-sm text-muted-foreground">
          {t('projectTabs:contractQuantities.workOrders.closing.dpHeld',
            '{{amount}} of the down payment is still held after closing. Finance should recover the rest with the next progress claim, or refund it explicitly. Closing does not clear it.',
            { amount: formatCurrency(dpNotice, currency), interpolation: { escapeValue: false } })}
        </div>
      )}

      {canViewBilling && createdInvoice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <p className="text-sm text-muted-foreground">
            {createdInvoice.native
              ? t('projectDetail.workOrders.billing.draftHandoffNative', 'Draft created. A different Finance or Admin user must approve it.')
              : t('projectDetail.workOrders.billing.draftHandoffErp', 'Draft created. A different Finance or Admin user must submit it.')}
          </p>
          <Link className="inline-flex min-h-8 items-center text-sm font-medium text-primary-text underline underline-offset-2" to={`/sales-invoices/${encodeURIComponent(createdInvoice.id)}`}>
            {t('projectDetail.workOrders.billing.openDraft', 'Open draft')}
          </Link>
        </div>
      )}

      {/* The claims come first: billing the work done is what waits on Finance here (screen rules: what waits on you leads). */}
      <WorkOrdersClaimsCard
        visible={canReadClaims}
        currency={currency}
        boqRows={boqRows}
        summary={summary}
        canAssess={canAssess}
        canRecordPercent={canRecordPercent}
        canBill={canBill}
        claimsRead={claimsQuery}
        claimRows={claimRows}
        openClaimDrawer={openClaimDrawer}
        onOpenAssessment={() => setAssessOpen(true)}
        onOpenPercent={() => setPercentOpen(true)}
        onOpenNewClaim={() => setNewClaimOpen(true)}
        onAttachEvidence={setEvidenceFor}
        canRaiseClaim={(claim) => !(nativeRaise && claim.kind === 'time_materials')}
        revenueMode={revenueMode}
        onRaiseClaim={(claim) => setRaiseFor({ claim, idempotencyKey: crypto.randomUUID() })}
        onWithdrawClaim={setWithdrawClaimFor}
      />

      {!showOrderList && billingSummary}

      {showOrderList && <section aria-labelledby="pd-customer-orders" className="panel-card min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-[var(--panel-inset)] py-4 [&+*]:pt-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 id="pd-customer-orders" className="text-group font-semibold text-foreground">
              {t('projectDetail.contract.orders', 'Customer orders')}
            </h2>
            {/* C6: currency named once for the orders below; every figure in them is a bare number. */}
            {/* AC-BWO-004: billing figures are net of tax — the basis is said once, here. */}
            {canViewBilling && <span className="text-sm text-muted-foreground">{currency} · <TaxBasisLabel treatment="exclusive" showDetails={false} className="whitespace-nowrap text-sm" testId="wo-billing-basis" /></span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {deliveryCandidates.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => deliveryCandidates.length === 1
                ? setBastFor({ row: deliveryCandidates[0], draft: null })
                : setDeliverySelectorOpen(true)}>
                {t('projectDetail.workOrders.action.recordDelivery', 'Record delivery')}
              </Button>
            )}
            {may('view', 'workOrder') && (
              <Link to={`/projects/${encodeURIComponent(projectId)}/orders`} className={buttonClasses('ghost', 'sm')} data-testid="open-work-orders-tab">
                {t('projectDetail.workOrders.action.openWorkOrders', 'Work orders')}
              </Link>
            )}
            <WorkOrderImport projectId={projectId} currency={currency} projectManagerId={projectManagerId} />
            <ExportButton size="sm" rows={filteredOrders} columns={orderExportColumns} entity="Customer orders"
              label={t('common.export', 'Export')} />
          </div>
        </div>

        {/* Filters appear once there is an order to filter. */}
        {rows.length > 0 && <div className="flex flex-wrap items-end gap-2 px-[var(--panel-inset)] pt-4">
          <Combobox searchSurface="order-filter-picker" module="workOrders"
            label={t('projectDetail.workOrders.filter.orders', 'Order')}
            noun="work order"
            value={orderFilter === 'all' ? null : orderFilter}
            selectedOption={orderChoices.find((o) => o.value === orderFilter) ?? null}
            placeholder={t('projectDetail.workOrders.filter.allOrders', 'All orders')}
            clearable
            onClear={() => setListFilter('order', 'all')}
            onChange={(value) => setListFilter('order', value)}
            loadOptions={() => Promise.resolve(orderChoices)}
            className="min-w-[190px] flex-1 gap-1 sm:flex-none"
          />
          <SelectField
            label={t('projectDetail.workOrders.filter.status', 'Status')}
            value={statusFilter}
            onChange={(value) => setListFilter('status', value)}
            options={[
              { value: 'all', label: t('projectDetail.workOrders.filter.allStatuses', 'All statuses') },
              ...ORDER_STATUSES.map((status) => ({ value: status, label: status })),
            ]}
            wrapperClassName="min-w-[160px] gap-1"
            aria-label={t('projectDetail.workOrders.filter.status', 'Status')}
          />
          {lists.hasLists && <SelectField
            label={t('projectDetail.workOrders.groupBy.label', 'Group by')}
            value={groupBy ?? 'none'}
            onChange={setGroupBy}
            options={[
              { value: 'none', label: t('projectDetail.workOrders.groupBy.none', 'None') },
              ...(lists.liveAreas.length > 0 ? [{ value: 'area', label: t('projectDetail.workOrders.groupBy.area', 'Area') }] : []),
              ...(lists.liveGroups.length > 0 ? [{ value: 'group', label: t('projectDetail.workOrders.groupBy.group', 'Group') }] : []),
            ]}
            wrapperClassName="min-w-[160px] gap-1"
            aria-label={t('projectDetail.workOrders.groupBy.label', 'Group by')}
          />}
        </div>}
        {/* L6/C4: the "Still to invoice" total only adds information across several orders (one order's own line
            already says it); "Not yet submitted" is said only here. An incomplete total is left out — each order
            states why its figures are incomplete. */}
        {billingSummary}

        {isPending ? (
          <ListState variant="loading" rows={4} />
        ) : isError ? (
          <ListState
            variant="error"
            title={t('projectDetail.workOrders.error.title', 'Couldn’t load the work orders')}
            sub={t('projectDetail.workOrders.error.sub', 'The client’s purchase orders for this project could not be read. Retry, or reopen the project.')}
            onRetry={() => refetch()}
          />
        ) : (
          <>

            {visibleCustomerOrders.length === 0 && (lineReadsFailed
              ? <ListState variant="error" title={t('projectDetail.cascade.error', 'The contract could not be loaded.')} onRetry={retryLineReads} />
              : lineReadsPending ? <ListState variant="loading" rows={3} /> : null)}
            {!showQuantities && visibleCustomerOrders.length === 0 && visibleDraftOrders.length === 0 && (
              <p className="px-[var(--panel-inset)] py-4 text-sm text-muted-foreground">
                {t('projectDetail.workOrders.emptyRegister', 'No work orders yet. Create one on the Work orders tab; it draws down the project contract ceiling once issued.')}
              </p>
            )}
            {showQuantities && visibleCustomerOrders.length === 0 && visibleDraftOrders.length === 0 && (
              <p className="px-[var(--panel-inset)] py-4 text-sm text-muted-foreground">
                {t('projectDetail.contract.noOrders', 'No customer orders yet.')}
              </p>
            )}

            {groupBuckets ? groupBuckets.map((bucket) => (
              <section key={bucket.key ?? 'none'} data-testid={`wo-group-${bucket.key ?? 'none'}`} aria-labelledby={`wo-group-h-${bucket.key ?? 'none'}`} className="mt-4">
                <h3 id={`wo-group-h-${bucket.key ?? 'none'}`} className="px-[var(--panel-inset)] text-sm font-semibold">
                  {bucket.entry?.name ?? (groupBy === 'area' ? t('projectDetail.workOrders.groupBy.noArea', 'No area') : t('projectDetail.workOrders.groupBy.noGroup', 'No group'))}
                  <span className="ml-2 font-normal text-muted-foreground">{bucket.rows.length}</span>
                </h3>
                {renderDrafts(bucket.rows.filter((row) => row.status === 'Draft'))}
                {renderCards(bucket.rows.filter((row) => row.status !== 'Draft'))}
              </section>
            )) : <>
              {renderDrafts(visibleDraftOrders)}
              {renderCards(visibleCustomerOrders)}
            </>}
          </>
        )}
      </section>}


      {/* While the read runs on a project with orders, nothing is drawn: most such projects have none of these, and a card that comes and goes moves the page. */}
      {canViewBilling && (orderlessInvoices.length > 0 || invoicesQuery.isError || (!customerOrders.length && !draftOrders.length && !invoiceReadReady)) && <WorkOrdersOrderlessInvoices
        orderlessInvoices={orderlessInvoices}
        currency={currency}
        invoicesRead={invoicesQuery}
        openInvoiceDrawer={openInvoiceDrawer}
      />}

      {canViewBilling && <BillingReconciliation projectId={projectId} workOrderId={null} currency={currency} />}

      {deliverySelectorOpen && <DeliverySelectorDrawer
        open
        candidates={deliveryCandidates}
        onClose={() => setDeliverySelectorOpen(false)}
        onPick={(order) => { setDeliverySelectorOpen(false); setBastFor({ row: order, draft: null }); }}
      />}

      {lineDrawerFor && <WorkOrderLineDrawer
        selected={lineDrawerFor}
        contractLines={projectBilling.data?.contractLines}
        orders={rows}
        acceptancesByWo={acceptancesByWo}
        lineReadsPending={lineReadsPending}
        lineReadsFailed={lineReadsFailed}
        canViewBilling={canViewBilling}
        currency={currency}
        projectId={projectId}
        onClose={() => closeOpenRecord(lineDrawerFor.key, 'workOrderLine')}
        onAllocateLines={(order) => { closeOpenRecord(lineDrawerFor.key, 'workOrderLine'); setLinesFor(order); }}
      />}

      {poDrawerFor && <WorkOrderPoDrawer
        row={poDrawerFor}
        canViewBilling={canViewBilling}
        canSeeValue={canSeeValue}
        currency={currency}
        projectId={projectId}
        onClose={() => { closeOpenRecord(poDrawerFor.id, 'workOrder'); releaseReturn(); }}
        onEdit={(row) => { closeOpenRecord(row.id, 'workOrder'); setFormFor(row); releaseReturn(); }}
      />}

      {invoiceDrawerFor && <WorkOrderInvoiceDrawer
        invoice={invoiceDrawerFor}
        currency={currency}
        onClose={() => closeOpenRecord(invoiceDrawerFor.id, 'workOrderInvoice')}
      />}

      {claimDrawerFor && <WorkOrderClaimDrawer
        claim={claimDrawerFor}
        canBill={canBill}
        canRaise={!(nativeRaise && claimDrawerFor.kind === 'time_materials')}
        currency={currency}
        projectId={projectId}
        today={orgDay ?? undefined}
        documents={documents.data ?? []}
        onClose={() => closeOpenRecord(claimDrawerFor.id, 'workOrderClaim')}
        onRaise={(claim) => { closeOpenRecord(claim.id, 'workOrderClaim'); setRaiseFor({ claim, idempotencyKey: crypto.randomUUID() }); }}
        onAttachEvidence={(claimId) => { closeOpenRecord(claimId, 'workOrderClaim'); setEvidenceFor(claimId); }}
      />}

      <WorkOrdersModals
        boqRows={boqRows}
        documentRows={documents.data ?? []}
        documentsPending={documents.isPending}
        documentsError={documents.isError}
        onRetryDocuments={() => { void documents.refetch(); }}
        rows={rows}
        allocations={lines.data ?? []}
        allocationsById={allocationsByWo}
        acceptancesByWo={acceptancesByWo}
        contractLines={projectBilling.data?.contractLines ?? []}
        summary={summary}
        currency={currency}
        currencyPrefix={prefix}
        projectId={projectId}
        projectName={projectName}
        liveDownPayment={liveDownPayment}
        onCreateOrder={async (input) => { await create.mutateAsync({ input, projectId }); setFormFor(undefined); }}
        evidenceAttachedIds={(claimRows.find((claim) => claim.id === evidenceFor)?.evidence ?? []).map((evidence) => evidence.document_id)}
        evidenceEarlierIds={(() => {
          const current = claimRows.find((claim) => claim.id === evidenceFor);
          if (!current?.work_order_id) return [];
          return [...new Set(claimRows.filter((claim) => claim.id !== current.id && claim.work_order_id === current.work_order_id)
            .flatMap((claim) => claim.evidence.map((evidence) => evidence.document_id)))];
        })()}
        claimSources={[boq, projectBilling, lines, claimsQuery].map((query, index) => ({
          name: [t("projectDetail.billing.sources.boq", "contract lines"), t("projectDetail.billing.sources.billing", "billing figures"), t("projectDetail.billing.sources.allocations", "order allocations"), t("projectDetail.billing.sources.claims", "billing claims")][index],
          pending: query.isPending, error: query.isError, retry: () => { void query.refetch(); },
        }))}
        linesSources={[
          { query: boq, name: t('projectDetail.billing.sources.boq', 'contract lines') },
          { query: projectBilling, name: t('projectDetail.billing.sources.billing', 'billing figures') },
          { query: lines, name: t('projectDetail.billing.sources.allocations', 'order allocations') },
        ].map(({ query, name }) => ({ name, pending: query.isPending, error: query.isError, retry: () => { void query.refetch(); } }))}
        assessOpen={assessOpen}
        percentOpen={percentOpen}
        formFor={formFor}
        linesFor={linesFor}
        bastFor={bastFor}
        withdrawFor={withdrawFor}
        confirmFor={confirmFor}
        valueFor={valueFor}
        invoiceFor={invoiceFor}
        clientId={clientId}
        claimFor={claimFor}
        newClaimOpen={newClaimOpen}
        evidenceFor={evidenceFor}
        raiseFor={raiseFor}
        nativeRaise={nativeRaise}
        withdrawClaimFor={withdrawClaimFor}
        pending={pending}
        overCommit={overCommit}
        bastMutations={quantityMutations}
        claimMutations={billingMutations}
        transition={transition}
        canIssue={canIssue}
        canEditLinesFor={canEditOrderLines}
        onCloseAssessment={() => setAssessOpen(false)}
        onSaveAssessment={saveAssessment}
        onError={fail}
        onClosePercent={() => setPercentOpen(false)}
        onCloseForm={() => setFormFor(undefined)}
        onUpdateOrder={runUpdate}
        onCloseLines={closeLines}
        onCreateLine={async (workOrderId, boqItemId, quantity) => { await quantityMutations.createLine.mutateAsync({ workOrderId, boqItemId, quantity }); savedLines.current.add(boqItemId); }}
        onUpdateLine={async (id, quantity) => { await quantityMutations.updateLine.mutateAsync({ id, quantity }); savedLines.current.add(boqItemOfLine(id)); }}
        onDeleteLine={async (id) => { const boqItemId = boqItemOfLine(id); await quantityMutations.deleteLine.mutateAsync(id); savedLines.current.delete(boqItemId); }}
        onCloseBast={() => setBastFor(null)}
        onSaveBast={runPrepare}
        onWithdrawBast={runWithdrawBast}
        onCloseWithdraw={() => setWithdrawFor(null)}
        onConfirmBast={runConfirmBast}
        onCloseConfirm={() => setConfirmFor(null)}
        currentValueText={valueFor ? valueWithBasis(valueFor) : ''}
        onCloseValue={() => setValueFor(null)}
        onSaveValue={runSetValue}
        onCloseInvoice={() => setInvoiceFor(null)}
        onInvoiceCreated={(invoice) => {
          setCreatedInvoice({ id: invoice.id, native: revenueMode === 'native' });
          if (revenueMode === 'native') {
            toast(t('projectDetail.workOrders.billing.toast.nativeCreated', 'Draft invoice created in PMO'), undefined, 'success');
          } else {
            toast(t('projectDetail.workOrders.billing.toast.created', 'Draft invoice created'), undefined, 'success');
          }
          setInvoiceFor(null);
        }}
        onCloseClaim={() => { setClaimFor(null); setNewClaimOpen(false); }}
        onSaveClaim={saveClaim}
        onClaimError={failClaim}
        onCloseEvidence={() => setEvidenceFor(null)}
        onAttachEvidence={attachEvidence}
        onEvidenceError={failClaim}
        onRaise={runRaiseClaimInvoice}
        onCloseRaise={() => setRaiseFor(null)}
        onWithdrawClaimConfirm={runWithdrawClaim}
        onCloseWithdrawClaim={() => setWithdrawClaimFor(null)}
        onTransition={runTransition}
        onCloseTransition={() => setPending(null)}
        onAcknowledgedIssue={runAcknowledgedIssue}
        onCloseOverCommit={() => setOverCommit(null)}
      />

    </div>
    </WorkOrderAlertCountsProvider>
    </ContractOrderReadsProvider>
  );
};

/** #2668: the organisation's area and group lists load once for the tab, its cards and its form. */
const WorkOrdersTab: React.FC<WorkOrdersTabProps> = (props) => {
  const [listsNeeded, setListsNeeded] = useState(false);
  const onNeedLists = React.useCallback(() => setListsNeeded(true), []);
  return <WorkOrderListsProvider enabled={props.showOrderList !== false || listsNeeded}><WorkOrdersTabInner {...props} onNeedLists={onNeedLists} /></WorkOrderListsProvider>;
};

export default WorkOrdersTab;
