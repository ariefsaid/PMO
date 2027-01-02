import { DecisionSurface } from '@/src/components/blocks/DecisionNotice';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useStockItems } from '@/src/hooks/useStock';
import { usePurchaseCaseRead } from '@/src/hooks/usePurchaseCaseRead';
import { FollowUpTaskButton } from '@/src/components/tasks/FollowUpTaskButton';
import { SupplierRiskNote } from '@/src/components/SupplyRiskWarning';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { useProjectWorkOrderNames } from '@/src/hooks/useWorkOrders';
import { Avatar } from '@/src/components/blocks/Avatar';
import { useDomainOwnershipMode } from '@/src/hooks/useDomainOwnershipMode';
import { useProcurementItemEligibility } from '@/src/hooks/useProcurementItemEligibility';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { safeTrack, trackJobDone, trackJobStarted, trackJobStartedOnce, cancelJobStarted } from '@/src/lib/analytics';
import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useParams, useNavigate, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { FigureScope } from '@/src/components/blocks/figures';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { CompanyNameLink } from '@/src/components/blocks/CompanyNameLink';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { metaLine } from '@/src/lib/ui/metaLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { DecisionPopover } from '@/src/components/blocks/DecisionPopover';
import { recordMenuOpener } from '@/src/lib/ui/recordMenuOpener';
import { PurchaseApprovalChain } from '@/src/components/procurement/PurchaseApprovalChain';
import { usePurchaseTierReads } from '@/src/hooks/usePurchaseTier';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { Dialog, DialogPopup, DialogPortal } from '@/src/components/shadcn/dialog';
import { Combobox, TextArea } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { useProcurementDetail, useProcurementMutations } from '@/src/hooks/useProcurementDetail';
import { useSavedRentalChecks } from '@/src/hooks/useEquipmentAvailability';
import { useProcurementCrudMutations } from '@/src/hooks/useProcurementCrud';
import { useProcurementRecordMutations } from '@/src/hooks/useProcurementRecords';
import { useErpOrphans } from '@/src/hooks/useErpPurchases';
import { useErpItemOptions } from '@/src/hooks/useErpItemOptions';
import { useVendorOptions } from '@/src/hooks/useFkOptions';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { can, isDeliveryRole, listsOwnProjectsOnly } from '@/src/auth/policy';
import RentalCheckHistory from './equipment/RentalCheckHistory';
import RentalPanel from '@/src/components/procurement/RentalPanel';
import { mayDecideRoutedApproval, approvalRouteNote, approverName } from '@/src/lib/procurement/approvalRoute';
import { useOperationalWaitingRoute } from '@/src/hooks/useOperationalWaitingRoute';
import { useRoleOptions } from '@/src/hooks/useRoleOptions';
import { withTabSwitchNavState } from '@/src/lib/tabSwitchNav';
import { useAuth } from '@/src/auth/useAuth';
import { ProcurementDetailsTab, ProcurementItemsTab, ProcurementQuotesTab, type ItemsTabProps } from './procurement/ProcurementDetailTabs';
import { LinePlanPanel } from './procurement/LinePlanPanel';
import { OrderReceivingProgress } from './stock/OrderReceivingProgress';
import { procurementAttachTargets, procurementDetailRows, procurementTabs, tabFromParam, type ProcTab } from './procurement/procurementDetailView';
import { useProcurementDecision } from './procurement/useProcurementDecision';
import { RecordOrderDialog } from './procurement/RecordOrderDialog';
import { PaymentCeilingNotice } from './procurement/PaymentCeilingNotice';
import { ProcurementHeaderEdit } from './procurement/ProcurementHeaderEdit';
import { ProcurementLedger } from './procurement/ProcurementLedger';
import { PayBlockNote } from './procurement/PayBlockNote';
import { BillMatchDrawer } from './procurement/BillMatchDrawer';
import { MatchLinesEditor } from './procurement/MatchLinesEditor';
import { usePayBlock } from '@/src/hooks/usePayBlock';
import { OdooCaseStatus } from './procurement/OdooCaseStatus';
import { useProcurementGates } from '@/src/hooks/useProcurementGates';
import { usePurchaseOrderSettings } from '@/src/hooks/usePurchaseOrderSettings';
import { itemsNetTotal } from '@/src/lib/itemsNet';
import { hasPayableBill, invoicedById, purchaseHasValue } from '@/src/lib/procurement/purchaseValue';
import { formatCurrency } from '@/src/lib/format';
import { formatRelativeTime } from '@/src/lib/relativeTime';
import { recordableFirstKinds } from './procurement/firstDocument';
import { useLinkedErpDocuments } from '@/src/hooks/useErpPurchaseLinks';
import { LinkedErpDocuments } from './procurement/LinkedErpDocuments';
import { AttachedJournalLines } from './procurement/AttachedJournalLines';
import { ProcurementMicrosoftReferences } from './procurement/ProcurementMicrosoftReferences';
import { useProcurementWithholding } from './procurement/useProcurementWithholding';
import { VendorWithholdingSlipRecordForm, VendorWithholdingSlipHistory } from './procurement/ProcurementWithholding';
import { VendorWithholdingSlipDetails } from './procurement/VendorWithholdingSlipDetails';
import { ProcurementDecisionZone } from './procurement/ProcurementDecisionZone';
import { buildLedgerRows } from '@/src/lib/db/procurementLedger';
import {
  type ProcurementStatus,
  type ProcurementDetail,
} from '@/src/lib/db/procurementLifecycle';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useAgentContextPublisher } from '@/src/lib/agent/context/useAgentContext';
import { useListReturn } from '@/src/hooks/useListReturn';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { RecordHistoryLink } from '@/src/components/history/RecordHistoryLink';
import { RecordHistory } from '@/src/components/history/RecordHistory';
import { ProcurementOverview } from './procurement/ProcurementOverview';
import { PanelCard } from '@/src/components/blocks/PanelCard';
import { handleInlineRowKeys } from '@/src/components/blocks/form/inlineRow';
import { PurchaseRequests } from './payment-requests/PurchaseRequests';
import { purchaseActions } from './payment-requests/purchasePayState';
import { RequestPaymentAction } from './payment-requests/slots/RequestPaymentAction';
import { useMayRequestPayment } from './payment-requests/useMayRequestPayment';
import { PaidBillReference } from './payment-requests/slots/PurchaseReference';
import { TaxChooser } from './payment-requests/slots/TaxChooser';
import { paidStepTaxKey, useStepReason, useStepStore, StepEntryProvider } from './payment-requests/steps/stepEntry';
import { RecordCaptureForm, type CreateRecordInput, type RecordKind } from './procurement/RecordCaptureForm';
import { DecisionSupportPanel } from '@/src/components/procurement/DecisionSupportPanel';
import { PANEL_VISIBLE_STATUSES } from '@/src/lib/procurement/computeBudgetSignal';
import { ProcurementBudgetSignal, ProcurementMoneySummary, ProcurementTimeline, StageTrackerWithReceived } from './procurement/detail/ProcurementDetailPanels';
import type { ErpPurchaseRow } from '@/src/lib/repositories/erpPurchases';
import { selectedQuotation } from '../components/procurement';
import { BillCoverSections } from './procurement/BillCoverSection';
import { PaymentChannelSection } from './procurement/PaymentChannelSection';
import { ProcurementStatusPill } from '@/src/components/procurement/ProcurementStatusPill';
import { stageForStatus } from '@/src/lib/procurement/stage';
import {
  allowedActions,
  canApproveReject,
  canRecordBillAtStatus,
  canSource,
  INVOICE_PAY_ROLES,
  RECEIPT_ROLES,
  sodGateMessage,
  sortActions,
  stateMainAction,
} from '@/src/lib/procurement/mainAction';

const LinkErpDocumentsDialog = lazyWithPreload(() => import('./procurement/LinkErpDocumentsDialog').then((module) => ({ default: module.LinkErpDocumentsDialog })));

/**
 * #3270: the decorative header glyph for the one current-stage action. Keyed on the
 * transition's target status (the same stable key the SoD/RPC gates use), never on a
 * translated label. The label remains the accessible name; the icon is aria-hidden.
 */
const mainActionIcon = (to: ProcurementStatus): IconName => {
  switch (to) {
    case 'Requested': return 'arrow-up';
    case 'Approved': return 'check';
    case 'Vendor Quoted': return 'doc';
    case 'Quote Selected': return 'check';
    case 'Ordered': return 'cart';
    case 'Received': return 'inbox';
    case 'Vendor Invoiced': return 'doc';
    case 'Paid': return 'dollar';
    case 'Rejected': return 'back';
    case 'Draft': return 'pencil';
    case 'Cancelled': return 'x';
    default: return 'chev';
  }
};

// ---------------------------------------------------------------------------
// Tabbed record shell (mirrors ProjectDetail's `/projects/:id/:tab`). Default tab =
// Overview (status-at-a-glance: stepper above + the Overview bento). An absent/unknown
// :tab defaults to Overview and is role-invariant (CW-7); an explicit :tab always wins.
// ---------------------------------------------------------------------------
/** Runs `run` once after mount (a hand-off that must see the fully derived page state). */
const RunOnMount: React.FC<{ run: () => void }> = ({ run }) => {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    run();
  }, [run]);
  return null;
};


type TimelineWithOrdersProps = React.ComponentProps<typeof ProcurementTimeline>;
/** ENG-5 (partly): a requester sees their request past Draft. Start and done in one step. */
const trackRequestSeen = () => safeTrack(() => { trackJobStarted('ENG-5'); trackJobDone('ENG-5'); });

const TimelineWithOrders: React.FC<TimelineWithOrdersProps> = (props) => {
  const p = props.procurement;
  const records = [...(p.purchase_requests ?? []), ...(p.purchase_orders ?? []), ...(p.receipts ?? []), ...(p.invoices ?? [])];
  const hasAttribution = records.some((record) => Boolean(record.work_order_id));
  return hasAttribution && p.project_id ? <TimelineWithReadableOrders {...props} records={records} projectId={p.project_id} /> : <ProcurementTimeline {...props} />;
};
const TimelineWithReadableOrders: React.FC<TimelineWithOrdersProps & { records: Array<{ id: string; work_order_id: string | null }>; projectId: string }> = ({ records, projectId, ...props }) => {
  const orders = useProjectWorkOrderNames(projectId);
  const ordersById = new Map((orders.data ?? []).map((order) => [order.id, order]));
  const workOrderLinks: Record<string, { id: string; label: string }> = {};
  for (const record of records) {
    const order = record.work_order_id ? ordersById.get(record.work_order_id) : undefined;
    if (order) workOrderLinks[record.id] = { id: order.id, label: order.wo_number ?? order.title };
  }
  return <ProcurementTimeline {...props} workOrderLinks={workOrderLinks} />;
};

/**
 * The Items tab with the stock list that names its lines. The list is read only while it is used: a line can be edited
 * (the standard-item picker) or a line already names a stock item (its code shows under the name). An ERP-owned catalogue never uses it.
 */
const ItemsTabWithStock: React.FC<Omit<ItemsTabProps, 'stockItems'>> = (props) => {
  const needed = !props.erpItems.connected && (props.canEditItems || props.p.items.some((item) => item.stock_item_id));
  const stockItems = useStockItems(true, { enabled: needed });
  return <ProcurementItemsTab {...props} stockItems={(stockItems.data ?? []).map((item) => ({ id: item.id, code: item.code, name: item.name, archived: Boolean(item.archived_at) }))} />;
};

const ProcurementDetails: React.FC = () => {
  const { t } = useTranslation(['common', 'waitingList', 'walkMoney', 'procurement', 'approvalInbox', 'paymentRequests']);
  const { procurementId, tab: tabParam } = useParams<{ procurementId: string; tab?: string }>();
  // Active tab from the URL :tab param (deep-linkable, role-invariant default Overview).
  const tab = tabFromParam(tabParam);
  // ADR-0016: write affordances gate on the REAL JWT role (not the impersonated
  // effectiveRole) so the buttons shown match what the RPC will actually honor.
  const { realRole, effectiveRole } = useEffectiveRole();
  const ownProjectsOnly = listsOwnProjectsOnly(realRole, useBuiltInRoleKey());
  // The Operational Manager (2911) reads every project's procurement, read-only unless they are otherwise in scope.
  const overseesProjects = realRole === 'Project Manager' && !ownProjectsOnly;
  const may = usePermission();
  // The case-read answer only lets an Engineer or a Project Manager inspect a record outside their own scope; every other role is in scope already.
  const mayReadAllCases = usePurchaseCaseRead(realRole === 'Engineer' || realRole === 'Project Manager');
  // roles-that-decide FR-RTD-009: the database gate says whether this person orders by built-in role (view-as never widens it).
  const mayOrderByRole = useMayOrderPurchases() && realRole === effectiveRole;
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const afterFirstData = useAfterFirstData();
  const { toast } = useToast();
  const bupotParams = new URLSearchParams(location.search);
  const bupotId = bupotParams.get('bupot');
  const targetInvoiceId = bupotId ? bupotParams.get('bupotBill') : null;

  // Only the Documents tab's Void bill action reads whether the organisation has an active ERP binding.
  const ownership = useDomainOwnershipMode('procurement', { orgBinding: tab === 'files' && may('void', 'procurementInvoice') });
  const itemEligibility = useProcurementItemEligibility(procurementId, ownership.mode === 'external');
  const detailQuery = useProcurementDetail(procurementId);
  // The approval chain's amount tiers need nothing of the record, so they are asked beside it, not after it.
  usePurchaseTierReads(!detailQuery.data || detailQuery.data.status === 'Requested');
  // #3864: with the three-way match on, a bill with no lines (or held for another reason) turns the pay buttons off and says why.
  const payGate = usePayBlock(detailQuery.data, mayOrderByRole);
  const [payDialog, setPayDialog] = useState<{ kind: 'lines' | 'match'; billId: string; label: string } | null>(null);
  // A saved check is keyed by the route id, so it need not wait for the purchase's invoice list.
  // The same query is consumed by RentalCheckHistory after the record becomes visible.
  useSavedRentalChecks(undefined, may('transition', 'equipmentAvailability') ? procurementId : undefined);
  // An Ordered purchase is ASSIGNED to the people 1560 puts on the receipt list (an Admin, the actual requester while
  // their role may record a receipt, and this project's own PM) — not every Finance/Executive, not another project's
  // PM, and no light account (the receipt gate refuses a light caller). Only fetched while Ordered.
  const orderedHere = detailQuery.data?.status === 'Ordered';
  // The line names who the receipt waits for; the people who can record it themselves never see it, so it is not read for them.
  const receiptWaiting = useOperationalWaitingRoute('delivery_record', procurementId, orderedHere && !(detailQuery.data?.requested_by_id === currentUser?.id || RECEIPT_ROLES.has(realRole ?? '')));
  const { label: roleLabel } = useRoleOptions();
  const linkedErpQuery = useLinkedErpDocuments(procurementId);
  const linkedDocs = linkedErpQuery.data ?? [];
  // The purchase rules explain a blocked first step in the Documents tab's ledger; no other tab shows them.
  const gates = useProcurementGates(tab === 'files' && afterFirstData).data;
  const purchaseRead = detailQuery.data;
  const paymentRequest = useMayRequestPayment(purchaseRead ? {
    status: purchaseRead.status, approved: purchaseRead.approved_by_id !== null, hasRequest: Boolean(purchaseRead.pr_number) || (purchaseRead.purchase_requests?.length ?? 0) > 0, hasReceipt: (purchaseRead.receipts?.length ?? 0) > 0,
  } : null, afterFirstData);
  const poSettingsQuery = usePurchaseOrderSettings({ enabled: tab === 'overview' });
  const mutations = useProcurementMutations(procurementId ?? '');
  const crud = useProcurementCrudMutations(procurementId ?? '');
  const recordMutations = useProcurementRecordMutations(procurementId ?? '');
  const erpItems = useErpItemOptions('purchase');
  const withholding = useProcurementWithholding();
  const setBupotSelection = (slipId: string | null) => {
    const params = new URLSearchParams(location.search);
    if (slipId) {
      params.set('bupot', slipId);
      params.delete('bupotBill');
    } else {
      params.delete('bupot');
      params.delete('bupotBill');
    }
    const query = params.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}${location.hash}`, { replace: !slipId });
  };

  // Vendor name map for VendorQuotesTab — reuses the cached FK option list so
  // there is no extra fetch; org_id scoping is handled by RLS inside the repo.
  const maySeePrices = useMaySeePrices();

  const [mutationError, setMutationError] = useState<string | null>(null);
  const [captureDirty, setCaptureDirty] = useState(false);
  const [headerDirty, setHeaderDirty] = useState(false);
  const [pendingCaptureLeave, setPendingCaptureLeave] = useState<(() => void) | null>(null);
  const [notesInput, setNotesInput] = useState('');
  // The button the approval popover sits on.
  const [decisionAnchor, setDecisionAnchor] = useState<HTMLElement | null>(null);
  const [showCreateGR, setShowCreateGR] = useState(false);
  const [showCreateVI, setShowCreateVI] = useState(false);
  const [captureKind, setCaptureKind] = useState<RecordKind | null>(null);
  const [autoOpenFirstDocument, setAutoOpenFirstDocument] = useState<RecordKind | null>(null);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(tabParam === 'history');
  const quoteAutoOpen = useRef(false);
  // CW-3a: the header Edit affordance (RecordHeader action zone) toggles the inline
  // header-edit panel. Procurement's role-allowed header action set is Edit only —
  // there is no archive/delete (Cancel is a lifecycle transition, in the action zone).
  const [headerEditOpen, setHeaderEditOpen] = useState(false);
  const [vendorPickerOpen, setVendorPickerOpen] = useState(false);
  const [vendorDialogHost, setVendorDialogHost] = useState<HTMLElement | null>(null);
  // The supplier list serves the quotes tab, the open supplier picker and the open withholding form; no other view reads it.
  const vendorQuery = useVendorOptions({ enabled: tab === 'quotes' || vendorPickerOpen || Boolean(withholding.recordInvoice) });
  const { data: vendorOptions } = vendorQuery;
  const vendorReferencesReady = !vendorQuery.isPending && !vendorQuery.isError && vendorOptions !== undefined;
  const vendorMap: Record<string, string> = React.useMemo(
    () => Object.fromEntries((vendorOptions ?? []).map((o) => [o.value, o.label])),
    [vendorOptions],
  );
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const savingVendor = useRef(false);
  // O3 (AC-W3-O3): "Mark Vendor Invoiced" inline capture — open when the user
  // clicks the action so invoice details are captured BEFORE the transition fires.
  const [showVICapture, setShowVICapture] = useState(false);
  useEffect(() => {
    if (captureKind === null && !showCreateGR && !showCreateVI && !showVICapture) setCaptureDirty(false);
  }, [captureKind, showCreateGR, showCreateVI, showVICapture]);
  // Job starts: PUR-1 RFQ capture, PUR-3 purchase order capture, PUR-4 goods receipt form, PUR-5 invoice capture.
  useEffect(() => {
    if (captureKind === 'payment') safeTrack(() => trackJobStartedOnce('AP-2'));
    if (captureKind === 'rfq') safeTrack(() => trackJobStarted('PUR-1'));
    if (captureKind === 'purchase_order') safeTrack(() => trackJobStarted('PUR-3'));
  }, [captureKind]);
  useEffect(() => { if (showCreateGR) safeTrack(() => trackJobStarted('PUR-4')); }, [showCreateGR]);
  useEffect(() => { if (showVICapture || showCreateVI) safeTrack(() => trackJobStarted('PUR-5')); }, [showVICapture, showCreateVI]);
  const erpOrphanQuery = useErpOrphans(undefined, { enabled: linkDialogOpen });

  // FR-AXP-021 (Track C): publish the loaded record to the live agent context so a
  // follow-up like "summarize this" grounds to the viewed procurement case —
  // grounding only (NFR-AXP-SEC-003), never an authorization signal. Placed before
  // any early return (Rules of Hooks) — cleared on unmount/navigate.
  // Reads `detailQuery.data` directly (not a pre-aliased local) so the later reads of
  // `detailQuery.data` (after the loading/no-access/error guards below) keep their
  // discriminated-union narrowing — an early `const data = detailQuery.data` alias
  // would break CFA at the point of use further down (strict-mode TS2339/TS2322).
  const { setEntity } = useAgentContextPublisher();
  useLayoutEffect(() => {
    if (!detailQuery.data) return;
    if (isDeliveryRole(realRole) && detailQuery.data.requested_by_id !== currentUser?.id) return;
    if (ownProjectsOnly && detailQuery.data.project?.project_manager_id !== currentUser?.id) return;
    setEntity({ type: 'procurement_case', id: detailQuery.data.id, label: detailQuery.data.title });
    return () => setEntity(undefined);
  }, [detailQuery.data, setEntity, realRole, ownProjectsOnly, currentUser?.id]);

  // Arrival capture links are emitted by the procurement creation flow. Consume the
  // query once, open the existing record capture, then keep unrelated query state.
  useEffect(() => {
    if (!detailQuery.data) return;
    const params = new URLSearchParams(location.search);
    const requested = params.get('record');
    if (!requested) return;
    let nextPath = location.pathname;
    if (requested === 'receipt') setShowCreateGR(true);
    else if (requested === 'invoice') setShowVICapture(true);
    else if (requested === 'po') {
      setAutoOpenFirstDocument('purchase_order');
      nextPath = `/procurement/${procurementId}/files`;
    }
    else if (requested === 'payment') setCaptureKind('payment');
    else if (requested === 'quotation') {
      quoteAutoOpen.current = true;
      nextPath = `/procurement/${procurementId}/quotes`;
    }
    params.delete('record');
    const query = params.toString();
    navigate(`${nextPath}${query ? `?${query}` : ''}${location.hash}`, {
      replace: true,
      ...(requested === 'quotation' ? { state: withTabSwitchNavState(location.state) } : {}),
    });
  }, [detailQuery.data, location.hash, location.pathname, location.search, location.state, navigate, procurementId]);

  // Back to the Procurement index (AC-NAV-007/AC-LRC-005): `returnToList` navigates to the
  // captured Procurement list URL when the record was opened from a narrowed list, and falls
  // back to the bare index with clean state for a direct/copied link. The desktop parent
  // breadcrumb reads the same context via App.tsx's `contextualListReturnNavigation`.
  const { returnToList } = useListReturn({ list: 'procurement' });
  const guardCaptureLeave = useUnsavedChangesGuard({
    dirty: captureDirty || headerDirty,
    guardHistory: true,
    onBlocked: (leave) => setPendingCaptureLeave(() => leave),
  });
  const paymentCaptureSaved = useRef(false);
  useEffect(() => () => { safeTrack(() => cancelJobStarted('AP-2')); }, [procurementId]);
  const closeCapture = () => {
    if (captureKind === 'payment' && !paymentCaptureSaved.current) safeTrack(() => cancelJobStarted('AP-2'));
    paymentCaptureSaved.current = false;
    setCaptureDirty(false);
    setCaptureKind(null);
  };
  const goBack = () => guardCaptureLeave(() => {
    if (location.key !== 'default') {
      navigate(-1);
      return;
    }
    returnToList('procurement');
  });

  // Deep-linkable tab switch (mirrors ProjectDetail) — replace so tab changes don't
  // pile up in history. The shell route is `/procurement/:procurementId/:tab?`.
  // list-working-set-return (#682): forward the current router state so a captured
  // `pmoListReturn` context (and any one-shot scroll restore) survives a tab switch.
  // #879: mark the navigation as an in-page tab switch so AppShell's route-focus
  // effect keeps focus in the tab bar (WCAG 2.4.3); Tabs moves focus to the new tab.
  const setTab = (next: ProcTab) =>
    navigate(`/procurement/${procurementId}/${next}`, {
      replace: true,
      state: withTabSwitchNavState(location.state),
    });
  const { collectStepEntries } = useStepStore();
  const payTaxReason = useStepReason(procurementId ? paidStepTaxKey(procurementId) : null);
  const { pendingConfirm, setPendingConfirm, onActionClick, commitConfirm, recordOrder, supplierSaved, submitVICapture, confirmInFlight } =
    useProcurementDecision(detailQuery.data, mutations, {
      setTab, notesInput, setNotesInput, setMutationError, setShowCreateGR, setShowCreateVI, setShowVICapture, setCaptureKind,
      refresh: () => detailQuery.refetch(),
    });
  useEffect(() => {
    if (!tabParam || !['documents', 'history', 'timeline'].includes(tabParam)) return;
    if (tabParam === 'history') setHistoryOpen(true);
    navigate(`/procurement/${procurementId}/${tabParam === 'documents' ? 'files' : 'overview'}${location.search}${location.hash}`, {
      replace: true,
      state: withTabSwitchNavState(location.state),
    });
  }, [tabParam, procurementId, location.search, location.hash, location.state, navigate]);
  useEffect(() => {
    if (!quoteAutoOpen.current || tabParam !== 'quotes') return;
    document.querySelector<HTMLButtonElement>('[data-testid="add-quotation"]')?.click();
    quoteAutoOpen.current = false;
  }, [tabParam]);

  // ── Loading (AC-804, NFR-PROC-UI-001) ────────────────────────────────────
  if (detailQuery.isPending) {
    return (
      <>
        <BackBar label={t('procurementDetail.backToProcurement', 'Procurement')} phoneOnly onBack={goBack} />
        <div data-testid="procurement-loading">
          <ListState variant="loading" shape="detail" rows={6} />
        </div>
      </>
    );
  }

  // ── No access / not found (polish #3) ────────────────────────────────────
  // A record the viewer cannot read under RLS comes back as a single-row miss
  // (PostgREST `PGRST116`), surfaced through the query's error. Rather than the
  // blank main area / generic transient-error state, render a clear, calm
  // "no access" notice (an Engineer reaching a PR that isn't theirs is the canonical
  // case). RLS is the real authority; this is the honest UI projection of it.
  const errCode = (detailQuery.error as { code?: string } | null | undefined)?.code;
  const isNoAccess = errCode === 'PGRST116';
  // NOTE: no `!detailQuery.isPending` conjunct here — the loading guard above already
  // returned on that variant, so `isPending` is always false at this point; keeping it
  // in the chain narrows `detailQuery` to `never` under strict mode (every remaining
  // non-error `QueryObserverResult` variant types `data` as non-optional `TData`, so
  // `!detailQuery.data` is provably unreachable once `isPending` is also excluded —
  // the "no isPending" phrasing avoids that dead conjunct, not a behavior change).
  if (isNoAccess || (!detailQuery.isError && !detailQuery.data)) {
    return (
      <>
        <BackBar label={t('procurementDetail.backToProcurement', 'Procurement')} phoneOnly onBack={goBack} />
        {/* BackBar above already carries the "Back to Procurement" escape route,
            so the empty state does not repeat it (avoids a duplicate control). */}
        <div data-testid="procurement-no-access">
          <ListState
            variant="empty"
            icon="lock"
            titleAsPageHeading
            title={t('procurementDetail.accessDenied.title', "You don't have access to this record")}
            sub={t(
              'procurementDetail.accessDenied.sub',
              "This procurement case either doesn't exist or isn't visible to your role. If you created it, open it from your procurement list.",
            )}
          />
        </div>
      </>
    );
  }

  // ── Error (AC-804) — a genuine transient failure (offer Retry) ───────────
  if (detailQuery.isError) {
    return (
      <>
        <BackBar label={t('procurementDetail.backToProcurement', 'Procurement')} phoneOnly onBack={goBack} />
        <ListState
          variant="error"
          title={t('procurementDetail.error.title', 'Procurement could not be loaded.')}
          sub={t('procurementDetail.error.sub', 'Something went wrong fetching the procurement details.')}
          onRetry={() => detailQuery.refetch()}
        />
      </>
    );
  }

  const p: ProcurementDetail = detailQuery.data;
  const role = realRole ?? '';
  // 2895: marking Paid and recording a payment — Finance and Admin, never the Billing Officer job role.
  const mayPay = INVOICE_PAY_ROLES.has(role) && may('pay', 'procurement');
  // The record's own project embed carries the manager (#2107): no second read, so no pending state to wait on.
  const managerId = p.project?.project_manager_id;
  // The requester always sees their own procurement, whatever project (or none) it sits on.
  const raisedByMe = !!currentUser?.id && p.requested_by_id === currentUser.id;
  // A person the database lets order purchases (actor_may_order_purchases, the same gate the record read uses) opens any purchase
  // of the organisation; money stays behind the access-level views below.
  const namedApprover = p.status === 'Requested' && Boolean(currentUser?.id && p.approvalRoute?.approvers.some((a) => a.id === currentUser.id));
  // A buyer in the ordering audience is already admitted by mayOrderByRole; only the officer's rental scope is added here.
  // 2908: the equipment manager approves a held rental bill's exception, so opens any rental purchase.
  // The read policy returns to an equipment officer only their own requests and purchases of a rental type, so a row that arrived is
  // in scope; a rental saved without a start date is still a rental.
  const billJobScope = (role === 'Engineer' && currentUser?.built_in_role === 'equipment_officer')
    || (p.rental_from != null && role === 'Project Manager' && currentUser?.built_in_role === 'equipment_manager');
  const billJobRole = role === 'Engineer' && (currentUser?.built_in_role === 'buyer' || currentUser?.built_in_role === 'equipment_officer');
  const ordinaryRecordScope = namedApprover || mayOrderByRole || billJobScope || (role === 'Engineer'
    ? raisedByMe
    : role === 'Project Manager'
      ? raisedByMe || Boolean(p.project_id && p.project != null && managerId === currentUser?.id)
      : true);
  // A recorded decision remains readable after routing stops attaching Requested-only approvers.
  const decidedByMe = Boolean(currentUser?.id && (p.approved_by_id === currentUser.id
    || p.statusEvents.some((event) => event.actor_id === currentUser.id && event.from_status === 'Requested' && ['Approved', 'Rejected'].includes(event.to_status))));
  const readOnlyDecision = decidedByMe && !ordinaryRecordScope;
  const recordInScope = ordinaryRecordScope || decidedByMe;
  const inspectionOnly = (mayReadAllCases || overseesProjects) && !recordInScope;
  if (!recordInScope && !inspectionOnly) {
    return <>
      <div data-testid="mobile-back-bar" className="hidden max-[920px]:block"><BackBar label={t('procurementDetail.backToProcurement', 'Procurement')} onBack={goBack} /></div>
      <div data-testid="procurement-no-access"><ListState variant="empty" icon="lock" titleAsPageHeading title={t('procurementDetail.accessDenied.title', "You don't have access to this record")} sub={t('procurementDetail.accessDenied.sub', "This procurement case either doesn't exist or isn't visible to your role. If you created it, open it from your procurement list.")} /></div>
    </>;
  }
  const isRequester = p.requested_by_id === currentUser?.id;
  // SoD-b: a user cannot pay a request they themselves approved.
  const isApprover = !!currentUser?.id && p.approved_by_id === currentUser.id;
  // 2912: the Project Administrator records an approved project purchase's receipt, supplier invoice and payment.
  const stepRecord = { project_id: p.project_id, status: p.status, approved_by_id: p.approved_by_id, requested_by_id: p.requested_by_id,
    has_bill: hasPayableBill(p.invoices), invoiced_by_id: invoicedById(p.statusEvents), viewOnly: effectiveRole !== realRole };
  const recordsSteps = may('recordSteps', 'procurement', { record: stepRecord });
  const recordsPayment = may('recordPayment', 'procurement', { record: stepRecord, currentUserId: currentUser?.id });
  const invoicePays = mayPay || recordsSteps; // 2895: the Billing Officer never pays; 2912: the Project Administrator records the steps
  const receives = isRequester || RECEIPT_ROLES.has(role) || recordsSteps;
  // D8: sort so primary → outline/success → destructive (Cancel/Reject always last)
  // #803 (FR-APR-030/031/035): routing narrows who may decide. UX only — transition_procurement enforces.
  // 2895: the Billing Officer job role never decides a purchase, whatever the route says.
  const routeAllows = mayDecideRoutedApproval(p.approvalRoute, currentUser?.id, can('decide', 'procurement', { realRole })) && may('approve', 'procurement');
  const routeNote =
    p.approvalRoute && !routeAllows && !isRequester
      ? approvalRouteNote(p.approvalRoute, p.budget_category, t)
      : null;
  const hasValue = purchaseHasValue(p);
  const actions = readOnlyDecision ? [] : sortActions(allowedActions(p.status, role, isRequester, isApprover, t, routeAllows, (p.payments?.length ?? 0) > 0, hasValue, mayOrderByRole, p.planPurchaseContext, recordsSteps, recordsPayment, mayPay));
  const actionFor = (to: ProcurementStatus) => actions.find((action) => action.to === to);
  const stateMain = stateMainAction(p.status, actions, t);
  const transitionMainAction = stateMain?.transition;
  const mainAction = stateMain ? { ...stateMain.transition, label: stateMain.label } : undefined;
  const returnAction = p.status === 'Requested' ? actionFor('Rejected') : undefined;
  const secondaryTransitionActions = actions.filter((action) => action.to !== transitionMainAction?.to && action.to !== 'Rejected' && action.to !== 'Cancelled');
  const isEngineer = role === 'Engineer';
  const approverLimitLine = p.status === 'Requested' && !isRequester && routeAllows && p.approvalRoute
    ? p.approvalRoute.reason === 'within_budget'
      ? t('procurementRecord:approval.withinLimit', 'Within your limit')
      // A route with no named approver says nothing rather than "Goes to" with an empty name.
      : p.approvalRoute.approvers.length > 0
        ? t('procurementRecord:approval.goesTo', 'Goes to {{name}}', { name: p.approvalRoute.approvers.map((approver) => approverName(approver, t)).join(' or ') })
        : null
    : null;
  // #2695: the approver sees how much of the budget line is already used. Text, not colour; absent when the figures are
  // not readable (below approval rank, unknown spending), so it never states a number the server did not give.
  const budgetUsedLine = p.status === 'Requested' && !isRequester && routeAllows
    && p.approvalRoute && p.approvalRoute.lineBudget != null && p.approvalRoute.lineUsed != null
    ? t('procurementRecord:approval.budgetUsed', 'Budget line used {{used}} of {{budget}}', {
        used: formatCurrency(p.approvalRoute.lineUsed, p.currency),
        budget: formatCurrency(p.approvalRoute.lineBudget, p.currency),
      })
    : null;
  // fix-waiting item 3: who the request waits for, from the route the database already computed (never a bare "Waiting for approval").
  const requestedRoute = p.approvalRoute;
  // An Ordered purchase is assigned to the actual people the database's receipt list names (the requester while their
  // role allows it, this project's own manager, an Admin) — not every Finance/Executive. The viewer who can record it
  // already has that action, so the line is for everyone else. Pending says nothing; a failed read offers a retry.
  const canReceiveHere = receives;
  // The held line: the people the database names for the open step (the route for a request, the receipt list for an ordered
  // purchase), the requester of a draft, Finance for a bill waiting for payment. No other state names a holder, so none shows a line.
  const orJoin = t('waitingList:waitingFor.or', ' or ');
  const holderPeople = (names: string[], role?: string | null) => [names.join(orJoin), role].filter(Boolean).join(', ');
  const receiptNames = [...new Set((receiptWaiting.data?.approvers ?? []).map((person) => person.name.trim()).filter(Boolean))];
  const receiptRoles = [...new Set((receiptWaiting.data?.approvers ?? []).map((person) => (person.role ? roleLabel(person.role) : '')).filter(Boolean))];
  let holderProps: RecordHolderLineProps | null = null;
  if (p.status === 'Draft' && p.requested_by?.full_name) {
    holderProps = { holder: p.requested_by.full_name, next: t('procurementRecord:holder.nextSubmit', 'submit it for approval.') };
  } else if (p.status === 'Requested') {
    const route = requestedRoute;
    const who = holderPeople((route?.approvers ?? []).map((approver) => approverName(approver, t)),
      route?.route === 'admin' ? t('waitingList:waitingFor.roleAdmin', 'Admin')
        : route?.route === 'org' ? t('waitingList:waitingFor.roleOrg', 'senior approver')
        : route?.route === 'project' ? t('waitingList:waitingFor.roleProject', 'project approver')
        : t('waitingList:waitingFor.roleFlat', 'project manager or Finance'));
    holderProps = { holder: who, next: t('procurementRecord:holder.nextDecide', 'approve it or return it.'), whoCanAct: routeAllows ? null : who };
  } else if (p.status === 'Ordered' && !canReceiveHere) {
    holderProps = receiptWaiting.isError ? { state: 'failed', onRetry: () => void receiptWaiting.refetch() }
      : receiptNames.length > 0 ? { holder: holderPeople(receiptNames, receiptRoles.join(orJoin)), next: t('procurementRecord:holder.nextReceive', 'record the receipt.') } : null;
  } else if (p.status === 'Vendor Invoiced' && !actionFor('Paid')) {
    holderProps = { holder: t('procurementRecord:holder.finance', 'Finance'), next: t('procurementRecord:holder.nextPay', 'pay it.') };
  } else if (p.status === 'Paid' || p.status === 'Cancelled') {
    holderProps = {};
  }
  // AC-IXD-PROC-004 (PROC-004): the chosen quote that backs the "Selected quote" tile + the
  // QuotationsSection row pill. Centralized in components/procurement.ts so the binding holds
  // from the `Quote Selected` state onward through Paid — preferring the RPC's is_selected flag,
  // with a header-match fallback so the tile never silently reverts to "Pending" on flag drift.
  const selectedQuote = selectedQuotation(p.status, p.quotations, {
    total_value: p.total_value,
    vendor_id: p.vendor_id,
  });

  // ── CRUD affordance gating (clarity projection; RLS/RPC is the authority) ──
  const isDraft = p.status === 'Draft';
  const isRejected = p.status === 'Rejected';
  // Header edit: requester may edit while Draft/Rejected (record-scoped entity edit).
  // A8: Admin break-glass header edit while Draft/Rejected (RLS 0010 permits; edit is not an SoD axis).
  // CW-EDIT-1: the Edit affordance is surfaced inside the RecordHeader action zone (not buried
  // elsewhere), but its visibility remains record-scoped — Edit only appears on Draft/Rejected
  // procurements and only to an authorized requester or an Admin. No archive/delete — Cancel is a lifecycle
  // transition in the action zone. RLS remains the enforcement authority.
  const canEditHeader =
    !readOnlyDecision && ((isDraft || isRejected) && (isRequester || realRole === 'Admin') && may('edit', 'procurement'));
  // #2698: the payment channel (shown only where the org switched it on). Requester or Admin while Draft/Rejected (the header
  // rule), or Finance/Admin until Paid or Cancelled. UX only: set_procurement_payment_channel (1356) is the authority.
  const canSetPaymentChannel = !readOnlyDecision && (may('setPaymentChannel', 'procurement', {
    record: { status: p.status, requested_by_id: p.requested_by_id, viewOnly: realRole !== effectiveRole },
    currentUserId: currentUser?.id,
  }));
  // Line items: requester OR PM/Finance/Admin while Draft (matches the 0015 RLS).
  const ownershipReady = ownership.mode === 'pmo' || ownership.mode === 'external';
  const canEditLineAttribution = !readOnlyDecision && (isRequester || may('edit', 'procItem'));
  const canEditItems = !readOnlyDecision && (ownershipReady && isDraft && (isRequester || may('edit', 'procItem')));
  const casePushInFlight = ownership.mode === 'external' && (
    mutations.pendingPush?.status === 'pushing' || recordMutations.pendingPush?.status === 'pushing'
    || mutations.createQuotation.isPending || mutations.createReceipt.isPending || mutations.createInvoice.isPending
    || recordMutations.createPurchaseRequest.isPending || recordMutations.createRfq.isPending
    || recordMutations.createPurchaseOrder.isPending || recordMutations.createPayment.isPending
  );
  const canEditItemValues = ownership.mode === 'pmo' || (ownership.mode === 'external' && !casePushInFlight && itemEligibility.data === true && !itemEligibility.isError && !itemEligibility.isFetching);
  // Quotations: sourcing roles add; select offered only while Vendor Quoted.
  // A person who orders purchases (roles-that-decide) also adds and selects quotes (create_procurement_quotation / select_procurement_quote).
  const canAddQuote = !readOnlyDecision && (may('create', 'quotation') || mayOrderByRole);
  const canSelectQuote = canAddQuote && p.status === 'Vendor Quoted';
  // Phase-file attachments (ADR-0023): same writer set as procDoc; RLS is the authority.
  const canManageFiles = !readOnlyDecision && (may('create', 'procFile'));
  // DD-EFK-1: separate Admin/Finance UX gate; the PMO setter RPC is the enforcement authority.
  const canRecordEfaktur = !readOnlyDecision && (may('record_efaktur', 'procurementInvoice'));
  // #1671: voiding a mistyped subcontract bill is offered only while PMO owns procurement (no ERP); the
  // void_subcontract_bill RPC is the authority for role, author separation and the ERP boundary.
  // Hidden while the organisation has an active external binding (or that is not yet known): the server always refuses there.
  const canVoidBill = !readOnlyDecision && (ownership.mode === 'pmo' && ownership.orgBound === false && may('void', 'procurementInvoice'));
  const canWriteWithholdingSlip = !readOnlyDecision && (may('create', 'vendorWithholdingSlip', { record: { viewOnly: effectiveRole !== realRole } }));
  // 0002_rls.sql defines procurements_update for Admin, Executive, Project Manager, and Finance;
  // 0010_procurement_rls_hardening.sql preserves that row policy while narrowing writable columns.
  const canSetVendorAsManager = !readOnlyDecision && (!p.vendor_id
    && effectiveRole === realRole
    && realRole != null
    && ['Admin', 'Executive', 'Project Manager', 'Finance'].includes(realRole)
    && may('edit', 'procurement'));
  // A person who orders purchases names the supplier of an approved purchase (set_procurement_supplier); amounts stay closed.
  const canSetVendorAsBuyer = !canSetVendorAsManager && !p.vendor_id && mayOrderByRole && p.status === 'Approved';
  const canSetVendor = canSetVendorAsManager || canSetVendorAsBuyer;
  const canLinkAccounting = !readOnlyDecision && (role === 'Admin' || role === 'Finance');
  const currentUserId = currentUser?.id ?? null;


  // Shared classified-toast helper for the CRUD section mutations.
  const onMutationError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };
  const saveVendor = async () => {
    if (!selectedVendorId || !vendorReferencesReady || savingVendor.current) return;
    savingVendor.current = true;
    try {
      await crud.updateVendor.mutateAsync(canSetVendorAsBuyer ? { vendorId: selectedVendorId, byBuyer: true } : selectedVendorId);
      setVendorPickerOpen(false);
      toast(t('bupot.vendorSet', 'Supplier set'), undefined, 'success');
    } catch (err) {
      if ((err as { code?: string })?.code === 'VENDOR_ALREADY_SET') {
        setVendorPickerOpen(false);
        toast(
          t('bupot.vendorAlreadySet', 'A supplier was already set. Refresh to see it.'),
          undefined,
          'warning',
        );
        await detailQuery.refetch();
        return;
      }
      onMutationError(err);
    } finally {
      savingVendor.current = false;
    }
  };
  // 0349: where payment is blocked because the billed amount exceeds the approved amount, an eligible
  // approver (the Approve role set, never the requester) may approve the higher amount. UX only — the
  // server decides eligibility from the approval route and refuses the quote selector / bill recorder.
  const canApproveAmount = !readOnlyDecision && canApproveReject(role) && may('approve', 'procurement') && !isRequester && !p.planPurchaseContext?.isSubmitter;
  const currentAmountApproval = canApproveAmount && !detailQuery.isPending && !detailQuery.isFetching && !detailQuery.isError && p.paymentEligibility === 'allowed';
  const approveHigherAmount = async (amount: number) => {
    if (!currentAmountApproval) return;
    try {
      await mutations.approveAmount.mutateAsync(amount);
      toast(t('procurement:ceiling.approved', 'Higher amount approved'), undefined, 'success');
    } catch (err) {
      onMutationError(err);
    }
  };
  const ceilingNotice = p.status === 'Vendor Invoiced' ? (
    <PaymentCeilingNotice
      ceiling={p.paymentCeiling}
      currency={p.currency}
      canApprove={currentAmountApproval}
      eligibilityReason={detailQuery.isPending || detailQuery.isFetching ? 'checking' : detailQuery.isError ? 'unavailable' : p.paymentEligibility}
      busy={mutations.approveAmount?.isPending ?? false}
      onApprove={approveHigherAmount}
    />
  ) : null;
  // C3: the one line saying why "Mark as Paid" is absent — only to someone who would otherwise be offered it.
  const paidNeedsValue = !hasValue && invoicePays && !isApprover
    && (p.status === 'Draft' || canRecordBillAtStatus(p.status))
    && ((p.payments?.length ?? 0) > 0 || p.status === 'Vendor Invoiced');
  const gateMsg = sodGateMessage(p, role, isRequester, t, recordsSteps)
    ?? (paidNeedsValue ? t('procurement:detail.paidNeedsValue', 'Add a line item or a document with an amount before marking this paid.') : null);
  // SoD-b teaching at Vendor Invoiced: the viewer who may release payment learns why the approver cannot, and the
  // approver who cannot pay learns who can. Display-only; the transition RPC enforces it.
  const payerSodNote = p.status === 'Vendor Invoiced' && invoicePays
    ? isApprover
      ? t('procurementRecord:sod.approverCannotPay', "Payment must be released by a different finance user. The approver can't also pay this procurement.")
      : actionFor('Paid')
        ? t('procurementRecord:sod.payerHint', "Releasing payment: the approver can't also pay (separation of duties).")
        : null
    : null;
  const decisionContextNote = p.status === 'Requested' && isRequester ? null : gateMsg ?? (p.status === 'Requested' && !isRequester && actionFor('Approved')
    ? t('procurementRecord:sod.approverHint', 'You may approve or return this procurement. The requester cannot approve their own.')
    : payerSodNote);
  // AC-IXD-PROC-005: a create affordance disappears once its stage has passed.
  // The GR form is offered only while goods are being received (Ordered |
  // Received); the VI form only while the request is at Vendor Invoiced. Neither
  // persists into the terminal Paid state under "No further actions". An already-
  // created GR/VI stays legible (read-only) via the document trail + stat tiles.
  // AC-AUTHZ: mirror the Ordered→Received transition authority from the RPC — requester OR PM,
  // plus Admin break-glass. Finance and Executive are NOT in the GR-creation role set (0018).
  const canShowGRForm =
    !readOnlyDecision && ((p.status === 'Ordered' || p.status === 'Received') &&
    (receives));
  // O3 (review): the after-form is now the RECOVERY surface — it shows only when the PR is at
  // Vendor Invoiced but NO invoice record exists yet (e.g. the inline capture's transition
  // succeeded but the invoice-create failed). On the happy path the inline capture already created
  // the VI, so `p.invoices.length > 0` hides this form — no redundant second-create.
  const canShowVIForm =
    !readOnlyDecision && (p.status === 'Vendor Invoiced' && (p.invoices?.length ?? 0) === 0 && invoicePays);

  // Rule 13 (one-type): the record title is the only heavy text in the header — the sub-line's
  // project and supplier links render regular weight (the meta wrapper forces `[&_a]:font-normal`
  // over the shared name links' own font-medium). From sm up each item is whole and carries its own
  // aria-hidden '·' BEFORE it (never after), so a wrapped line can't end on a dot; below sm items stack.
  const meta = [
    p.requested_by?.full_name ? <span key="req" className="inline-flex items-center gap-1.5"><Avatar name={p.requested_by.full_name} decorative /><span>{t('procurementRecord:meta.raisedBy', 'Raised by')} {p.requested_by.full_name}</span></span> : null,
  ].filter((part): part is React.ReactElement => part !== null);

  // The key facts of the header: the project, the supplier and the total. A figure the viewer's role cannot see is not drawn
  // and is named once in the hidden-figure line.
  const keyFacts: PageStat[] = [
    ...(p.project?.name ? [{ label: t('procurementRecord:facts.project', 'Project'), value: <ProjectNameLink projectId={p.project_id} name={projectDisplayName(p.project)} legalName={p.project.name} className="text-primary-text underline underline-offset-4" /> }] : []),
    !maySeePrices
      ? { label: t('procurementRecord:facts.supplier', 'Supplier'), value: null, state: 'hidden' as const }
      : { label: t('procurementRecord:facts.supplier', 'Supplier'), value: p.vendor?.name ? <CompanyNameLink companyId={p.vendor_id} name={p.vendor.name} /> : <span className="inline-flex flex-wrap items-center gap-1.5">{t('procurementRecord:status.supplierNotChosen', 'Supplier not chosen yet')}
        {canSetVendorAsBuyer && <Button variant="outline" size="sm" data-testid="buyer-set-supplier" onClick={() => { setTab('files'); setSelectedVendorId(null); setVendorPickerOpen(true); }}>{t('bupot.setVendor', 'Set supplier')}</Button>}</span> },
    !maySeePrices
      ? { label: t('procurementRecord:facts.total', 'Total value'), value: null, state: 'hidden' as const }
      : p.total_value == null
        ? { label: t('procurementRecord:facts.total', 'Total value'), value: null, state: 'unknown' as const }
        : { label: t('procurementRecord:facts.total', 'Total value'), figure: true, value: <span data-testid="procurement-total-fact">{formatCurrency(Number(p.total_value), p.currency)}</span> },
  ];

  const detailRows = procurementDetailRows(p, t, linkedDocs.length);

  // Counts are derived from the loaded records; SharePoint references stay out.
  const ledgerRows = buildLedgerRows(p);
  const visibleLinkedDocsCount = isEngineer
    ? linkedDocs.filter((doc) => doc.doctype !== 'Purchase Invoice' && doc.doctype !== 'Payment Entry').length
    : linkedDocs.length;
  const documentsCount = 1 + ledgerRows.length + visibleLinkedDocsCount + p.statusEvents.length;
  const attachTargets = procurementAttachTargets(ledgerRows, linkedDocs, t);
  const procTabs = procurementTabs(p, t, documentsCount, ledgerRows);
  // AC-IXD-PROC-005: a closed procurement (Paid, Cancelled, Rejected) takes no new documents — same rule as the Files-tab capture row.
  const isClosed = p.status === 'Paid' || p.status === 'Cancelled' || p.status === 'Rejected';
  const canRecordVendorBill = recordsSteps || (may('create', 'procurementInvoice', { record: { viewOnly: effectiveRole !== realRole } })
    && (role !== 'Engineer' || (currentUser?.built_in_role === 'equipment_officer' && (p.rental_from != null || !raisedByMe))));
  const recordKinds = isClosed || readOnlyDecision ? [] : recordableFirstKinds({
    canSource: canSource(role),
    canReceive: receives,
    canInvoicePay: invoicePays,
    canInvoice: canRecordVendorBill,
                canRequest: !billJobRole,
  });
  const recordKindLabels: Record<RecordKind, string> = {
    purchase_request: t('procurementRecord:record.purchaseRequest', 'Purchase request'),
    rfq: t('procurementRecord:record.quoteRequest', 'Quote request'),
    purchase_order: t('procurementRecord:record.purchaseOrder', 'Purchase order'),
    goods_receipt: t('procurementRecord:record.receipt', 'Receipt'),
    vendor_invoice: t('procurementRecord:record.supplierInvoice', 'Supplier invoice'),
    payment: t('procurementRecord:record.payment', 'Payment'),
  };
  const beginCapture = (kind: RecordKind) => {
    setCaptureKind(kind);
  };
  const createCapturedRecord = (input: CreateRecordInput) => {
    if (captureKind === 'purchase_request') return recordMutations.createPurchaseRequest.mutateAsync(input as Parameters<typeof recordMutations.createPurchaseRequest.mutateAsync>[0]);
    if (captureKind === 'rfq') return recordMutations.createRfq.mutateAsync(input as Parameters<typeof recordMutations.createRfq.mutateAsync>[0]);
    if (captureKind === 'purchase_order') return recordMutations.createPurchaseOrder.mutateAsync(input as Parameters<typeof recordMutations.createPurchaseOrder.mutateAsync>[0]);
    if (captureKind === 'payment') return recordMutations.createPayment.mutateAsync(input as Parameters<typeof recordMutations.createPayment.mutateAsync>[0]).then((result) => { paymentCaptureSaved.current = true; return result; });
    return Promise.resolve(undefined);
  };
  const busyCapturing = captureKind === 'purchase_request' ? recordMutations.createPurchaseRequest.isPending
    : captureKind === 'rfq' ? recordMutations.createRfq.isPending
      : captureKind === 'purchase_order' ? recordMutations.createPurchaseOrder.isPending
        : captureKind === 'payment' ? recordMutations.createPayment.isPending
          : captureKind === 'goods_receipt' ? mutations.createReceipt.isPending
            : captureKind === 'vendor_invoice'
              ? (p.is_subcontract && p.purchase_orders[0]?.id
                ? mutations.captureSubcontractVendorInvoice.isPending
                : mutations.createInvoice.isPending)
              : false;
  const clickMainAction = () => {
    if (!mainAction) return;
    if (mainAction.to === 'Paid' && payGate.block) return; // #3864: the same stop as the off button, for the list hand-off
    if (mainAction.to === 'Received') {
      setShowCreateGR(true);
      return;
    }
    if (mainAction.to === 'Vendor Invoiced') {
      setShowVICapture(true);
      return;
    }
    // #1607: an ERP-owned purchase places its order through the Purchase Order capture (which dispatches to the ERP), never the PMO-only transition.
    if (mainAction.to === 'Ordered' && ownership.mode === 'external' && !p.pre_cutover) {
      setCaptureKind('purchase_order');
      return;
    }
    onActionClick(transitionMainAction ?? mainAction);
  };
  // B4: the list drawer's main action hands off here (router state, never the URL, so a shared link can't start a
  // step). It runs only when this page still offers that same step, then the hand-off is cleared.
  const handoffTarget = (location.state as { runMainAction?: ProcurementStatus } | null)?.runMainAction;
  const runHandoff = () => {
    const { runMainAction: _consumed, ...rest } = (location.state ?? {}) as Record<string, unknown>;
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: Object.keys(rest).length ? rest : null });
    if (mainAction && mainAction.to === handoffTarget) clickMainAction();
  };
  const openQuotationCapture = () => {
    if (tabParam === 'quotes') {
      document.querySelector<HTMLButtonElement>('[data-testid="add-quotation"]')?.click();
      return;
    }
    quoteAutoOpen.current = true;
    setTab('quotes');
  };
  const exportCurrentProcurement = () => {
    const csv = [maySeePrices ? 'number,title,status,project,supplier' : 'number,title,status,project', [p.code ?? '', p.title, p.status, p.project?.name ?? '', ...(maySeePrices ? [p.vendor?.name ?? ''] : [])].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `${p.code ?? 'procurement'}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const poPrintEnabled = poSettingsQuery.data?.enabled ?? false;
  const primaryPo = p.purchase_orders?.[0];

  // Menu data for the record header and the phone action bar. `narrowOnly` rows repeat verbs the
  // desktop header already shows elsewhere (the Record another document menu).
  const recordMenuItems: RecordMenuItem[] = [
    ...recordKinds.map((kind) => ({ key: `record-${kind}`, label: recordKindLabels[kind], onSelect: () => beginCapture(kind) })),
    ...(canAddQuote && p.status === 'Vendor Quoted' ? [{ key: 'add-quote', label: t('procurementRecord:action.addQuote', 'Add quotation'), onSelect: openQuotationCapture }] : []),
    ...(canLinkAccounting ? [{ key: 'link-accounting', label: t('procurementRecord:linkAccounting', 'Link from accounting system'), onSelect: () => setLinkDialogOpen(true) }] : []),
  ];
  const cancelAction = actionFor('Cancelled');
  const menuLabel = t('procurementRecord:moreActions', 'More procurement actions');
  // "Request payment" and the direct supplier invoice: one is filled, the other leads the menu (`purchaseActions`).
  // Finance and the Admin are the two that work on a recorded invoice of a purchase, so for them the direct invoice stays the filled action.
  const actionPlan = purchaseActions({ mayAsk: paymentRequest.allowed, recordsInvoice: may('record_efaktur', 'procurementInvoice'), main: mainAction?.to });
  const moreMenuItems: RecordMenuItem[] = [
    ...(actionPlan.first === 'request' ? [{ key: 'request-payment', testId: 'request-payment', label: t('paymentRequests:form.title', 'Request payment'), onSelect: () => navigate(`/payment-requests/new?purchase=${p.id}`), dividerAfter: true }] : []),
    ...(actionPlan.first === 'step' && mainAction ? [{ key: 'record-invoice', label: mainAction.label, onSelect: clickMainAction, dividerAfter: true }] : []),
    ...recordMenuItems.filter((item) => !(actionPlan.first === 'step' && item.key === 'record-vendor_invoice')),
    ...((mainAction || actionPlan.filled === 'request') && poPrintEnabled && primaryPo ? [{ key: 'print-po', label: t('procurement:purchaseOrderPrint.printAction', 'Print purchase order'), onSelect: () => navigate(`/procurement/${p.id}/purchase-orders/${primaryPo.id}/print`), testId: 'print-purchase-order' }] : []),
    ...(canEditHeader ? [{ key: 'edit-header', testId: 'edit-header', label: t('procurementRecord:editDetails', 'Edit details'), onSelect: () => setHeaderEditOpen(true) }] : []),
    { key: 'history', label: t('procurementRecord:timeline.fullHistory', 'Full history'), onSelect: () => { setHistoryOpen(true); setTab('overview'); } },
    ...secondaryTransitionActions.map((action) => ({ key: `to-${action.to}`, label: action.label, onSelect: () => onActionClick(action) })),
    { key: 'export', label: t('procurementRecord:export', 'Export'), onSelect: exportCurrentProcurement },
    ...(returnAction ? [{ key: 'reject', label: t('procurementRecord:action.return', 'Return'), onSelect: () => { setDecisionAnchor(recordMenuOpener(menuLabel)); onActionClick(returnAction); }, danger: true }] : []),
    ...(cancelAction ? [{ key: 'cancel', label: t('procurementRecord:cancelProcurement', 'Cancel procurement'), onSelect: () => onActionClick(cancelAction), danger: true }] : []),
  ];

  // Header notes: each speaks about an action in the header (the error of the last step, who it waits on, the approver's
  // limit, separation of duties, what gates Submit, the payment ceiling, the optional approval note). One line each.
  // The approver's decision: the limit and separation-of-duties facts read as one line, then the optional note.
  const decidesHere = mainAction?.to === 'Approved';
  const decisionLine = [approverLimitLine, budgetUsedLine, decisionContextNote].filter(Boolean);
  const approvalNote = mainAction?.to === 'Approved' && <TextArea key="approval-note" label={t('procurementRecord:approval.note', 'Approval note (optional)')} data-testid="procurement-notes-input" value={notesInput} onChange={setNotesInput} rows={2} wrapperClassName="max-w-xl" />;
  const payBillLabel = (id: string | undefined) => {
    const bill = p.invoices?.find((invoice) => invoice.id === id);
    return bill?.vi_number ?? bill?.reference_number ?? t('procurement:threeWayMatch.menu', 'Three-way match');
  };
  const payNote = (payGate.block || payGate.readFailed) ? (
    <PayBlockNote
      block={payGate.block}
      readFailed={payGate.readFailed}
      billLabel={payBillLabel(payGate.block?.billId)}
      canFill={may('edit', 'billMatch')}
      onFill={() => payGate.block && setPayDialog({ kind: 'lines', billId: payGate.block.billId, label: payBillLabel(payGate.block.billId) })}
      onView={() => payGate.block && setPayDialog({ kind: 'match', billId: payGate.block.billId, label: payBillLabel(payGate.block.billId) })}
      onRetry={payGate.retry}
    />
  ) : null;
  const headerNotes = [
    mutationError && <StatusNotice tone="error" subtle role="alert" key="error" data-testid="procurement-mutation-error">{mutationError}</StatusNotice>,
    !decidesHere && approverLimitLine && <p key="limit" className="font-medium">{approverLimitLine}</p>,
    !decidesHere && decisionContextNote && <p key="sod" data-testid="sod-ready-hint">{decisionContextNote}</p>,
    isDraft && p.items.length === 0 && mainAction?.to === 'Requested' && <p key="gate" data-testid="line-items-gate">{t('procurementRecord:gate.addLineItem', 'Add at least one line item before submitting.')}</p>,
    isDraft && isRequester && <p key="pre-announce" data-testid="sod-pre-announce">{t('procurementRecord:sod.preAnnounce', "Submitting hands this to another approver. You can't approve your own procurement case.")}</p>,
    payNote && <div key="pay-block">{payNote}</div>,
    routeNote && !(showVICapture || showCreateGR || showCreateVI) && <p key="route" data-testid="approval-route-note">{routeNote}</p>,
    ceilingNotice && <div key="ceiling">{ceilingNotice}</div>,
  ].filter(Boolean);
  // Request stage: the budget evidence for the approval. For the person who decides it is the block that waits on
  // them (tinted, first in the band, with the decision facts and note); for anyone else it follows the stage strip.
  const requestStage = stageForStatus(p.status) === 'Request';
  // The same visibility the panel applies to itself, so the money block leaves the total out only where the panel shows it.
  const showsBudgetImpact = maySeePrices && p.total_value != null && Boolean(p.project_id) && PANEL_VISIBLE_STATUSES.includes(p.status) && may('view', 'procurement');
  const decisionAside = decidesHere ? (
    <div className="flex flex-col gap-4">
      {decisionLine.length > 0 && <p data-testid="sod-ready-hint" className="flex items-start gap-2 text-control text-foreground">
        <Icon name={p.approvalRoute?.reason === 'within_budget' ? 'check' : 'info'} className={`mt-0.5 size-4 shrink-0 ${p.approvalRoute?.reason === 'within_budget' ? 'text-success-text' : 'text-muted-foreground'}`} aria-hidden="true" />
        <span>{decisionLine.map((part, i) => <React.Fragment key={i}>{i > 0 && ' · '}<span>{part}</span></React.Fragment>)}</span>
      </p>}
      {approvalNote}
    </div>
  ) : null;
  const budgetImpact = maySeePrices && p.total_value != null && requestStage && p.project_id ? <DecisionSupportPanel
    bare
    projectId={p.project_id}
    totalValue={Number(p.total_value)}
    projectName={p.project ? projectDisplayName(p.project) : null}
    projectLegalName={p.project?.name}
    projectStatus={p.project?.status}
    status={p.status}
    currency={p.currency}
  /> : null;

  if (linkedErpQuery.isError || linkedErpQuery.isPending) return (
    <div data-first-content="ready">
      <RecordHeader name={p.title} status={<ProcurementStatusPill status={p.status} />} />
      {linkedErpQuery.isError
        ? <ListState variant="error" title={t('procurement:linkedDocuments.error', 'Linked accounting documents could not be loaded.')} onRetry={() => void linkedErpQuery.refetch()} />
        : <ListState variant="loading" rows={4} />}
    </div>
  );

  const trail = p.project && p.project_id
    ? [
        { label: t('common:shell.nav.projects', 'Projects'), href: '/projects' },
        { label: projectDisplayName(p.project), href: `/projects/${encodeURIComponent(p.project_id)}` },
        { label: p.title },
      ]
    : [
        { label: t('procurementDetail.backToProcurement', 'Procurement'), href: '/procurement' },
        { label: p.title },
      ];

  // Inspection reads the record through the shared shell's Overview · Files strip: the case timeline
  // and the read-only ledger (ProcurementLedger gates every capture/record affordance behind canWrite),
  // never the record's write chrome. Other tab params land on Overview.
  const inspectionTab: ProcTab = tab === 'files' ? 'files' : 'overview';
  if (inspectionOnly) return <FigureScope>
    <RecordShell
      headerCard
      parentInBreadcrumb
      trail={trail}
      header={<RecordHeader panelInset name={p.title} status={<ProcurementStatusPill status={p.status} />} meta={<>{p.code && <span className="record-id">{p.code} </span>}{maySeePrices ? p.vendor?.name : null}{' '}<time dateTime={p.updated_at}>{t('ui:recordShell.updated', 'Updated {{when}}', { when: formatRelativeTime(p.updated_at) })}</time></>}>
        {p.vendor_id && <SupplierRiskNote supplierId={p.vendor_id} supplier={p.vendor} hideSupplierName={!maySeePrices} />}
      </RecordHeader>}
      items={procTabs.filter((item) => item.value === 'overview' || item.value === 'files')}
      value={inspectionTab}
      onChange={setTab}
      ariaLabel={t('procurementDetail.tabsLabel', 'Procurement sections')}
      idBase="procurement-detail"
      back={{ label: t('procurementDetail.backToProcurement', 'Procurement'), onBack: goBack, phoneOnly: false }}
    >
      <div
        role="tabpanel"
        id={tabPanelId('procurement-detail', inspectionTab)}
        aria-labelledby={tabId('procurement-detail', inspectionTab)}
        data-testid={`procurement-tabpanel-${inspectionTab}`}
        className="pt-4 md:pt-6"
      >
        {inspectionTab === 'files' ? (
          <RecordStack>
            <ProcurementLedger
              mayOrderPurchases={mayOrderByRole}
              detail={p}
              rows={ledgerRows}
              procurementId={p.id}
              uploadedById={currentUserId}
              canWrite={false}
              vendorMissing={!p.vendor_id}
              isApprover={isApprover}
              firstDocumentKinds={[]}
            />
          </RecordStack>
        ) : (
          <RecordStack>
            <TimelineWithOrders procurement={p} ledgerRows={ledgerRows} linkedDocuments={linkedDocs} isEngineer={isEngineer} canWriteFiles={false} uploadedById={currentUserId} onFullHistory={() => setHistoryOpen((open) => !open)} />
            {historyOpen && <RecordSection title={t('procurementRecord:timeline.fullHistory', 'Full history')}><RecordHistory entityType="procurement" entityId={p.id} includeChildren hideAmounts={!maySeePrices} /></RecordSection>}
          </RecordStack>
        )}
      </div>
    </RecordShell>
  </FigureScope>;

  // The header is compact, as its models are: name, status, one meta line and the actions. Everything else that used to
  // sit inside it now sits under it (the stage row, the notes that gate its actions, the decision) or in the side column.
  const procurementHeader = (
    <FollowUpTaskButton type="procurement" recordId={p.id} projectId={p.project_id} defaultName={p.po_number ?? p.pr_number ?? p.title} finished={p.status === 'Paid' || p.status === 'Cancelled'}
      renderAction={(followUp) => <RecordHeader
        panelInset showAllStats dockPrimaryOnMobile
        icon={null}
        holder={holderProps ? <RecordHolderLine testId="procurement-holder" {...holderProps} /> : undefined}
        holderEnd={<RecordHistoryLink entityType="procurement" entityId={p.id} includeChildren hideAmounts={!maySeePrices} />}
        stats={keyFacts}
        hiddenFix={t('procurementRecord:facts.hiddenFix', 'Ask an administrator for access')}
        name={p.title}
        status={<span data-testid="procurement-status-badge" data-status={p.status}><ProcurementStatusPill status={p.status} /></span>}
        meta={metaLine([p.code && <span className="record-id">{p.code}</span>, ...meta], 'record-meta')}
        primaryAction={actionPlan.filled === 'request' ? <RequestPaymentAction procurementId={p.id} projectId={p.project_id} status={p.status} placement="record" />
          : mainAction ? <Button variant="primary" size="sm" disabled={(mainAction.to === 'Requested' && p.items.length === 0) || (mainAction.to === 'Paid' && payGate.block !== null)} onClick={(event) => { setDecisionAnchor(event.currentTarget); clickMainAction(); }}><Icon name={mainActionIcon(mainAction.to)} />{mainAction.label}</Button>
          : poPrintEnabled && primaryPo ? <Button variant="primary" size="sm" data-testid="print-purchase-order-inline" onClick={() => navigate(`/procurement/${p.id}/purchase-orders/${primaryPo.id}/print`)}>{t('procurement:purchaseOrderPrint.printAction', 'Print purchase order')}</Button> : undefined}
        menuItems={[...moreMenuItems.filter((item) => !item.danger), ...(followUp ? [{ key: 'follow-up', ...followUp }] : []), ...moreMenuItems.filter((item) => item.danger)]}
        menuLabel={menuLabel}
      >
        {primaryPo && !poPrintEnabled && <p data-testid="procurement-po-print"><span data-testid="po-print-off">{t('procurement:purchaseOrderPrint.off', 'Printing the purchase order is off. An Admin turns it on in Administration, Purchasing rules, Purchase order printing.')}</span></p>}
      </RecordHeader>}
    />
  );

  // Under the header: the stage row, then the decision waiting on this viewer, the notes that speak about the header's
  // actions, the supplier risk note, the follow-up task action, and what the accounting system has not settled.
  // A flat band between the facts and the tabs, with no border or corners of its own (the record header picture).
  const stageRow = <div data-testid="procurement-stage-row" className="px-4 pb-3"><StageTrackerWithReceived procurement={p} linkedDocuments={linkedDocs} isEngineer={isEngineer} mayReadQuantities={!isEngineer || mayOrderByRole} /></div>;
  const confirmsPaid = pendingConfirm?.kind === 'transition' && pendingConfirm.to === 'Paid';
  const onlyBillId = p.invoices?.length === 1 ? p.invoices[0].id : null;
  const procurementBand = (
    <div data-testid="procurement-band" className="mb-4 flex flex-col gap-4 empty:hidden">
      {decidesHere && decisionAside && (
        <DecisionSurface tone="waiting" roomy data-testid="procurement-decision">
          {decisionAside}
        </DecisionSurface>
      )}
      {(headerNotes.length > 0 || p.vendor_id) && (
        <div data-testid="procurement-notes" className="flex flex-col gap-1 text-xs text-muted-foreground empty:hidden">
          {headerNotes}
          {p.vendor_id && <SupplierRiskNote supplierId={p.vendor_id} supplier={p.vendor} hideSupplierName={!maySeePrices} />}
        </div>
      )}
      <OdooCaseStatus procurementId={p.id} />
    </div>
  );

  // The side column: the budget impact and the money figures stacked, then the timeline. On a phone it falls under the body.
  const moneySummary = <ProcurementMoneySummary procurement={p} linkedDocuments={linkedDocs} isEngineer={isEngineer} omitRequestedEqualTo={showsBudgetImpact ? Number(p.total_value) : undefined} budgetSignal={isEngineer || (requestStage && p.project_id) ? undefined : afterFirstData ? <ProcurementBudgetSignal
    projectId={p.project_id}
    totalValue={Number(p.total_value)}
    status={p.status}
    currency={p.currency}
  /> : <span className="text-sm font-normal text-muted-foreground">{t('procurementRecord:money.budgetLoading', 'Budget signal loading')}</span>} />;
  const evidenceColumn = budgetImpact || moneySummary ? (
    <div className="flex flex-col gap-4">
      {budgetImpact && <PanelCard data-testid="procurement-budget-impact">{budgetImpact}</PanelCard>}
      <PanelCard data-testid="procurement-money-card">{moneySummary}</PanelCard>
    </div>
  ) : null;
  const timelineColumn = <TimelineWithOrders variant="panel" focusedRecordId={location.hash.startsWith("#cost-") ? location.hash.slice(6) : undefined} procurement={p} ledgerRows={ledgerRows} linkedDocuments={linkedDocs} isEngineer={isEngineer} canWriteFiles={canManageFiles} canWriteRequestFiles={!readOnlyDecision && isRequester} uploadedById={currentUserId} onFullHistory={() => { if (tab === 'overview') setHistoryOpen((open) => !open); else { setHistoryOpen(true); setTab('overview'); } }} />;

  return (
    <FigureScope>
    {/* The record frame (as on the project record): one header panel holding identity, status, the stage band, money,
        actions and the notes that gate them; the tabs directly under it; every section a panel on the same inset. */}
    <RecordShell
      parentInBreadcrumb
      trail={trail}
      header={procurementHeader}
      headerCard
      back={{ label: t('procurementDetail.backToProcurement', 'Procurement'), onBack: goBack, testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      items={procTabs}
      value={tab}
      onChange={setTab}
      ariaLabel={t('procurementDetail.tabsLabel', 'Procurement sections')}
      idBase="procurement-detail"
      afterHeader={<>{stageRow}<div className="px-4 pb-4 empty:hidden"><PurchaseApprovalChain purchase={p} /></div></>}
      sideTop={evidenceColumn}
      sidePanel={timelineColumn}
      beforeTabs={(
        <>
          {procurementBand}
          {handoffTarget && <RunOnMount run={runHandoff} />}
          {isRequester && p.status !== 'Draft' && <RunOnMount key={p.id} run={trackRequestSeen} />}
      {/* The header edit form opens as a panel under the header, before the tabs. */}
      <div className="mb-3 flex flex-col gap-3 empty:hidden [&>*]:mb-0!">
      {/* Draft-header edit (requester while Draft/Rejected) — opened from the header Edit action */}
      {canEditHeader && headerEditOpen && (
        <ProcurementHeaderEdit
          title={p.title}
          projectId={p.project_id}
          projectName={p.project?.name ?? null}
          vendorId={p.vendor_id}
          vendorName={p.vendor?.name ?? null}
          budgetCategory={p.budget_category}
          busy={crud.updateHeader.isPending}
          onError={onMutationError}
          onClose={() => setHeaderEditOpen(false)}
          onDirtyChange={setHeaderDirty}
          onSave={async (patch) => {
            await crud.updateHeader.mutateAsync(patch);
            toast(
              t('procurementDetail.toast.requestUpdated', 'Procurement updated'),
              t('procurementDetail.toast.headerSaved', 'Header saved'),
              'success',
            );
          }}
        />
      )}
      </div>

      {/* A saved rental check is found through a supplier invoice of this purchase, so with none there is nothing to read. */}
      {may('transition', 'equipmentAvailability') && p.invoices.length > 0 && <RentalCheckHistory procurementId={p.id} />}
      {/* #2697: type, rental period, extension links and the guided extend step. Mounted only on a typed purchase, so an organisation
          without purchase types renders exactly what it did before. */}
      {p.purchase_type_id && (
        <div className="mb-3">
          <RentalPanel readOnly={readOnlyDecision} procurementId={p.id} title={p.title} status={p.status} purchaseTypeId={p.purchase_type_id}
            rentalFrom={p.rental_from} rentalTo={p.rental_to} extendsId={p.extends_procurement_id}
            lines={(p.items ?? []).map((i) => ({ id: i.id, name: i.name, description: i.description ?? null, quantity: Number(i.quantity), rate: i.rate === null ? null : Number(i.rate) }))} />
        </div>
      )}
        </>
      )}
    >
      <div
        role="tabpanel"
        id={tabPanelId('procurement-detail', tab)}
        aria-labelledby={tabId('procurement-detail', tab)}
        data-testid={`procurement-tabpanel-${tab}`}
      >
        {tab === 'overview' && paymentRequest.on && <div className="mb-[var(--space-panel-gap)]"><PurchaseRequests requests={p.payment_requests ?? []} opensLater={!paymentRequest.allowed && ['Requested', 'Approved', 'Vendor Quoted', 'Quote Selected', 'Ordered', 'Draft'].includes(p.status)} /></div>}
        {tab === 'overview' && <ProcurementOverview p={p} detailRows={detailRows} onAddLine={canEditItems ? () => setTab('items') : undefined}>
          {historyOpen && <RecordSection data-testid="procurement-full-history" title={t('procurementRecord:timeline.fullHistory', 'Full history')} actions={<Button variant="outline" size="sm" onClick={() => setHistoryOpen(false)}>{t('procurementRecord:close', 'Close')}</Button>}><RecordHistory entityType="procurement" entityId={p.id} includeChildren hideAmounts={!maySeePrices} /></RecordSection>}
        </ProcurementOverview>}

        {tab === 'items' && <RecordStack><ItemsTabWithStock readOnly={readOnlyDecision} p={p} ownership={ownership} ownershipReady={ownershipReady} casePushInFlight={casePushInFlight} canEditItems={canEditItems} canEditItemValues={canEditItemValues} itemEligibility={itemEligibility} erpItems={erpItems} crud={crud} onMutationError={onMutationError} currentUserId={currentUserId} managerId={managerId} /><OrderReceivingProgress orderId={primaryPo?.id} />
          {/* One table for when and for what each line is needed (category, needed-by, work order), under the money table. */}
          <LinePlanPanel procurementId={p.id} items={p.items} projectId={p.project_id} requestWorkOrderId={p.work_order_id}
            planningEditable={canEditItems && canEditItemValues}
            neededByEditable={canEditLineAttribution && ['Draft', 'Requested', 'Approved', 'Vendor Quoted', 'Quote Selected'].includes(p.status)}
            workOrdersEditable={canEditLineAttribution} /></RecordStack>}

        {/* ░░ Documents tab — Slice 2: ProcurementLedger (the single case ledger).
            All 7 record types, chronological, one row each. Filter chips: All /
            Financial / Has file. Capture affordance at bottom (LedgerCaptureRow).
            ProcurementRecordsSection / DocRow / ProcurementDocumentsSection removed. ░░ */}
        {tab === 'files' && (
          <RecordStack>
            {(!isEngineer || may('view', 'procurementInvoice', { mayOrderPurchases: mayOrderByRole })) ? <ProcurementLedger
              mayOrderPurchases={mayOrderByRole}
              detail={p}
              rows={ledgerRows}
              procurementId={p.id}
              uploadedById={currentUserId}
              canWrite={canManageFiles}
              canRecordEfaktur={canRecordEfaktur}
              efakturSaving={mutations.setEfaktur.isPending}
              onSetEfaktur={async (invoiceId, values) => {
                await mutations.setEfaktur.mutateAsync({ invoiceId, ...values });
                toast(
                  t('efaktur.saved', 'e-Faktur details saved'),
                  p.invoices?.find((inv) => inv.id === invoiceId)?.vi_number ?? undefined,
                  'success',
                );
              }}
              canVoidBill={canVoidBill}
              invoices={p.invoices}
              targetInvoiceId={targetInvoiceId ?? undefined}
              canWriteWithholdingSlip={canWriteWithholdingSlip}
              vendorMissing={!p.vendor_id}
              onSetVendor={canSetVendor ? () => { setSelectedVendorId(null); setVendorPickerOpen(true); } : undefined}
              onRecordWithholdingSlip={withholding.openRecord}
              onViewWithholdingSlip={(slipId) => setBupotSelection(slipId)}
              onWithholdingHistory={withholding.openHistory}
              isApprover={isApprover}
              firstDocumentKinds={readOnlyDecision ? [] : recordableFirstKinds({
                canSource: canSource(role),
                canReceive: receives,
                canInvoicePay: invoicePays,
                canInvoice: canRecordVendorBill,
                canRequest: !billJobRole,
              })}
              autoOpenFirstDocument={autoOpenFirstDocument}
              onAutoOpenFirstDocumentConsumed={() => setAutoOpenFirstDocument(null)}
              canApprove={canApproveAmount}
              onStageRecord={(staged) => { setMutationError(null); setPendingConfirm(staged); }}
              vendorId={p.vendor_id}
              itemsNet={itemsNetTotal(p.items)}
              gates={gates}
            /> : null}
            {/* Daily profit: the days that a rental or fuel bill covers. Read after the page has its content. */}
            {afterFirstData && <BillCoverSections purchase={p} canWrite={canRecordVendorBill && !readOnlyDecision} />}
            {/* The library dialog, drawn in its place in the tab: the record behind it stays readable, so it is not modal. */}
            <div ref={setVendorDialogHost} className="empty:hidden" />
            <Dialog open={vendorPickerOpen && canSetVendor} onOpenChange={setVendorPickerOpen} modal={false} disablePointerDismissal>
              <DialogPortal container={vendorDialogHost}>
              <DialogPopup aria-label={t('bupot.setVendor', 'Set supplier')}>
              <PanelCard><div className="flex flex-wrap items-end gap-3" data-line-row="supplier" onKeyDown={(event) => handleInlineRowKeys(event, {
                pickerSaves: Boolean(selectedVendorId),
                busy: () => crud.updateVendor.isPending || savingVendor.current,
                onSave: () => void saveVendor(),
                onCancel: () => setVendorPickerOpen(false),
              })}>
                <Combobox searchSurface="vendor-picker" module="procurement"
                  label={t('bupot.vendor', 'Supplier')}
                  noun={t('bupot.vendor', 'Supplier').toLowerCase()}
                  value={selectedVendorId}
                  onChange={(value) => setSelectedVendorId(value)}
                  loadOptions={async () => vendorOptions ?? []}
                  disabled={!vendorReferencesReady}
                  placeholder={t('bupot.selectVendor', 'Select a supplier…')}
                  compact
                />
                {!vendorReferencesReady && <div id="set-supplier-reason" role="status">{vendorQuery.isPending ? t('procurementCreate:references.loadingSuppliers', 'Loading suppliers…') : <>{t('procurementCreate:references.suppliersError', 'Suppliers could not be loaded.')} <Button type="button" variant="outline" onClick={() => void vendorQuery.refetch()}>{t('procurementCreate:references.retrySuppliers', 'Retry suppliers')}</Button></>}</div>}
                {vendorReferencesReady && !selectedVendorId && <span id="set-supplier-reason" className="self-center text-control text-muted-foreground">{t('procurement:vendorQuotes.supplierFirst', 'Choose a supplier first')}</span>}
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!vendorReferencesReady || !selectedVendorId || crud.updateVendor.isPending}
                  aria-describedby={!vendorReferencesReady || !selectedVendorId ? 'set-supplier-reason' : undefined}
                  onClick={() => void saveVendor()}
                >{t('bupot.saveVendor', 'Save supplier')}</Button>
                <Button variant="outline" size="sm" onClick={() => setVendorPickerOpen(false)}>{t('bupot.cancelSetVendor', 'Cancel')}</Button>
              </div></PanelCard>
              </DialogPopup>
              </DialogPortal>
            </Dialog>
            {(afterFirstData || Boolean(location.hash)) && <>
              {!isEngineer && <LinkedErpDocuments procurementId={p.id} />}
              {!isEngineer && <AttachedJournalLines procurementId={p.id} projectId={p.project_id} />}
              <ProcurementMicrosoftReferences procurementId={p.id} requestNumber={p.pr_number} createdAt={p.created_at} targets={attachTargets} />
            </>}
          </RecordStack>
        )}

        {/* ░░ Vendor quotes tab — Slice 3: VendorQuotesTab (bid comparison).
            Refactors QuotationsSection into a side-by-side comparison layout:
            Vendor / Amount / Valid until · selected row highlighted + won pill.
            Reuses the existing selectQuote RPC + SoD/role gating unchanged. ░░ */}
        {/* #878: PR/RFQ/PO/payment are filed under their PROCUREMENT (0277), so the document
            children roll up here — the project reaches them on read through this procurement. */}

        {tab === 'quotes' && p.status === 'Approved' && <div data-testid="quote-next-step" className="mb-3 space-y-3"><p>{t('walkMoney:quotes.next', 'Request quotations before adding and selecting supplier quotes.')}</p>{actionFor('Vendor Quoted') && <Button variant="outline" onClick={() => onActionClick(actionFor('Vendor Quoted')!)}>{actionFor('Vendor Quoted')!.label}</Button>}</div>}
        {tab === 'quotes' && <ProcurementQuotesTab p={p} selectedQuote={selectedQuote} vendorMap={vendorMap} mutations={mutations} crud={crud} canAddQuote={canAddQuote && p.status === 'Vendor Quoted'} canSelectQuote={canSelectQuote} canManageFiles={canManageFiles} currentUserId={currentUserId} onMutationError={onMutationError} />}
        {tab === 'details' && <ProcurementDetailsTab rows={detailRows} canEditHeader={canEditHeader} onEdit={() => setHeaderEditOpen(true)} extra={<PaymentChannelSection asDetailRow procurementId={p.id} canSet={canSetPaymentChannel} />} />}
      </div>

      {captureKind && <RecordSection className="mt-[var(--space-section)]" data-testid="procurement-record-capture" title={recordKindLabels[captureKind]} actions={<Button variant="outline" size="sm" onClick={() => guardCaptureLeave(closeCapture)}>{t('procurementRecord:close', 'Close')}</Button>}>
        {captureKind === 'payment' && <><TaxChooser procurementId={p.id} invoiceId={onlyBillId} /><PaidBillReference purchase={p} invoiceId={onlyBillId} /></>}
        <RecordCaptureForm
          kind={captureKind}
          onCreate={createCapturedRecord}
          busy={busyCapturing}
          invoices={p.invoices}
          payments={p.payments}
          vendorId={p.vendor_id}
          itemsNet={itemsNetTotal(p.items)}
          items={p.items}
          currency={p.currency}
          subcontractPoId={p.is_subcontract ? p.purchase_orders[0]?.id : undefined}
          onStage={(staged) => { setMutationError(null); setPendingConfirm(staged); }}
          onClose={closeCapture}
          onDirtyChange={setCaptureDirty}
        />
      </RecordSection>}

      {(showVICapture || showCreateGR || showCreateVI) && <ProcurementDecisionZone
        p={p}
        actions={[]}
        gateMsg={gateMsg}
        routeNote={routeNote}
        ceilingNotice={null}
        isDraft={isDraft}
        isRequester={isRequester}
        isApprover={isApprover}
        showNotes={false}
        notesInput={notesInput}
        setNotesInput={setNotesInput}
        showVICapture={showVICapture}
        setShowVICapture={setShowVICapture}
        submitVICapture={submitVICapture}
        canShowGRForm={canShowGRForm}
        canShowVIForm={canShowVIForm}
        showCreateGR={showCreateGR}
        setShowCreateGR={setShowCreateGR}
        showCreateVI={showCreateVI}
        setShowCreateVI={setShowCreateVI}
        setPendingConfirm={setPendingConfirm}
        setMutationError={setMutationError}
        mutationError={mutationError}
        onActionClick={onActionClick}
        mutations={mutations}
      />}

      {payDialog?.kind === 'match' && <BillMatchDrawer invoiceId={payDialog.billId} billLabel={payDialog.label} rental={p.rental_from != null} requestedById={p.requested_by_id} onClose={() => setPayDialog(null)} />}
      {payDialog?.kind === 'lines' && <MatchLinesEditor kind="bill" targetId={payDialog.billId} procurementId={p.id} label={payDialog.label} prefillFromOrder={payGate.noOtherBillHasLines(payDialog.billId)} onClose={() => setPayDialog(null)} />}

      {linkDialogOpen && <Suspense fallback={null}><LinkErpDocumentsDialog
        docs={(erpOrphanQuery.data ?? []) as ErpPurchaseRow[]}
        projectId={p.project_id ?? undefined}
        onClose={() => setLinkDialogOpen(false)}
        onLinked={() => { setLinkDialogOpen(false); void detailQuery.refetch(); toast(t('procurementRecord:erpLinked', 'Accounting-system document linked'), undefined, 'success'); }}
        onPartiallyLinked={(result) => { setLinkDialogOpen(false); void detailQuery.refetch(); toast(t('procurementRecord:erpLinked', 'Accounting-system document linked'), result.refused.join(' · '), 'warning'); }}
      /></Suspense>}

      {withholding.recordInvoice && p.vendor_id && <VendorWithholdingSlipRecordForm
        invoice={withholding.recordInvoice} vendorId={p.vendor_id} vendorName={vendorMap[p.vendor_id]} onClose={withholding.closeRecord}
      />}
      {withholding.historyInvoiceId && <VendorWithholdingSlipHistory invoiceId={withholding.historyInvoiceId} onClose={withholding.closeHistory} onView={(id) => { withholding.dismissHistory(); setBupotSelection(id); }} />}
      {bupotId && <VendorWithholdingSlipDetails
        slipId={bupotId}
        canWrite={!readOnlyDecision && may('edit', 'vendorWithholdingSlip', { record: { viewOnly: effectiveRole !== realRole } })}
        canVoid={!readOnlyDecision && may('archive', 'vendorWithholdingSlip', { record: { viewOnly: effectiveRole !== realRole } })}
        onClose={() => setBupotSelection(null)}
        suppressArrivalFocus={Boolean(targetInvoiceId)}
        onOpenProcurement={(id, slipId, invoiceId) => {
          const params = new URLSearchParams(location.search);
          params.set('bupot', slipId);
          params.set('bupotBill', invoiceId);
          navigate(`/procurement/${encodeURIComponent(id)}/files?${params.toString()}${location.hash}`);
        }}
      />}

      {pendingConfirm?.kind === 'transition' && (pendingConfirm.to === 'Approved' || pendingConfirm.to === 'Rejected') && <DecisionPopover
        key={pendingConfirm.to}
        open
        anchor={decisionAnchor}
        kind={pendingConfirm.to === 'Approved' ? 'approve' : 'return'}
        title={pendingConfirm.to === 'Approved'
          ? t('procurement:approvalRow.approveTitle', 'Approve {{title}}?', { title: p.title })
          : t('approvalInbox:reason.returnTitle', 'Return {{name}}', { name: p.title })}
        line={<><p>{[p.code, pendingConfirm.to === 'Approved'
          ? t('approvalInbox:popover.approveLine', '{{amount}} · moves the purchase to ordering', { amount: formatCurrency(Number(p.total_value), p.currency) })
          : t('approvalInbox:popover.returnLine', '{{amount}} · the person who gets it back sees the reason', { amount: formatCurrency(Number(p.total_value), p.currency) })].filter(Boolean).join(' · ')}</p>{pendingConfirm.to === 'Approved' && <p>{pendingConfirm.description}</p>}</>}
        noteReader={p.requested_by?.full_name}
        initialNote={pendingConfirm.to === 'Approved' ? notesInput : undefined}
        confirmLabel={pendingConfirm.confirmLabel}
        loading={confirmInFlight}
        error={mutationError}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={(text) => { void commitConfirm(text); }}
      />}

      {pendingConfirm?.kind === 'transition' && pendingConfirm.to === 'Ordered' && <RecordOrderDialog
        procurement={p}
        title={pendingConfirm.title}
        canChooseSupplier={canSetVendor}
        supplierSaved={supplierSaved}
        loading={confirmInFlight}
        error={mutationError}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={(vendorId) => void recordOrder(vendorId
          ? () => crud.updateVendor.mutateAsync(canSetVendorAsBuyer ? { vendorId, byBuyer: true } : vendorId)
          : undefined)}
      />}

      {/* P1-P4 — confirm-before-write. One dialog drives every staged mutation;
          forward steps + GR/VI are default-tone, Cancel is destructive. */}
      <ConfirmDialog
        open={pendingConfirm !== null && (pendingConfirm.kind !== 'transition' || !['Approved', 'Rejected', 'Ordered'].includes(pendingConfirm.to))}
        tone={pendingConfirm?.kind === 'transition' ? pendingConfirm.tone : 'default'}
        title={
          pendingConfirm?.kind === 'transition'
            ? pendingConfirm.title
            : pendingConfirm?.kind === 'createGR'
              ? t('procurementDetail.confirm.grTitle', 'Record this goods receipt?')
              : t('procurementDetail.confirm.viTitle', 'Record this supplier invoice?')
        }
        description={
          pendingConfirm?.kind === 'transition'
            ? pendingConfirm.to === 'Paid'
              ? <>{pendingConfirm.description}<div className="mt-4 empty:hidden"><TaxChooser procurementId={p.id} invoiceId={onlyBillId} paidStep /><PaidBillReference purchase={p} invoiceId={onlyBillId} /></div>{payTaxReason && <p className="text-muted-foreground">{payTaxReason}</p>}</>
              : pendingConfirm.description
            : pendingConfirm?.kind === 'createGR'
              ? t(
                  'procurementDetail.confirm.grBody',
                  'This records a {{status}} goods receipt against procurement case {{request}}.',
                  { status: pendingConfirm.status.toLowerCase(), request: p.title },
                )
              : t(
                  'procurementDetail.confirm.viBody',
                  'This records a supplier invoice against procurement case {{request}}.',
                  { request: p.title },
                )
        }
        confirmLabel={
          pendingConfirm?.kind === 'transition'
            ? pendingConfirm.confirmLabel
            : pendingConfirm?.kind === 'createGR'
              ? t('procurementDetail.confirm.saveGR', 'Save GR')
              : t('procurementDetail.confirm.saveVI', 'Save supplier invoice')
        }
        cancelLabel={
          pendingConfirm?.kind === 'transition' ? pendingConfirm.cancelLabel : undefined
        }
        loading={confirmInFlight}
        error={mutationError}
        onCancel={() => {
          if (pendingConfirm?.kind === 'transition' && pendingConfirm.to === 'Paid') safeTrack(() => cancelJobStarted('AP-2'));
          setPendingConfirm(null);
        }}
        confirmDisabled={confirmsPaid && payTaxReason !== null}
        onConfirm={() => void (confirmsPaid ? collectStepEntries(paidStepTaxKey(p.id)) : Promise.resolve()).then(() => commitConfirm(), onMutationError)}
      />

      <ConfirmDialog
        open={pendingCaptureLeave !== null}
        title={t('entityForm.discardTitle', 'Discard your changes?')}
        description={t('entityForm.discardBody', 'This form has unsaved changes. Discarding will lose them.')}
        confirmLabel={t('procurement:create.unsaved.leave', 'Leave')}
        cancelLabel={t('procurement:create.unsaved.stay', 'Stay')}
        onConfirm={() => {
          const leave = pendingCaptureLeave;
          setPendingCaptureLeave(null);
          setCaptureDirty(false);
          if (headerDirty) setHeaderEditOpen(false);
          leave?.();
        }}
        onCancel={() => setPendingCaptureLeave(null)}
      />

    </RecordShell>
    </FigureScope>
  );
};

export default function ProcurementDetailsPage() { return <StepEntryProvider><ProcurementDetails /></StepEntryProvider>; }
