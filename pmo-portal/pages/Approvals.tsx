import { QueueSummary } from '@/src/components/blocks/AttentionRow';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useTranslation } from 'react-i18next';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ListPage } from '@/src/components/templates/ListPage';
import { Card } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { KPITileError } from '@/src/components/blocks/figures/KPITile';
import { usePermission } from '@/src/auth/usePermission';
import { APPROVER_ROLES } from '@/src/auth/policy';
import { useProcurements } from '@/src/hooks/useProcurements';
import { useTimesheetsAwaitingApproval, useReopenableApprovedTimesheets } from '@/src/hooks/useTimesheetApproval';
import { useAuth } from '@/src/auth/useAuth';
import { scrollBehavior } from '@/src/lib/motion';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { allowExecutiveDecisionDestination, beginExecutiveDecision } from '@/src/lib/analytics/jobs/executiveDecision';
import { TimesheetApprovalPreview } from './timesheets/ApprovalsQueue';
import { TimesheetBulkConfirm, useTimesheetBulkApprove } from './timesheets/TimesheetBulkApprove';
import { ProcurementBulkConfirm } from './approvals/ProcurementBulkApprove';
import { useProcurementBulkApprove } from './approvals/useProcurementBulkApprove';
import { ExpenseQueuePreview } from './approvals/ExpenseQueuePreview';
import { LeaveApprovalSection } from './approvals/LeaveApprovalSection';
import { MedicalReleaseSection } from './approvals/MedicalReleaseSection';
import { ImprestApprovalSection } from './approvals/ImprestApprovalSection';
import { SalesInvoiceApprovalSection } from './approvals/SalesInvoiceApprovalSection';
import { PushAttentionSection } from './approvals/PushAttentionSection';
import { EmployeeLinkConfirmSection } from './approvals/EmployeeLinkConfirmSection';
import { ReopenableApprovedSection } from './approvals/ReopenableApprovedSection';
import { DecisionBarProvider } from '@/src/components/blocks/DecisionBar';
import { DecisionKindRule, DecisionQueueGroupLine, DecisionQueueRow, QueuePagination } from './approvals/ApprovalQueue';
import { useExternalDomainOwnership } from '@/src/hooks/useExternalDomainOwnership';
import { DecisionRecordBar } from './approvals/DecisionRecordBar';
import { isBulkKind } from './approvals/isBulkKind';
import { DecisionOutcomeBanner } from '@/src/components/blocks/DecisionOutcomeBanner';
import { DecisionOutcomeCtx, type DecisionOutcome } from '@/src/components/blocks/decisionOutcomeContext';
import { DecisionBulkBar, DecisionSelectionHeader } from './approvals/DecisionBulkBar';
import { DecisionQueueHeader } from './approvals/DecisionQueueHeader';
import { QueuedMaterialRequestChain } from './materialRequests/MaterialRequestChain';
import { urgencyOf, type Urgency } from '@/src/lib/selectors/approvalUrgency';
import { DecisionBarFrame, DecisionEvidenceHeader } from './approvals/DecisionEvidence';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { formatExactMoney, formatNumberMax2, formatNumberWhole } from '@/src/lib/format';
import { formatExactCents, parseExactCents } from '@/src/lib/exactDecimal';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { nextDecisionItem } from './approvals/decisionNext';
import { ApprovalKindChips, type KindChipOption } from './approvals/ApprovalKindChips';
import {
  DECISION_QUEUE_PAGE_SIZE,
  buildDecisionQueueItems,
  buildOwnClaimQueueItems,
  groupDecisionQueuePage,
  formatWeekLabel,
  isDecisionQueueKind,
  paginateDecisionQueueItems,
  type DecisionQueueGroup,
  type DecisionQueueItem,
} from './approvals/decisionQueueItems';
import { ApprovalsInboxProvider } from '@/src/hooks/useApprovalsInbox';
import { useInvoicesAwaitingViewer } from '@/src/hooks/useInvoicesAwaitingViewer';
import { useInvoiceProjectOptions } from '@/src/hooks/useFkOptions';
import { useProfileNamesByIds } from '@/src/hooks/useProfileNames';
import { useWorkOrderNumbersByIds } from '@/src/hooks/useWorkOrderNumbers';
import { useWaitingForYou } from '@/src/hooks/useWaitingForYouDetails';
import { useDecisionStanding } from '@/src/hooks/useWaitingDecisions';
import { useMaterialRequestHeaders } from '@/src/hooks/useMaterialRequests';
import { useOrderRoleNames } from '@/src/hooks/useOrderRoleNames';
import { usePersonRoleLabel } from '@/src/hooks/usePersonRoleLabel';
import type { NextApprovalNames } from '@/src/lib/approvals/nextAfterApproval';
import type { MaterialRequestHeaderRow } from '@/src/lib/repositories/materialRequests';
import { DATABASE_LISTED_KINDS, WAITING_KINDS, scopeLabelText, type WaitingKind } from '@/src/lib/approvals/waitingKinds';
import { WaitingDecisionSection } from './approvals/WaitingDecisionSection';
import { WorkOrderAcceptanceSection } from './approvals/WorkOrderAcceptanceSection';
import { MaterialRequestApprovalSection } from './approvals/MaterialRequestApprovalSection';
import { useRowReturn, useRowReturnState } from '@/src/hooks/useRowReturn';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { ProcurementApprovalPreview } from './approvals/ProcurementApprovalRow';
import { usePageSize } from '@/src/hooks/usePageSize';
import { pendingProcurementApprovals, type ApprovalPopulationEntry, type ApprovalScope } from '@/src/lib/selectors/approvals';
import { useExpenseClaimsAwaitingDecision } from '@/src/hooks/useExpenseClaims';
import { claimsAwaitingViewer, ownClaimsForViewer } from '@/src/lib/expenses/expenseRules';
import { ApprovalSearchProvider } from './approvals/ApprovalSearchProvider';
import { matchesApprovalSearch } from './approvals/approvalSearch';

/** `lg` breakpoint — the two-pane triage activates here. */
const TRIAGE_QUERY = '(min-width: 1024px)';

const EMPTY_MATERIAL_HEADERS = new Map<string, MaterialRequestHeaderRow>();
const EMPTY_INVOICE_PROJECTS = new Map<string, string>();
const NOOP = () => undefined;

interface MaterialHeadersState {
  idsKey: string;
  byId: Map<string, MaterialRequestHeaderRow>;
  pending: boolean;
  error: boolean;
  refetch: () => void;
}

interface InvoiceProjectsState {
  settled: boolean;
  pending: boolean;
  byId: Map<string, string>;
}

interface InvoiceLookupsState {
  pending: boolean;
  authorNames: ReadonlyMap<string, string | null>;
  workOrderNumbers: ReadonlyMap<string, string>;
}
const EMPTY_INVOICE_LOOKUPS: InvoiceLookupsState = { pending: false, authorNames: new Map(), workOrderNumbers: new Map() };

type Scope = ApprovalScope;

function useIsLargeScreen(): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia(TRIAGE_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(TRIAGE_QUERY);
    setMatches(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return matches;
}

/** Mounted only while waiting material-request steps exist so queue rows show request numbers without extra reads. */
const MaterialHeadersLoader: React.FC<{
  ids: string[];
  idsKey: string;
  onStateChange: (next: MaterialHeadersState) => void;
}> = ({ ids, idsKey, onStateChange }) => {
  const headers = useMaterialRequestHeaders(ids);
  const rows = useMemo(() => headers.data ?? [], [headers.data]);
  const isPending = Boolean(headers.isPending);
  const isError = Boolean(headers.isError);
  const refetchRef = useRef<() => void>(NOOP);
  refetchRef.current = () => {
    void (headers as { refetch?: () => unknown }).refetch?.();
  };
  const signature = `${idsKey}|${isPending ? '1' : '0'}|${isError ? '1' : '0'}|${rows
    .map((row) => `${row.id}:${row.number ?? ''}:${row.workOrder?.wo_number ?? ''}:${row.workOrder?.title ?? ''}:${(row.steps ?? []).map((step) => `${step.round}.${step.position}.${step.status}`).join(',')}`)
    .join('|')}`;
  const lastSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastSignatureRef.current === signature) return;
    lastSignatureRef.current = signature;
    onStateChange({
      idsKey,
      byId: new Map(rows.map((row) => [row.id, row])),
      pending: isPending,
      error: isError,
      refetch: () => refetchRef.current(),
    });
  }, [signature, idsKey, rows, isPending, isError, onStateChange]);
  return null;
};

/** Safe wrapper matching `useWaitingForYouDetails.withoutDataLayer` for bare test renders without a QueryClient. */
function useSafeInvoiceProjectOptions() {
  try {
    return useInvoiceProjectOptions();
  } catch (error) {
    if (error instanceof Error && /No QueryClient set/.test(error.message)) {
      return { data: undefined, isPending: false };
    }
    throw error;
  }
}

/** Mounted only when customer invoices are shown so invoice rows carry contractual project names and match project searches. */
const InvoiceProjectNamesLoader: React.FC<{
  onStateChange: (next: InvoiceProjectsState) => void;
}> = ({ onStateChange }) => {
  const projectOptions = useSafeInvoiceProjectOptions();
  const rows = useMemo(() => projectOptions.data ?? [], [projectOptions.data]);
  const isPending = Boolean((projectOptions as { isPending?: boolean }).isPending);
  const signature = `${isPending ? '1' : '0'}|${rows.map((row) => `${row.value}:${row.contractualName ?? ''}`).join('|')}`;
  const lastSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastSignatureRef.current === signature) return;
    lastSignatureRef.current = signature;
    onStateChange({
      settled: !isPending,
      pending: isPending,
      byId: new Map(rows.map((row) => [row.value, row.contractualName])),
    });
  }, [signature, rows, isPending, onStateChange]);
  return null;
};

/** The map itself when nothing in it would change, so a repeated read redraws nothing. */
function mergeMap<V>(current: ReadonlyMap<string, V>, added: ReadonlyArray<readonly [string, V]>): ReadonlyMap<string, V> {
  return added.every(([key, value]) => current.has(key) && current.get(key) === value) ? current : new Map([...current, ...added]);
}

/** #3863: mounted only when a waiting invoice has an author or a work order. Names already read stay while a changed list is read again. */
const InvoiceLookupsLoader: React.FC<{
  authorIds: string[];
  workOrderIds: string[];
  onStateChange: React.Dispatch<React.SetStateAction<InvoiceLookupsState>>;
}> = ({ authorIds, workOrderIds, onStateChange }) => {
  const { data: people, isPending: peoplePending } = useProfileNamesByIds(authorIds);
  const { data: orders, isPending: ordersPending } = useWorkOrderNumbersByIds(workOrderIds);
  const pending = (authorIds.length > 0 && peoplePending) || (workOrderIds.length > 0 && ordersPending);
  useEffect(() => {
    onStateChange((prev) => {
      const authorNames = people
        ? mergeMap(prev.authorNames, authorIds.map((id) => [id, people.find((person) => person.id === id)?.full_name ?? null] as const))
        : prev.authorNames;
      const workOrderNumbers = mergeMap(prev.workOrderNumbers, (orders ?? []).flatMap((order) => order.wo_number ? [[order.id, order.wo_number] as const] : []));
      return prev.pending === pending && prev.authorNames === authorNames && prev.workOrderNumbers === workOrderNumbers
        ? prev
        : { pending, authorNames, workOrderNumbers };
    });
  }, [people, orders, authorIds, pending, onStateChange]);
  return null;
};

const ApprovalsPageBody: React.FC = () => {
  const { t } = useTranslation();
  const may = usePermission();
  const navigate = useNavigate();
  const location = useLocation();
  const returnState = useRowReturnState();
  const { currentUser } = useAuth();
  const selfId = currentUser?.id;
  const orgId = currentUser?.org_id;
  const { realRole } = useEffectiveRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const [outcome, setOutcome] = useState<DecisionOutcome | null>(null);
  // `advanceAfterDecision` runs just before the decision publishes its line, and leaves the next item here for it.
  const nextForOutcomeRef = useRef<DecisionOutcome['next']>(undefined);
  const publishOutcome = useCallback((line: Omit<DecisionOutcome, 'id'>) => {
    const next = nextForOutcomeRef.current;
    nextForOutcomeRef.current = undefined;
    setOutcome({ ...line, next, id: Date.now() });
  }, []);
  // #3863: the items decided on this page, each with the row it was decided on. An item is hidden while the list still holds
  // that same row. A read that drops the item, or returns it changed (a second step this person also decides), ends it.
  const [decidedRows, setDecidedRows] = useState<ReadonlyMap<string, unknown>>(() => new Map());
  const [invoiceLookups, setInvoiceLookups] = useState<InvoiceLookupsState>(EMPTY_INVOICE_LOOKUPS);
  const search = searchParams.get('q') ?? '';
  const urlPage = parsePageParam(searchParams.get('page') ?? '');
  const [pageSize, setPageSize] = usePageSize(DECISION_QUEUE_PAGE_SIZE);
  const isLargeScreen = useIsLargeScreen();
  const wide = useIsDesktop(640);
  const [materialHeadersState, setMaterialHeadersState] = useState<MaterialHeadersState>(() => ({
    idsKey: '',
    byId: EMPTY_MATERIAL_HEADERS,
    pending: false,
    error: false,
    refetch: NOOP,
  }));
  const [invoiceProjectsState, setInvoiceProjectsState] = useState<InvoiceProjectsState>(() => ({
    settled: false,
    pending: false,
    byId: EMPTY_INVOICE_PROJECTS,
  }));

  const canApproveProcurement = may('transition', 'procurement');
  const hasTimesheetRole = may('transition', 'approval');
  const canApproveExpenses = Boolean(realRole && APPROVER_ROLES.includes(realRole));
  const canApproveInvoices = may('approve', 'salesInvoice');

  const procQuery = useProcurements({ status: 'Requested', enabled: canApproveProcurement });
  const { data: procurements, isPending: procPending, isError: procError, refetch: refetchProc } = procQuery;
  const tsQuery = useTimesheetsAwaitingApproval();
  const { data: timesheets, isPending: tsPending, isError: tsError, refetch: refetchTimesheets } = tsQuery;
  const {
    data: correctionSheets,
    isPending: correctionPending,
    isError: correctionError,
    refetch: refetchCorrections,
  } = useReopenableApprovedTimesheets();
  const canApproveTimesheets = hasTimesheetRole || Boolean(timesheets?.length || correctionSheets?.length || tsPending || tsError || correctionPending || correctionError);
  // #784 C-1: the same source the "Customer invoices awaiting you" section lists, so the page never claims "all caught
  // up" above a waiting invoice.
  const invoices = useInvoicesAwaitingViewer();
  const expenseQuery = useExpenseClaimsAwaitingDecision(canApproveExpenses);
  const expenseRows = useMemo(
    () => canApproveExpenses
      ? claimsAwaitingViewer(expenseQuery.data ?? [], selfId, realRole)
      : [],
    [canApproveExpenses, expenseQuery.data, selfId, realRole],
  );

  const ownExpenseRows = useMemo(
    () => canApproveExpenses ? ownClaimsForViewer(expenseQuery.data ?? [], selfId, realRole) : [],
    [canApproveExpenses, expenseQuery.data, selfId, realRole],
  );

  // #2685: material-request steps awaiting the viewer.
  // fix-waiting: ONE shared list (the same one the home and the badge read). Every kind a login can decide is in it.
  const waiting = useWaitingForYou();
  const standing = useDecisionStanding();

  // Medical releases live in their own non-decision section below the queue, so decision-queue counts/errors exclude them.
  const decisionEntries = useMemo(
    () => waiting.entries.filter((entry) => entry.kind !== 'medical_release' && decidedRows.get(entry.key) !== entry.row),
    [waiting.entries, decidedRows],
  );
  const decisionPendingKinds = useMemo(
    () => waiting.pendingKinds.filter((kind) => kind !== 'medical_release'),
    [waiting.pendingKinds],
  );
  const decisionFailedKinds = useMemo(
    () => waiting.failedKinds.filter((kind) => kind !== 'medical_release'),
    [waiting.failedKinds],
  );
  const decisionWaitingCount = decisionPendingKinds.length > 0 || decisionFailedKinds.length > 0
    ? undefined
    : decisionEntries.length;

  const materialCount = waiting.countFor('material');
  const materialPending = waiting.pendingKinds.includes('material');
  const materialError = waiting.failedKinds.includes('material');
  // A failed read on its own never opens the page to someone with nothing to decide; once the page shows, the error is shown with a retry.
  const hasMaterialWork = materialCount > 0 || materialPending;
  const canShowMaterial = hasMaterialWork || (materialError && (canApproveProcurement || canApproveTimesheets || canApproveExpenses || canApproveInvoices));
  // Client acceptances (BAST) are their own kind and their own read (1570), so they get their own scope. Offered when one
  // waits, or while its read is unresolved/failed for someone who could decide it — never invented for a role that cannot.
  const bastCount = waiting.countFor('work_order_acceptance');
  const bastPending = waiting.pendingKinds.includes('work_order_acceptance');
  const bastError = waiting.failedKinds.includes('work_order_acceptance');
  const canShowBast = bastCount > 0 || bastPending || (bastError && (canApproveProcurement || canApproveTimesheets || canApproveExpenses || canApproveInvoices));
  const hasExistingApprovalEligibility = Boolean(
    standing.data ||
    standing.isPending ||
    canApproveProcurement ||
    canApproveTimesheets ||
    canApproveExpenses ||
    canApproveInvoices,
  );
  const extraKinds = (['leave', 'imprest', ...DATABASE_LISTED_KINDS] as const).filter((kind) => {
    if (kind === 'leave') {
      return waiting.countFor('leave') > 0 || (hasExistingApprovalEligibility && (waiting.pendingKinds.includes('leave') || waiting.failedKinds.includes('leave')));
    }
    if (kind === 'imprest') {
      return waiting.countFor('imprest') > 0 || (hasExistingApprovalEligibility && (waiting.pendingKinds.includes('imprest') || waiting.failedKinds.includes('imprest')));
    }
    return waiting.countFor(kind) > 0;
  });
  const databasePending = waiting.pendingKinds.includes('daily_report');
  const databaseError = waiting.failedKinds.includes('daily_report');

  const translate = useCallback(
    (key: string, fallback: string, options?: Record<string, unknown>) =>
      t(key, { defaultValue: fallback, ...(options ?? {}) }),
    [t],
  );

  const scopeLabels: Record<Scope, string> = useMemo(() => ({
    all: t('approvals.scope.all', 'All pending'),
    procurement: t('approvals.scope.procurement', 'Procurement cases'),
    timesheets: t('approvals.scope.timesheets', 'Timesheets'),
    expense: t('approvals.scope.expense', 'Expense claims'),
    invoice: t('approvals.scope.invoice', 'Customer invoices'),
    material: t('materialRequests:inbox.scope', 'Material requests'),
    ...Object.fromEntries(
      WAITING_KINDS
        .filter((kind) => !['procurement', 'timesheets', 'expense', 'invoice', 'material'].includes(kind))
        .map((kind) => [kind, scopeLabelText(kind, translate)]),
    ),
  }) as Record<Scope, string>, [t, translate]);

  const allProcurementRows = useMemo(
    () => procError ? [] : pendingProcurementApprovals(procurements, selfId, realRole === 'Admin').filter((row) => decidedRows.get(`procurement:${row.id}`) !== row).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    ),
    [procurements, procError, selfId, realRole, decidedRows],
  );
  const procurementRows = useMemo(() => allProcurementRows.filter((row) => matchesApprovalSearch(
    search, row.title, row.code, row.pr_number, row.requested_by?.full_name, row.project?.name, scopeLabels.procurement,
  )), [allProcurementRows, search, scopeLabels.procurement]);
  const allTimesheetRows = useMemo(() => tsError ? [] : (timesheets ?? []).filter((row) => decidedRows.get(`timesheets:${row.id}`) !== row), [timesheets, tsError, decidedRows]);
  const timesheetRows = useMemo(() => allTimesheetRows.filter((sheet) => matchesApprovalSearch(
    search,
    sheet.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown'),
    sheet.week_start_date,
    formatWeekLabel(sheet.week_start_date, translate),
    scopeLabels.timesheets,
    ...(sheet.entries ?? []).flatMap((entry) => [entry.project?.name, entry.work_order?.wo_number, entry.work_order?.title]),
  )), [allTimesheetRows, search, scopeLabels.timesheets, translate, t]);
  const reportBulk = useCallback((headline: string, detail: string, tone: 'success' | 'warning') => setOutcome({ headline, detail, tone, id: Date.now() }), []);
  const timesheetBulk = useTimesheetBulkApprove(timesheetRows, true, reportBulk);
  const procurementBulk = useProcurementBulkApprove(procurementRows, reportBulk);

  const canShowExpenses = canApproveExpenses && (expenseRows.length > 0 || expenseQuery.isPending || expenseQuery.isError);
  const canShowInvoices = canApproveInvoices && (invoices.rows.length > 0 || invoices.isPending || invoices.isError);

  useEffect(() => {
    if (!canShowInvoices) {
      setInvoiceProjectsState((prev) => (
        prev.settled || prev.pending || prev.byId.size > 0
          ? { settled: false, pending: false, byId: EMPTY_INVOICE_PROJECTS }
          : prev
      ));
    }
  }, [canShowInvoices]);

  const availableKinds: Scope[] = useMemo(() => [
    ...(canApproveProcurement ? ['procurement' as const] : []),
    ...(canApproveTimesheets ? ['timesheets' as const] : []),
    ...(canApproveExpenses ? ['expense' as const] : []),
    ...(canApproveInvoices && invoices.enabled !== false ? ['invoice' as const] : []),
    ...(canShowMaterial ? ['material' as const] : []),
    ...extraKinds,
    ...(canShowBast ? ['work_order_acceptance' as const] : []),
  ], [canApproveProcurement, canApproveTimesheets, canApproveExpenses, canApproveInvoices, invoices.enabled, canShowMaterial, extraKinds, canShowBast]);
  const availableScopes: Scope[] = useMemo(() => [
    ...(availableKinds.length > 1 ? (['all'] as const) : []),
    ...availableKinds,
  ], [availableKinds]);
  const hasTabs = availableScopes.length > 1;
  const urlScope = searchParams.get('scope') as Scope | null;
  const activeScope: Scope | undefined =
    urlScope && availableScopes.includes(urlScope)
      ? urlScope
      : availableScopes[0];

  // The router commits an address change as a transition. Build each write on the latest one made
  // here, not on the last rendered address, or a kind picked just before the search text is lost
  // (the same rule as `useListWorkingSet`). A commit of an older write never rolls the base back.
  const latestParams = useRef(searchParams.toString());
  const pendingParams = useRef<string[]>([]);
  useLayoutEffect(() => {
    const committed = searchParams.toString();
    pendingParams.current = pendingParams.current.slice(pendingParams.current.indexOf(committed) + 1 || pendingParams.current.length);
    if (pendingParams.current.length === 0) latestParams.current = committed;
  }, [location.key, searchParams]);
  const writeParams = useCallback((edit: (params: URLSearchParams) => void, replace: boolean) => {
    const params = new URLSearchParams(latestParams.current);
    edit(params);
    latestParams.current = params.toString();
    pendingParams.current.push(latestParams.current);
    setSearchParams(params, { replace });
  }, [setSearchParams]);

  const setPage = useCallback((nextPage: number, options?: { replace?: boolean }) => {
    writeParams((params) => {
      if (nextPage > 1) params.set('page', String(nextPage));
      else params.delete('page');
    }, options?.replace ?? false);
  }, [writeParams]);

  const selectScope = (next: Scope) => {
    timesheetBulk.exitSelection();
    procurementBulk.exitSelection();
    writeParams((params) => {
      params.set('scope', next);
      params.delete('page');
    }, true);
  };

  const setSearch = (query: string) => {
    writeParams((params) => {
      if (query) params.set('q', query);
      else params.delete('q');
      params.delete('page');
    }, true);
  };

  const clearFilters = () => {
    writeParams((params) => { for (const key of ['q', 'scope', 'page']) params.delete(key); }, true);
  };

  const pendingProc = canApproveProcurement ? procurementRows.length : 0;
  const pendingTs = canApproveTimesheets ? timesheetRows.length : 0;

  const procSettledEmpty = !canApproveProcurement || (!procPending && !procError && pendingProc === 0);
  const tsSettledEmpty = !tsPending && !tsError && !correctionPending && !correctionError && pendingTs === 0;
  const pendingInv = canShowInvoices ? invoices.rows.length : 0;
  const pendingExpense = canShowExpenses ? expenseRows.length : 0;
  const invSettledEmpty = !invoices.isPending && !invoices.isError && pendingInv === 0;
  // A role that cannot decide claims never asks for them (the read is off, so its state says nothing).
  const expenseSettledEmpty = !canApproveExpenses || (!expenseQuery.isPending && !expenseQuery.isError && pendingExpense === 0);
  const hasMedicalPending =
    waiting.countFor('medical_release') > 0 ||
    waiting.pendingKinds.includes('medical_release') ||
    waiting.failedKinds.includes('medical_release');
  const allCaughtUp =
    decisionWaitingCount === 0 &&
    !hasMedicalPending &&
    procSettledEmpty &&
    tsSettledEmpty &&
    invSettledEmpty &&
    expenseSettledEmpty &&
    !canShowMaterial &&
    extraKinds.length === 0 &&
    !canShowBast &&
    !databasePending &&
    !databaseError;

  const hasDecisionWaitingError =
    decisionFailedKinds.length > 0 ||
    (canApproveProcurement && procError) ||
    (canApproveTimesheets && tsError) ||
    (canShowExpenses && expenseQuery.isError) ||
    (canShowInvoices && invoices.isError) ||
    (canShowMaterial && materialError) ||
    (canShowBast && bastError) ||
    databaseError;

  const allScopePending =
    decisionWaitingCount === undefined ||
    hasDecisionWaitingError ||
    (canApproveProcurement && procPending) ||
    (canApproveTimesheets && tsPending) ||
    (canShowExpenses && expenseQuery.isPending) ||
    (canShowInvoices && invoices.isPending) ||
    (canShowMaterial && materialPending) ||
    (canShowBast && bastPending) ||
    databasePending;

  const materialIds = useMemo(
    () => [...new Set(
      decisionEntries
        .filter((entry) => entry.kind === 'material')
        .map((entry) => (entry.row as { requestId: string }).requestId),
    )].sort(),
    [decisionEntries],
  );
  const materialIdsKey = materialIds.join(',');
  const materialHeadersById = materialHeadersState.idsKey === materialIdsKey
    ? materialHeadersState.byId
    : EMPTY_MATERIAL_HEADERS;
  const materialHeadersPending = materialIds.length > 0 && (
    materialHeadersState.idsKey !== materialIdsKey || materialHeadersState.pending
  );
  const materialHeadersError = materialIds.length > 0 &&
    materialHeadersState.idsKey === materialIdsKey &&
    materialHeadersState.error;
  const invoiceProjectNames = canShowInvoices ? invoiceProjectsState.byId : EMPTY_INVOICE_PROJECTS;
  const invoiceProjectNamesPending = canShowInvoices && invoices.rows.length > 0 && (
    invoiceProjectsState.pending || !invoiceProjectsState.settled
  );

  const invoiceAuthorIdsKey = canShowInvoices
    ? [...new Set(invoices.rows.flatMap((row) => [...(row.author_user_ids ?? []), row.author_user_id]).filter(Boolean))].sort().join(',')
    : '';
  const invoiceWorkOrderIdsKey = canShowInvoices
    ? [...new Set(invoices.rows.map((row) => row.work_order_id).filter(Boolean))].sort().join(',')
    : '';
  const invoiceAuthorIds = useMemo(() => invoiceAuthorIdsKey ? invoiceAuthorIdsKey.split(',') : [], [invoiceAuthorIdsKey]);
  const invoiceWorkOrderIds = useMemo(() => invoiceWorkOrderIdsKey ? invoiceWorkOrderIdsKey.split(',') : [], [invoiceWorkOrderIdsKey]);
  const hasInvoiceLookups = invoiceAuthorIds.length > 0 || invoiceWorkOrderIds.length > 0;

  useEffect(() => {
    if (materialIds.length === 0) {
      setMaterialHeadersState((prev) => (
        prev.idsKey || prev.byId.size > 0 || prev.pending || prev.error
          ? { idsKey: '', byId: EMPTY_MATERIAL_HEADERS, pending: false, error: false, refetch: NOOP }
          : prev
      ));
    }
  }, [materialIds.length]);

  // PM-2 starts once per visit: the page shows with at least one waiting item.
  const pm2Started = useRef(false);
  const hasWaitingItem = decisionEntries.length > 0;
  useEffect(() => {
    if (!hasWaitingItem || pm2Started.current) return;
    pm2Started.current = true;
    safeTrack(() => { trackJobStarted('PM-2'); trackJobStarted('CF-AP-6'); });
  }, [hasWaitingItem, realRole]);

  const beginDecision = useCallback(() => {
    if (hasWaitingItem && realRole === 'Executive' && selfId && orgId) {
      safeTrack(() => beginExecutiveDecision({ userId: selfId, orgId, role: realRole }));
    }
  }, [hasWaitingItem, realRole, selfId, orgId]);
  useEffect(beginDecision, [beginDecision]);

  const countFor = useCallback(
    (kind: Scope) => decisionEntries.filter((entry: ApprovalPopulationEntry) => entry.kind === kind).length,
    [decisionEntries],
  );

  // Only name queues this viewer can act on; the empty state must not imply inaccessible work is theirs.
  const caughtUpLabels = availableKinds.map((kind) => scopeLabels[kind].toLowerCase());
  const caughtUpKinds = caughtUpLabels.length === 0
    ? t('approvals.caughtUp.noKinds', 'approvals')
    : caughtUpLabels.length === 1
      ? caughtUpLabels[0]
      : `${caughtUpLabels.slice(0, -1).join(', ')} ${t('approvals.caughtUp.and', 'and')} ${caughtUpLabels[caughtUpLabels.length - 1]}`;

  const excludeKinds = useMemo<WaitingKind[]>(() => {
    const excluded: WaitingKind[] = [];
    if (tsError) excluded.push('timesheets');
    if (procError) excluded.push('procurement');
    return excluded;
  }, [tsError, procError]);

  // #3568: one read for the page, and none while no purchase waits.
  const orderRoles = useOrderRoleNames(allProcurementRows.length > 0);
  const roleLabel = usePersonRoleLabel();
  const nextNames = useMemo<NextApprovalNames>(
    () => ({ orderRoles, stepRole: (step) => roleLabel({ role: step.role, built_in_role: step.jobRole }) }),
    [orderRoles, roleLabel],
  );

  const filteredQueueItems = useMemo<DecisionQueueItem[]>(
    () => [
      ...buildDecisionQueueItems({
        entries: decisionEntries,
        scope: activeScope ?? 'all',
        allowedKinds: availableKinds,
        search,
        scopeLabels,
        t: translate,
        excludeKinds,
        materialHeadersById,
        invoiceProjectNames,
        invoiceAuthorNames: invoiceLookups.authorNames,
        invoiceWorkOrderNumbers: invoiceLookups.workOrderNumbers,
        nextNames,
      }),
      ...buildOwnClaimQueueItems(ownExpenseRows, { scope: activeScope ?? 'all', search, scopeLabels, t: translate, nextNames }),
    ],
    [decisionEntries, activeScope, availableKinds, search, scopeLabels, translate, excludeKinds, materialHeadersById, invoiceProjectNames, invoiceLookups, nextNames, ownExpenseRows],
  );

  const materialSearchWaiting = Boolean(search.trim()) && materialHeadersPending && (!activeScope || activeScope === 'all' || activeScope === 'material');
  const invoiceSearchWaiting = Boolean(search.trim()) && (invoiceProjectNamesPending || (hasInvoiceLookups && invoiceLookups.pending)) && (!activeScope || activeScope === 'all' || activeScope === 'invoice');

  const urlScopePending = Boolean(
    urlScope &&
    urlScope !== 'all' &&
    !availableScopes.includes(urlScope) &&
    (
      (DATABASE_LISTED_KINDS.includes(urlScope as (typeof DATABASE_LISTED_KINDS)[number]) && databasePending) ||
      waiting.pendingKinds.includes(urlScope) ||
      (urlScope === 'procurement' && canApproveProcurement && procPending) ||
      (urlScope === 'timesheets' && tsPending) ||
      (urlScope === 'expense' && canApproveExpenses && expenseQuery.isPending) ||
      (urlScope === 'invoice' && canApproveInvoices && invoices.isPending)
    ),
  );

  const activeScopePending = useMemo(() => {
    if (materialSearchWaiting || invoiceSearchWaiting) return true;
    if (!activeScope || activeScope === 'all') {
      return (
        decisionPendingKinds.length > 0 ||
        (canApproveProcurement && procPending) ||
        (canApproveTimesheets && tsPending) ||
        (canShowExpenses && expenseQuery.isPending) ||
        (canShowInvoices && invoices.isPending) ||
        (canShowMaterial && materialPending) ||
        (canShowBast && bastPending) ||
        databasePending
      );
    }
    if (activeScope === 'procurement') return procPending;
    if (activeScope === 'timesheets') return tsPending;
    if (activeScope === 'expense') return expenseQuery.isPending;
    if (activeScope === 'invoice') return invoices.isPending;
    if (activeScope === 'material') return materialPending;
    if (activeScope === 'work_order_acceptance') return bastPending;
    return isDecisionQueueKind(activeScope) && decisionPendingKinds.includes(activeScope);
  }, [
    materialSearchWaiting,
    invoiceSearchWaiting,
    activeScope,
    decisionPendingKinds,
    canApproveProcurement,
    procPending,
    canApproveTimesheets,
    tsPending,
    canShowExpenses,
    expenseQuery.isPending,
    canShowInvoices,
    invoices.isPending,
    canShowMaterial,
    materialPending,
    canShowBast,
    bastPending,
    databasePending,
  ]);

  const activeFailedSources = useMemo(() => {
    const sources: Array<{ id: string; label: string; onRetry: () => void }> = [];
    const includes = (scope: Scope) => !activeScope || activeScope === 'all' || activeScope === scope;
    if (includes('procurement') && canApproveProcurement && procError) {
      sources.push({ id: 'procurement', label: scopeLabels.procurement, onRetry: () => void refetchProc() });
    }
    if (includes('timesheets') && canApproveTimesheets && tsError) {
      sources.push({ id: 'timesheets', label: scopeLabels.timesheets, onRetry: () => void refetchTimesheets() });
    }
    if (includes('expense') && canShowExpenses && expenseQuery.isError) {
      sources.push({ id: 'expense', label: scopeLabels.expense, onRetry: () => void expenseQuery.refetch() });
    }
    if (includes('invoice') && canShowInvoices && invoices.isError) {
      sources.push({ id: 'invoice', label: scopeLabels.invoice, onRetry: () => void invoices.refetch() });
    }
    if (includes('material') && waiting.failedKinds.includes('material')) {
      sources.push({ id: 'material', label: scopeLabels.material, onRetry: () => void waiting.refetch() });
    } else if (includes('material') && materialHeadersError) {
      sources.push({ id: 'material-headers', label: scopeLabels.material, onRetry: materialHeadersState.refetch });
    }
    if (includes('leave') && waiting.failedKinds.includes('leave')) {
      sources.push({ id: 'leave', label: scopeLabels.leave, onRetry: () => void waiting.refetch() });
    }
    if (includes('imprest') && waiting.failedKinds.includes('imprest')) {
      sources.push({ id: 'imprest', label: scopeLabels.imprest, onRetry: () => void waiting.refetch() });
    }
    if (includes('work_order_acceptance') && waiting.failedKinds.includes('work_order_acceptance')) {
      sources.push({ id: 'work_order_acceptance', label: scopeLabels.work_order_acceptance, onRetry: () => void waiting.refetch() });
    }
    if (databaseError && (!activeScope || activeScope === 'all' || DATABASE_LISTED_KINDS.includes(activeScope as (typeof DATABASE_LISTED_KINDS)[number]))) {
      const dbLabel = activeScope && activeScope !== 'all'
        ? scopeLabels[activeScope]
        : t('approvals.title', 'Approvals');
      sources.push({ id: 'database', label: dbLabel, onRetry: () => void waiting.refetch() });
    }
    return sources;
  }, [
    activeScope,
    canApproveProcurement,
    procError,
    canApproveTimesheets,
    tsError,
    canShowExpenses,
    expenseQuery,
    canShowInvoices,
    invoices,
    waiting,
    materialHeadersError,
    materialHeadersState.refetch,
    databaseError,
    scopeLabels,
    refetchProc,
    refetchTimesheets,
    t,
  ]);

  useClampPage(
    urlPage,
    activeScopePending || urlScopePending || activeFailedSources.length > 0 ? undefined : filteredQueueItems.length,
    pageSize,
    setPage,
  );

  const paginatedQueue = useMemo(
    () => paginateDecisionQueueItems(filteredQueueItems, urlPage, pageSize),
    [filteredQueueItems, urlPage, pageSize],
  );
  const visibleQueueItems = paginatedQueue.items;
  const cfAp4Started = useRef(false);
  const hasVisibleTimesheet = visibleQueueItems.some((item) => item.kind === 'timesheets');
  useEffect(() => {
    if (cfAp4Started.current || !hasVisibleTimesheet) return;
    cfAp4Started.current = true;
    safeTrack(() => trackJobStarted('CF-AP-4'));
  }, [hasVisibleTimesheet]);
  // AR-2 is measured for invoices PMO owns, as on the invoice page.
  const ar2Started = useRef(false);
  const hasVisibleInvoice = visibleQueueItems.some((item) => item.payload.kind === 'invoice' && item.payload.row.pmo_native);
  useEffect(() => {
    if (ar2Started.current || !hasVisibleInvoice) return;
    ar2Started.current = true;
    safeTrack(() => trackJobStarted('AR-2'));
  }, [hasVisibleInvoice]);
  const queueGroups = useMemo(() => groupDecisionQueuePage(visibleQueueItems, filteredQueueItems), [visibleQueueItems, filteredQueueItems]);
  // Only what the person folded or opened by hand. Without it every group is open, and on a phone only the first one.
  const [foldedByHand, setFoldedByHand] = useState<Partial<Record<Urgency, boolean>>>({});

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [decisionBarTarget, setDecisionBarTarget] = useState<HTMLDivElement | null>(null);
  const kindRuleId = React.useId();
  const pendingRestoreKeyRef = useRef<string | null>(null);
  // The item the page opened by itself. While the kinds are still arriving it follows the top of the queue.
  const autoKeyRef = useRef<string | null>(null);
  // #3863: after a decision the page selects nothing by itself until the person opens an item.
  const suppressAutoRef = useRef(false);
  // The open item whose own buttons (or their dialog) were pressed, so a decision on it may be on its way.
  const pressedKeyRef = useRef<string | null>(null);
  // The row "Open next" opened. It takes the focus once it is drawn, which also brings it into view on a phone.
  const focusRowRef = useRef<string | null>(null);

  // Back from a followed record, for every kind: reselect the queue item that was open (even across pages) and focus the link that opened it.
  // The queue is ready only when the kind in the address is known, or the item would look gone while its kind still loads.
  const queueReady = !activeScopePending && !urlScopePending;
  const queueKeys = useMemo(() => filteredQueueItems.map((item) => item.key), [filteredQueueItems]);
  const { panelRef, remember, returning } = useRowReturn({
    scope: 'queue',
    rowIds: queueKeys,
    ready: queueReady,
    onRestore: (detail) => {
      if (!detail) return;
      const idx = filteredQueueItems.findIndex((item) => item.key === detail);
      if (idx >= 0) {
        pendingRestoreKeyRef.current = detail;
        const targetPage = Math.floor(idx / pageSize) + 1;
        if (targetPage !== urlPage) setPage(targetPage, { replace: true });
      }
      setSelectedKey(detail);
    },
  });

  useEffect(() => {
    const pendingKey = pendingRestoreKeyRef.current;
    if (pendingKey) {
      if (visibleQueueItems.some((item) => item.key === pendingKey)) {
        // Forget it only once it is the selected item: an earlier run of this effect may still hold the old selection.
        if (selectedKey === pendingKey) pendingRestoreKeyRef.current = null;
        else setSelectedKey(pendingKey);
        return;
      }
      if (filteredQueueItems.some((item) => item.key === pendingKey)) {
        return;
      }
      pendingRestoreKeyRef.current = null;
    }
    if (!queueReady && returning) return;
    if (visibleQueueItems.length === 0) {
      setSelectedKey(null);
      return;
    }
    // The item just decided can leave the list before its decision call returns, because that call waits for the list read.
    // Opening the next one in that moment would put a new Approve button under the same press.
    if (selectedKey && pressedKeyRef.current === selectedKey && !decisionEntries.some((entry) => entry.key === selectedKey) && !ownExpenseRows.some((row) => `expense:${row.claim.id}` === selectedKey)) {
      suppressAutoRef.current = true;
    }
    // The page never opens the person's own claim by itself.
    const autoItem = visibleQueueItems.find((item) => !item.own);
    if (!selectedKey || !visibleQueueItems.some((item) => item.key === selectedKey)) {
      // FN4: below `lg` the preview sits after the whole list, so a pre-picked item's buttons would read as the one
      // the person was looking at. There, nothing is previewed until they pick it.
      autoKeyRef.current = isLargeScreen && !suppressAutoRef.current ? autoItem?.key ?? null : null;
      setSelectedKey(autoKeyRef.current);
    } else if (autoKeyRef.current === selectedKey) {
      autoKeyRef.current = activeScopePending ? autoItem?.key ?? null : null;
      if (autoItem && autoItem.key !== selectedKey) setSelectedKey(autoItem.key);
    }
  }, [visibleQueueItems, filteredQueueItems, selectedKey, isLargeScreen, activeScopePending, queueReady, returning, decisionEntries, ownExpenseRows]);

  useEffect(() => {
    const key = focusRowRef.current;
    if (!key || key !== selectedKey || !visibleQueueItems.some((item) => item.key === key)) return;
    focusRowRef.current = null;
    document.querySelector<HTMLElement>(`[data-queue-key="${key}"]`)?.focus();
  }, [selectedKey, visibleQueueItems]);

  // One grammar at every width: below `lg` the preview stacks under the queue, so bring it into view.
  const pickItem = (key: string) => {
    const kind = filteredQueueItems.find(item => item.key === key)?.kind;
    if (kind === 'procurement' || kind === 'expense') beginDecision();
    pendingRestoreKeyRef.current = null;
    autoKeyRef.current = null;
    suppressAutoRef.current = false;
    setSelectedKey(key);
    const picked = filteredQueueItems.find((item) => item.key === key);
    if (picked) setFoldedByHand((prev) => ({ ...prev, [picked.urgency]: true }));
  };
  const selectedItem = visibleQueueItems.find((item) => item.key === selectedKey) ?? null;

  const toggleGroup = (group: DecisionQueueGroup, open: boolean) => {
    const { urgency } = group;
    if (urgency === null) return;
    // Below `lg` the preview sits under its row, so folding the row away closes it too.
    if (open && !isLargeScreen && group.items.some((item) => item.key === selectedKey)) setSelectedKey(null);
    setFoldedByHand((prev) => ({ ...prev, [urgency]: !open }));
  };

  const retryFailedWaiting = useCallback(() => {
    const failed = new Set<WaitingKind>(decisionFailedKinds);
    if (canApproveProcurement && procError) failed.add('procurement');
    if (canApproveTimesheets && tsError) failed.add('timesheets');
    if (canShowExpenses && expenseQuery.isError) failed.add('expense');
    if (canShowInvoices && invoices.isError) failed.add('invoice');
    if (materialError) failed.add('material');
    if (bastError) failed.add('work_order_acceptance');
    if (databaseError) failed.add('daily_report');

    const inScope = (kind: WaitingKind) => {
      if (!activeScope || activeScope === 'all') return true;
      if (DATABASE_LISTED_KINDS.includes(activeScope as (typeof DATABASE_LISTED_KINDS)[number])) {
        return DATABASE_LISTED_KINDS.includes(kind as (typeof DATABASE_LISTED_KINDS)[number]);
      }
      return kind === activeScope;
    };

    const scopedFailed = [...failed].filter(inScope);
    const needsWaitingRefetch = scopedFailed.some(
      (kind) => kind !== 'procurement' && kind !== 'timesheets' && kind !== 'expense' && kind !== 'invoice',
    );
    if (needsWaitingRefetch) {
      // `waiting.refetch()` already re-runs every underlying waiting query, including core kinds.
      void waiting.refetch();
      if (materialHeadersError && inScope('material')) materialHeadersState.refetch();
      return;
    }
    if (scopedFailed.includes('procurement')) void refetchProc();
    if (scopedFailed.includes('timesheets')) void refetchTimesheets();
    if (scopedFailed.includes('expense')) void expenseQuery.refetch();
    if (scopedFailed.includes('invoice')) void invoices.refetch();
    if (materialHeadersError && inScope('material')) materialHeadersState.refetch();
  }, [
    activeScope,
    decisionFailedKinds,
    waiting,
    canApproveProcurement,
    procError,
    canApproveTimesheets,
    tsError,
    canShowExpenses,
    expenseQuery,
    canShowInvoices,
    invoices,
    materialError,
    materialHeadersError,
    materialHeadersState,
    bastError,
    databaseError,
    refetchProc,
    refetchTimesheets,
  ]);

  const retryingWaiting = Boolean(
    (procError && (procQuery as { isFetching?: boolean }).isFetching) ||
    (tsError && (tsQuery as { isFetching?: boolean }).isFetching) ||
    (expenseQuery.isError && (expenseQuery as { isFetching?: boolean }).isFetching) ||
    (invoices.isError && (invoices as { isFetching?: boolean }).isFetching),
  );

  if (!canApproveProcurement && !canApproveTimesheets && !canShowInvoices && !canShowMaterial && extraKinds.length === 0 && !canShowBast && !standing.data && !standing.isPending) {
    return (
      <AccessDenied
        title={t('approvals.accessDenied.title', "You don't have access to approvals")}
        sub={t(
          'approvals.accessDenied.sub',
          'Approvals are for the roles that sign off procurement or timesheets. Your work lives on your dashboard, projects, and tasks.',
        )}
        onBack={() => navigate('/')}
      />
    );
  }

  const overdueCount = decisionEntries.filter((entry) => isDecisionQueueKind(entry.kind) && urgencyOf(entry.createdAt) === 'overdue').length;
  const chipOptions: KindChipOption[] = availableScopes.map((scope) => ({
    value: scope,
    label: scopeLabels[scope],
    count: allScopePending ? undefined : scope === 'all' ? decisionWaitingCount : countFor(scope),
  }));

  const showBulkTimesheets = (!activeScope || activeScope === 'all' || activeScope === 'timesheets') && canApproveTimesheets;
  const showBulkProcurement = (!activeScope || activeScope === 'all' || activeScope === 'procurement') && canApproveProcurement;
  const procCount = showBulkProcurement ? procurementBulk.effectiveSelected.size : 0;
  const sheetCount = showBulkTimesheets ? timesheetBulk.effectiveSelected.size : 0;
  const selectedCount = procCount + sheetCount;
  const eligibleCount = (showBulkProcurement ? procurementBulk.approvableIds.size : 0)
    + (showBulkTimesheets ? timesheetBulk.approvableIds.size : 0);
  const clearBulk = () => { procurementBulk.exitSelection(); timesheetBulk.exitSelection(); };
  const selectAllBulk = () => {
    if (selectedCount === eligibleCount) { clearBulk(); return; }
    if (showBulkProcurement && !procurementBulk.allSelected) procurementBulk.toggleSelectAll();
    if (showBulkTimesheets && !timesheetBulk.allSelected) timesheetBulk.toggleSelectAll();
  };
  const selectedPurchases = procurementRows.filter((row) => showBulkProcurement && procurementBulk.effectiveSelected.has(row.id));
  const currencies = new Map<string, bigint | null>();
  let unknownAmount = false;
  selectedPurchases.forEach((row) => {
    if (!row.currency) { unknownAmount = true; return; }
    const cents = Number.isFinite(row.total_value) ? parseExactCents(String(row.total_value)) : null;
    if (cents === null) { currencies.set(row.currency, null); return; }
    const previous = currencies.get(row.currency);
    if (previous !== null) currencies.set(row.currency, (previous ?? 0n) + cents);
  });
  const bulkAmounts = [...currencies].map(([currency, amount]) => amount === null
    ? `${currency} —`
    : formatExactMoney(formatExactCents(amount), currency, getNumberLocale(), {
      wholeUnits: amount === 0n || amount <= -100n || amount >= 100n,
    }) ?? `${currency} —`);
  if (unknownAmount) bulkAmounts.push('—');
  let bulkHours: string | undefined;
  if (sheetCount) {
    const hours = timesheetRows.filter((row) => timesheetBulk.effectiveSelected.has(row.id))
      .reduce((sum, row) => sum + (row.entries ?? []).reduce((total, entry) => total + entry.hours, 0), 0);
    bulkHours = `${formatNumberMax2(hours)} ${t('approvals.bulk.hoursUnit', 'h')}`;
  }
  const startBulk = () => {
    if (procCount) { beginDecision(); procurementBulk.setConfirmOpen(true); }
    else if (sheetCount) timesheetBulk.setConfirmOpen(true);
  };
  const procurementConfirmController = {
    ...procurementBulk,
    commit: async () => {
      await procurementBulk.commit();
      if (sheetCount) timesheetBulk.setConfirmOpen(true);
    },
  };

  // Story 6.5: a view of one kind not decided in bulk names its rule once, above the rows.
  const singleKindRule = activeScope && activeScope !== 'all' && visibleQueueItems.length > 0
    && visibleQueueItems.every((entry) => entry.kind === activeScope) && !isBulkKind(visibleQueueItems[0].kind)
    ? visibleQueueItems[0].kind
    : null;
  const queueRule = singleKindRule;
  const showWaitingError = (!activeScope || activeScope === 'all')
    ? hasDecisionWaitingError
    : activeFailedSources.some((source) => source.id !== 'material-headers');

  const previewFallback = (() => {
    if (visibleQueueItems.length > 0) return null;
    const includesTimesheets = !activeScope || activeScope === 'all' || activeScope === 'timesheets';
    const currentPending = activeScopePending || (includesTimesheets && canApproveTimesheets && correctionPending);
    const currentError = activeFailedSources.length > 0 || (includesTimesheets && canApproveTimesheets && correctionError);

    const retryCurrentError = () => {
      if (activeFailedSources.length > 0) {
        retryFailedWaiting();
      }
      if (includesTimesheets && canApproveTimesheets && correctionError) {
        void refetchCorrections();
      }
    };

    if (currentPending) return <ListState variant="loading" rows={4} />;
    if (currentError) {
      return (
        <ListState
          variant="error"
          title={t('approvals.previewError.title', 'The selected queue could not be loaded.')}
          sub={t(
            'approvals.previewError.sub',
            'Retry from the queue pane to refresh the latest approvals.',
          )}
          onRetry={retryCurrentError}
        />
      );
    }
    return (
      <ListState
        variant="empty"
        icon="inbox"
        title={t('approvals.previewEmpty.title', 'Select an approval item')}
      />
    );
  })();

  const handlePreviewClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!selectedItem) return;
    if ((event.target as HTMLElement | null)?.closest('button')) pressedKeyRef.current = selectedItem.key;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!orgId || !selfId) return;
    const target = event.target as HTMLElement | null;
    if ((selectedItem.kind === 'expense' || selectedItem.kind === 'procurement') && target?.closest('button, a[data-return-open]')) beginDecision();
    const anchor = target?.closest<HTMLAnchorElement>('a[data-return-open]');
    if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
    if (anchor.origin === window.location.origin) safeTrack(() => allowExecutiveDecisionDestination(anchor.pathname));
  };

  // Runs after the link's own handler, so the queue item wins over the place a section inside the preview remembers.
  const rememberOpenedItem = (event: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[data-return-open]');
    if (!selectedItem || !anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
    remember(event, selectedItem.key, anchor.dataset.returnOpen ?? '', selectedItem.key);
  };

  /** Closes the decided item, hides its row and returns the title of the next one, which the success line names and offers to open. */
  const advanceAfterDecision = (item: DecisionQueueItem) => {
    setDecidedRows((prev) => new Map(prev).set(item.key, item.payload.row));
    suppressAutoRef.current = true;
    pendingRestoreKeyRef.current = null;
    autoKeyRef.current = null;
    setSelectedKey(null);
    const next = nextDecisionItem(filteredQueueItems.filter((entry) => !entry.own).map((entry) => entry.key), item.key, pageSize);
    if (!next) return;
    if (next.page !== urlPage) setPage(next.page);
    const title = filteredQueueItems.find((entry) => entry.key === next.key)?.title ?? '';
    nextForOutcomeRef.current = { key: next.key, title };
    return title;
  };

  // The button shows while the named item is in the list and not open already.
  const nextItem = outcome?.next && outcome.next.key !== selectedKey ? outcome.next : undefined;
  const nextIndex = nextItem ? filteredQueueItems.findIndex((entry) => entry.key === nextItem.key) : -1;
  const openNextAction = nextItem && nextIndex >= 0 ? {
    label: t('approvalInbox:outcome.openNext', 'Open next'),
    ariaLabel: t('approvalInbox:outcome.openNextNamed', 'Open next: {{title}}', { title: nextItem.title }),
    onClick: () => {
      const page = Math.floor(nextIndex / pageSize) + 1;
      pickItem(nextItem.key);
      pendingRestoreKeyRef.current = nextItem.key;
      focusRowRef.current = nextItem.key;
      if (page !== urlPage) setPage(page);
    },
  } : undefined;

  const renderPreviewItem = (item: DecisionQueueItem) => {
    switch (item.payload.kind) {
      case 'procurement':
        return (
          <ProcurementApprovalPreview
            key={item.key}
            row={item.payload.row}
            surface="panel"
            factsShown
            onDecided={() => advanceAfterDecision(item)}
          />
        );
      case 'timesheets':
        return <TimesheetApprovalPreview key={item.key} sheet={item.payload.row} surface="panel" eligibleFromQueue headerShown viewerId={selfId} onRetryEvidence={() => void refetchTimesheets()} onDecided={() => advanceAfterDecision(item)} />;
      case 'expense':
        return <ExpenseQueuePreview key={item.key} row={item.payload.row} onDecided={() => advanceAfterDecision(item)} />;
      case 'invoice':
        return <SalesInvoiceApprovalSection key={item.key} selectedInvoiceId={item.payload.row.id} onDecided={() => advanceAfterDecision(item)} />;
      case 'material':
        return (
          <div className="space-y-4">
            <QueuedMaterialRequestChain requestId={item.payload.row.requestId} projectId={materialHeadersById.get(item.payload.row.requestId)?.projectId} />
            <MaterialRequestApprovalSection selectedRequestId={item.payload.row.requestId} />
          </div>
        );
      case 'imprest':
        return <ImprestApprovalSection selectedItemKey={item.key.replace(/^imprest:/, '')} />;
      case 'leave':
        return <LeaveApprovalSection key={item.key} selectedRow={item.payload.row} selectedLeaveId={item.payload.row.id} onDecided={() => advanceAfterDecision(item)} />;
      case 'work_order_acceptance':
        return <WorkOrderAcceptanceSection entries={decisionEntries} selectedAcceptanceId={item.payload.row.id} />;
      default:
        return (
          <WaitingDecisionSection
            kind={item.payload.kind}
            entries={decisionEntries}
            selectedRecordId={item.payload.row.recordId}
          />
        );
    }
  };


  const materialEvidenceBlocked = selectedItem?.payload.kind === 'material' && (
    materialHeadersPending || materialHeadersError || !materialHeadersById.has(selectedItem.payload.row.requestId)
  );
  const sourceEvidenceFailed = Boolean(selectedItem && decisionFailedKinds.includes(selectedItem.kind));
  const sourceEvidencePending = Boolean(selectedItem && decisionPendingKinds.includes(selectedItem.kind));
  const recordEvidenceBlocked = Boolean(materialEvidenceBlocked || sourceEvidenceFailed || sourceEvidencePending);
  const previewRegion = (
    <Card variant="bare" role="region" aria-label={t('approvals.previewRegionLabel', 'Approval preview')}
      id="approvals-preview" data-return-row={selectedItem?.key} data-testid="approvals-preview-region"
      onClickCapture={handlePreviewClickCapture} onClick={rememberOpenedItem} className="min-w-0 max-lg:border-l-2 max-lg:border-primary max-lg:px-4 max-lg:pb-4 max-lg:pt-3">
      {selectedItem && <DecisionEvidenceHeader
        item={selectedItem}
        returnState={returnState}
      />}
      {sourceEvidenceFailed && selectedItem && !['invoice', 'leave'].includes(selectedItem.kind) && (
        <ListState variant="error" title={t('approvalInbox:evidenceFailureTitle', 'Decision evidence could not be loaded.')} onRetry={retryFailedWaiting} />
      )}
      {selectedItem ? renderPreviewItem(selectedItem) : previewFallback ?? (
        <p className="text-sm text-muted-foreground">{t('procurement:approvalQueue.pickItem', 'Pick an item above to see it and decide.')}</p>
      )}
      {selectedItem?.href && !['procurement', 'timesheets', 'expense', 'invoice', 'leave'].includes(selectedItem.kind) && (
        <DecisionRecordBar
          kind={selectedItem.kind}
          href={selectedItem.href}
          state={returnState}
          blocked={recordEvidenceBlocked}
          note={materialEvidenceBlocked && !materialHeadersPending && !sourceEvidenceFailed && !sourceEvidencePending
            ? <p role="status" className="text-control text-muted-foreground">{t('procurement:approvalRow.evidenceNotLoaded', 'Evidence has not loaded. Reload it before you decide.')}</p>
            : undefined}
        />
      )}
    </Card>
  );

  return (
    <ApprovalSearchProvider value={search}>
      {materialIds.length > 0 && (
        <MaterialHeadersLoader
          ids={materialIds}
          idsKey={materialIdsKey}
          onStateChange={setMaterialHeadersState}
        />
      )}
      {canShowInvoices && <InvoiceProjectNamesLoader onStateChange={setInvoiceProjectsState} />}
      {hasInvoiceLookups && <InvoiceLookupsLoader authorIds={invoiceAuthorIds} workOrderIds={invoiceWorkOrderIds} onStateChange={setInvoiceLookups} />}
      <ListPage
        forceFrame
        bodyInset={false}
        title={t('approvals.title', 'Approvals')}
        countLine={!allScopePending && decisionWaitingCount !== undefined ? [
          t('approvalInbox:countLine', { count: decisionWaitingCount, defaultValue: '{{count}} approvals waiting' }),
          ...(overdueCount > 0 ? [t('approvalInbox:group.overdueCount', { count: overdueCount, n: formatNumberWhole(overdueCount), defaultValue_one: '{{n}} overdue', defaultValue_other: '{{n}} overdue' })] : []),
        ].join(' · ') : undefined}
        searchConfig={{
          ariaLabel: t('approvalInbox:search.label', 'Search approvals'),
          placeholder: t('approvalInbox:search.placeholder', 'Search approvals…'),
          value: search,
          onChange: setSearch,
          inHeader: true,
        }}
        className="[&_[data-slot=card]_[data-slot=card]]:rounded-none [&_[data-slot=card]_[data-slot=card]]:border-0 [&_[data-slot=card]_[data-slot=card]]:shadow-none [&_[data-slot=card]_[data-slot=card]]:ring-0 [&_[data-slot=card]_[data-slot=card]]:px-0 [&_[data-slot=card]_[data-slot=card]>div:first-child]:px-0 [&_[data-slot=card]_[data-slot=card]_:is(p,li)]:px-0"
      >
        <div ref={panelRef as React.RefObject<HTMLDivElement>} className="min-w-0">
          {hasTabs && activeScope && (
            <div
              data-testid="approvals-scope-scroll"
              className="flex min-w-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2"
            >
              <ApprovalKindChips
                options={chipOptions}
                value={activeScope}
                onChange={selectScope}
                ariaLabel={t('approvals.scopeToggleLabel', 'Approvals scope')}
              />
            </div>
          )}

          <div className="min-w-0 px-3 pt-3">
            <DecisionOutcomeBanner outcome={outcome} action={openNextAction} onDismiss={() => setOutcome(null)} />
            {allCaughtUp && ownExpenseRows.length === 0 ? (
              <QueueSummary tone="empty" data-testid="approvals-caught-up">
                <div className="text-base font-semibold">
                  {t('approvalInbox:empty.title', 'Nothing waits for you')}
                </div>
                <p className="text-control text-muted-foreground">{t('approvalInbox:empty.sub', 'New requests that need your decision appear here.')}</p>
                <ErpScopeNote>
                  {t('approvals.caughtUp.sub', 'No {{kinds}} waiting in PMO. ERPNext documents are approved in ERPNext.', { kinds: caughtUpKinds })}
                </ErpScopeNote>
                {canApproveTimesheets && (correctionSheets?.length ?? 0) > 0 && (
                  <Link to={{ hash: '#approvals-history' }} replace className={buttonClasses('ghost', 'sm', 'text-primary-text')}>
                    {t('approvalInbox:openHistory', 'Open approved history')} ›
                  </Link>
                )}
              </QueueSummary>
            ) : (
              <>
              {allCaughtUp && (
                <QueueSummary tone="empty" data-testid="approvals-caught-up">
                  <div className="text-base font-semibold">{t('approvalInbox:empty.title', 'Nothing waits for you')}</div>
                </QueueSummary>
              )}
              <DecisionBarProvider target={decisionBarTarget} blocked={sourceEvidenceFailed || sourceEvidencePending}>
              <DecisionOutcomeCtx.Provider value={publishOutcome}>
              <div className="grid gap-6 lg:grid-cols-[minmax(0,430px)_minmax(0,1fr)] lg:items-start">
                <Card
                  variant="bare"
                  role="region"
                  aria-label={t('approvals.queueRegionLabel', 'Approvals queue')}
                  data-testid="approvals-queue-region"
                  className="min-w-0"
                >
                  {showWaitingError ? (
                    <div className="mb-4 space-y-2">
                      <KPITileError
                        testId="approvals-waiting-error"
                        tone="amber"
                        label={t('approvalInbox:waitingCountLabel', 'Waiting on your decision')}
                        sublabel={activeFailedSources.length > 0
                          ? `${t('approvals.queue.loadError', "Couldn't load {{queue}}", { queue: activeFailedSources.map((source) => source.label.toLowerCase()).join(', ') })}. ${t('approvals.queue.loadErrorSub', 'Try again to refresh this queue.')}`
                          : undefined}
                        onRetry={retryFailedWaiting}
                        retrying={retryingWaiting}
                      />
                      {eligibleCount > 0 && <DecisionSelectionHeader eligible={eligibleCount} selected={selectedCount} onSelectAll={selectAllBulk} running={procurementBulk.running || timesheetBulk.running} />}
                    </div>
                  ) : (
                    /* #2497: the queue header says what its figure counts, so the number is never a bare "2". */
                    <DecisionQueueHeader
                      count={!activeScope || activeScope === 'all'
                        ? (allScopePending || decisionWaitingCount === undefined ? undefined : decisionWaitingCount)
                        : (activeScopePending ? undefined : countFor(activeScope))}
                      eligible={eligibleCount}
                      selected={selectedCount}
                      onSelectAll={selectAllBulk}
                      showSort={filteredQueueItems.length > 1}
                      running={procurementBulk.running || timesheetBulk.running}
                    />
                  )}
                  {showBulkTimesheets && <TimesheetBulkConfirm controller={timesheetBulk} sheets={timesheetRows} />}
                  {showBulkProcurement && <ProcurementBulkConfirm controller={procurementConfirmController} procurements={procurementRows} />}
                  {timesheetBulk.failedIds.some((id) => timesheetBulk.effectiveSelected.has(id)) && <div role="alert" aria-label={t('timesheets:approvalQueue.bulkFailedLabel', 'These weeks could not be approved')} className="text-control text-destructive">
                    <p>{t('timesheets:approvalQueue.bulkFailedLead', 'These weeks could not be approved. They stay selected so you can retry.')}</p>
                    <ul>{timesheetRows.filter((row) => timesheetBulk.failedIds.includes(row.id) && timesheetBulk.effectiveSelected.has(row.id)).map((row) => <li key={row.id}>{row.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown')} · {formatWeekLabel(row.week_start_date, translate)}</li>)}</ul>
                  </div>}

                  {/* While the waiting-count tile is shown it carries the reason and the one retry, so the failed sources draw no second block. */}
                  {activeFailedSources.length > 0 && !showWaitingError && (
                    <div className="mb-3 space-y-2">
                      {activeFailedSources.map((source) => (
                        <ListState
                          key={source.id}
                          variant="error"
                          title={t('approvals.queue.loadError', "Couldn't load {{queue}}", {
                            queue: source.label.toLowerCase(),
                          })}
                          sub={t('approvals.queue.loadErrorSub', 'Try again to refresh this queue.')}
                          onRetry={source.onRetry}
                        />
                      ))}
                    </div>
                  )}

                  {visibleQueueItems.length === 0 && activeScopePending ? (
                    <ListState variant="loading" rows={3} framed="compact" />
                  ) : visibleQueueItems.length > 0 ? (
                    <div>
                      {queueRule && <DecisionKindRule id={kindRuleId} kind={queueRule} />}
                      <div className="mt-2 divide-y divide-border" data-testid="approvals-queue-list">
                        {queueGroups.map((group, groupIndex) => {
                          const open = group.urgency === null || (foldedByHand[group.urgency]
                            ?? (wide || groupIndex === 0 || group.items.some((item) => item.key === selectedKey)));
                          return (
                            <React.Fragment key={group.urgency ?? 'own'}>
                              <DecisionQueueGroupLine group={group} open={open} onToggle={() => toggleGroup(group, open)} />
                              {open && group.items.map((item) => (
                                <React.Fragment key={item.key}>
                                  <DecisionQueueRow
                                    item={item}
                                    selected={selectedKey === item.key}
                                    onSelect={() => pickItem(item.key)}
                                    emphasizeWait={group.urgency === 'overdue' && paginatedQueue.page === 1 && item === group.items[0]}
                                    bulk={timesheetBulk}
                                    procurementBulk={procurementBulk}
                                    ruleId={queueRule ? kindRuleId : undefined}
                                  />
                                  {!isLargeScreen && selectedKey === item.key && previewRegion}
                                </React.Fragment>
                              ))}
                            </React.Fragment>
                          );
                        })}
                      </div>
                      {activeScopePending && (
                        <div className="mt-2">
                          <ListState variant="loading" rows={1} framed="compact" />
                        </div>
                      )}
                      {!activeScopePending && (
                        <QueuePagination
                          page={paginatedQueue.page}
                          pageCount={paginatedQueue.pageCount}
                          from={paginatedQueue.from}
                          to={paginatedQueue.to}
                          total={paginatedQueue.total}
                          pageSize={pageSize}
                          defaultPageSize={DECISION_QUEUE_PAGE_SIZE}
                          onPageSizeChange={setPageSize}
                          onPageChange={(nextPage) => {
                            setPage(nextPage);
                            document.querySelector('[data-testid="approvals-queue-region"]')?.scrollIntoView?.({
                              behavior: scrollBehavior(),
                              block: 'start',
                            });
                          }}
                        />
                      )}
                    </div>
                  ) : activeFailedSources.length === 0 ? (
                    <ListState
                      variant="empty"
                      framed="compact"
                      title={t('approvalInbox:queue.noMatch', 'No approvals match')}
                      sub={!search.trim()
                        ? t('approvalInbox:queue.emptyScope', 'No items waiting in this kind.')
                        : !activeScope || activeScope === 'all'
                          ? t('approvalInbox:queue.noMatchSearch', 'Search “{{search}}”.', { search: search.trim() })
                          : t('approvalInbox:queue.noMatchSearchKind', 'Search “{{search}}” with the kind “{{kind}}”.', { search: search.trim(), kind: scopeLabels[activeScope] })}
                      action={{ label: t('approvalInbox:queue.clearFilters', 'Clear filters'), onClick: clearFilters }}
                      actionVariant="outline"
                    />
                  ) : null}
                  {selectedCount > 0 && (
                    <div data-testid="approvals-bulk-bar" className="sticky bottom-0 z-20 -mx-px border-t border-border bg-background px-2 py-3 max-lg:bottom-[var(--phone-nav-height)]">
                      <DecisionBulkBar count={selectedCount} amounts={bulkAmounts} hours={bulkHours} onApprove={startBulk} onClear={clearBulk} running={procurementBulk.running || timesheetBulk.running} />
                    </div>
                  )}
                </Card>

                {isLargeScreen && previewRegion}
                <DecisionBarFrame
                  visible={Boolean(selectedItem) && selectedCount === 0}
                  rowKey={selectedItem?.key}
                  title={selectedItem?.title ?? null}
                  evidenceFailed={sourceEvidenceFailed}
                  bulk={null}
                  targetRef={setDecisionBarTarget}
                />
              </div>
              </DecisionOutcomeCtx.Provider>
              </DecisionBarProvider>
              </>
            )}

            {/* E06-REQ-20: the four non-decision sections stay below the queue with all gates and actions intact. */}
            <div className="mt-5 pb-3 empty:hidden">
              {canApproveTimesheets && (
                <ReopenableApprovedSection
                  hasPending={
                    decisionEntries.length > 0 ||
                    procPending ||
                    tsPending ||
                    (canApproveExpenses && expenseQuery.isPending) ||
                    invoices.isPending
                  }
                />
              )}
              {hasTimesheetRole && <PushAttentionSection />}
              {hasTimesheetRole && <EmployeeLinkConfirmSection />}
              <MedicalReleaseSection />
            </div>
          </div>
        </div>
      </ListPage>
    </ApprovalSearchProvider>
  );
};

/**
 * The empty queue's sentence about ERPNext is for an organisation that has an accounting connection.
 * While that is unknown it stays. It reads the connection only here, so the rest of the page needs no extra read.
 */
const ErpScopeNote: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ownership = useExternalDomainOwnership();
  if (ownership.data && ownership.data.length === 0) return null;
  return <p className="max-w-[60ch] text-control text-muted-foreground">{children}</p>;
};

/** N7: every list below reads its rows from one shared `approvals_inbox()` request (see `useApprovalsInbox`). */
const ApprovalsPage: React.FC = () => (
  <ApprovalsInboxProvider>
    <ApprovalsPageBody />
  </ApprovalsInboxProvider>
);

export default ApprovalsPage;
