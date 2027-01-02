import { listCountText } from '@/src/lib/ui/listCount';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { usePurchaseCaseRead } from '@/src/hooks/usePurchaseCaseRead';
import { useScopedPurchaseList } from '@/src/hooks/useScopedPurchaseList';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { FigureScope, FigureHiddenLine } from '@/src/components/blocks/figures';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { useOpenParam } from '@/src/hooks/useOpenParam';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { useListStateCopy } from '@/src/components/blocks/useListStateCopy';
import { ListFilterChips, type ListFilterDef } from './lists/ListFilterChips';
import { RequestPaymentAction } from './payment-requests/slots/RequestPaymentAction';
import { useUpdateQuery } from '@/src/hooks/useUrlFilters';
import { ExportButton } from '@/src/components/export';
import type { ImportWizardProps } from '@/src/components/import/ImportWizard';
import { makeRefLookup } from '@/src/lib/import/refLookup';

// The bulk-import field map loads when someone starts an import, not with the list (#3526).
type MakeProcurementImportDescriptor = typeof import('@/src/lib/import/procurementDescriptor').makeProcurementImportDescriptor;
import { useProjectOptions, useVendorOptions } from '@/src/hooks/useFkOptions';
import { useProcurementStatusName } from '@/src/components/procurement/useProcurementStatusName';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { isDeliveryRole, listsOwnProjectsOnly } from '@/src/auth/policy';
import { useProcurements, useProjectProcurements } from '@/src/hooks/useProcurements';
import { procurementsKey } from '@/src/hooks/approvalsQueryKeys';
import { canShowProcurementHeadline, orphanTabRoles, procurementHeadlineKey } from '@/src/lib/procurement/procurementHeadline';
import { useErpOrphans, useErpPurchases } from '@/src/hooks/useErpPurchases';
import { withLinkedDocuments } from '@/src/lib/procurement/procurementMoney';
import { useProjects } from '@/src/hooks/useProjects';
import { safeTrack, trackJobStarted, trackProcurementDetailOpened, trackFilterApplied, trackEmptyStateSeen } from '@/src/lib/analytics';
import { useProcurementListScope } from '@/src/hooks/useProcurementListScope';
import { ProcurementBlock } from '@/src/components/procurement';
import { ProcurementKpiRow, type ProcurementTab } from './procurement/list/ProcurementKpiRow';
import { ListFigureBand, ListFigureBandComposition } from '@/src/components/templates/ListFigureBand';
import { procurementFilterDefs, procurementExportColumns } from './procurement/list/procurementListConfig';
import { formatDay, formatMoneyLines } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { NewProcurementInput } from '@/src/lib/db/procurementCrud';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import ProcurementBoard from '../components/ProcurementBoard';
import { readProcurementView, writeProcurementView } from '@/src/hooks/useProcurementView';
import type { ProcurementView } from '@/src/hooks/useProcurementView';
import { useListWorkingSet, useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { useListReturn } from '@/src/hooks/useListReturn';
import { ErpOrphansSection } from './procurement/ErpOrphansSection';
import { needsYou, type NeedsYouResult } from './procurement/blocks/needsYou';
import type { StageKey } from '@/src/lib/procurement/stage';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { groupKeyForStatus, groupProcurements, matchesSearch, matchesStage, orphanTotals, shownAmount, totalsByCurrency, type CurrencyTotal, type ProcurementListRole } from '@/src/lib/procurement/listModel';
import { ProcurementGroupedView } from './procurement/list/ProcurementGroupedView';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { GroupHeader } from '@/src/components/blocks/GroupHeader';
import type { Tone } from '@/src/components/blocks/tone';

import { type Column } from '@/src/components/templates/table';
const ImportWizard = lazyWithPreload<React.ComponentType<ImportWizardProps<NewProcurementInput>>>(() => import('@/src/components/import/ImportWizard').then((module) => ({ default: module.ImportWizard })));
const ProcurementCycleImportWizard = lazyWithPreload(() => import('@/src/components/import/procurementCycle/ProcurementCycleImportWizard').then((module) => ({ default: module.ProcurementCycleImportWizard })));
type StatusFilter = 'All' | 'Needs approval' | 'Open' | 'Ordered' | 'Vendor Invoiced' | 'Paid';
type ProcurementRouteView = ProcurementView | 'grouped';

const OPEN_STATUSES = new Set<string>(['Draft', 'Requested', 'Approved', 'Vendor Quoted', 'Quote Selected']);
const ORDERED_STATUSES = new Set<string>(['Ordered', 'Received', 'Vendor Invoiced']);
const STATUS_FILTERS: StatusFilter[] = ['All', 'Needs approval', 'Open', 'Ordered', 'Vendor Invoiced', 'Paid'];
const APPROVAL_ROLES = new Set(['Admin', 'Executive', 'Project Manager', 'Finance']);
const STAGE_KEYS: StageKey[] = ['request', 'order', 'receive', 'pay'];

function matchesFilter(status: string, filter: StatusFilter): boolean {
  switch (filter) {
    case 'Needs approval': return status === 'Requested';
    case 'Open': return OPEN_STATUSES.has(status);
    case 'Ordered': return ORDERED_STATUSES.has(status);
    case 'Vendor Invoiced': return status === 'Vendor Invoiced';
    case 'Paid': return status === 'Paid';
    default: return true;
  }
}

function matchesWorkingSetStatus(status: string, workingSet: { status: string; statusMode: 'exact' | 'group' }): boolean {
  if (workingSet.statusMode === 'exact') return status === workingSet.status;
  return matchesFilter(status, workingSet.status as StatusFilter);
}

const UNCATEGORIZED = 'none';
function matchesCategory(row: ProcurementWithRefs, category: string): boolean {
  if (!category) return true;
  return category === UNCATEGORIZED ? !row.budget_category : row.budget_category === category;
}

function stageFromSearch(search: string): StageKey | null {
  const value = new URLSearchParams(search).get('stage');
  return STAGE_KEYS.includes(value as StageKey) ? value as StageKey : null;
}

function tabFromSearch(search: string, canSeeOrphans: boolean): ProcurementTab {
  const params = new URLSearchParams(search);
  const requested = params.get('tab');
  if (requested === 'all') return 'all';
  if (requested === 'needs-you') return 'needs-you';
  if (requested === 'orphans' && canSeeOrphans) return 'orphans';
  // A status/stage dashboard drill must stay visible in All even when a separate queue has work.
  if (requested === null && (params.has('status') || params.has('stage'))) return 'all';
  return 'all';
}

function routeViewFromSearch(search: string, fallback: ProcurementView): ProcurementRouteView {
  const value = new URLSearchParams(search).get('view');
  return value === 'table' || value === 'board' || value === 'grouped' ? value : fallback;
}

function reasonCopy(result: NeedsYouResult, t: (key: string, options?: Record<string, unknown>) => string): string {
  const days = Math.max(0, Math.floor((Date.now() - result.since.getTime()) / 86_400_000));
  const age = days === 1
    ? t('age.oneDay', { defaultValue: '1 day' })
    : t('age.days', { count: days, defaultValue: '{{count}} days' });
  if (result.reason === 'approve') return t('needsYou.approve', { age, defaultValue: 'Waiting for your approval · {{age}}' });
  if (result.reason === 'pay') return t('needsYou.pay', { age, defaultValue: 'Unpaid · {{age}} outstanding' });
  const orderedDate = formatDay(result.since);
  return t('needsYou.receive', { date: orderedDate, age, defaultValue: 'Waiting for receipt · ordered {{date}} · {{age}}' });
}

/** A tab's money: the home-currency amount first, any other currency after it ("$2.1M + EUR 5.3K"); empty when nothing is recorded. */
function tabMoney(totals: readonly CurrencyTotal[], home: string): string {
  const known = totals.flatMap((total) => {
    const amount = shownAmount(total);
    return amount === null || amount === 0 ? [] : [{ currency: total.currency, amount }];
  });
  return known.length === 0 ? '' : formatMoneyLines(known, home, 'tile').lines.join(' ');
}

function distinctOptions<T extends string>(entries: Array<{ value: T | null; label: string | null | undefined }>) {
  const options = new Map<T, string>();
  for (const entry of entries) {
    if (entry.value && entry.label) options.set(entry.value, entry.label);
  }
  return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

const requestPaymentAction = (row: ProcurementWithRefs) => (
  <RequestPaymentAction procurementId={row.id} projectId={row.project_id} status={row.status} placement="quick-view" />
);

export interface ProcurementPageProps {
  /** A project's own procurements (#3283): the project tab renders this same list, fixed to one project. */
  projectId?: string;
  projectName?: string;
  embedded?: boolean;
  /**
   * Draw the three figure cards above the list. Off by default: with the stage band (Request, Order, Receive, Pay)
   * on the page too, seven tiles are crowded, so the owner picks one. `?cards=1` turns it on for a look.
   */
  figureCards?: boolean;
  onCountChange?: (count: number | null) => void;
}

/** Offered after people had stored a column choice: hidden for them until they turn it on. */
const ADDED_COLUMNS = ['category'] as const;

type ProcurementGroupBy = 'next' | 'status' | 'category' | 'owner';

// The next-step groups, in the order a reader works them: what waits on a decision first, what is done last.
const NEXT_GROUPS: ReadonlyArray<{ key: ReturnType<typeof groupKeyForStatus>; labelKey: string; hintKey: string; tone: Tone; fallback: string; hintFallback: string }> = [
  { key: 'needs-approval', labelKey: 'group.needsApproval', hintKey: 'group.needsApprovalHint', tone: 'warning', fallback: 'Needs approval', hintFallback: 'Approve or return each request' },
  { key: 'in-progress', labelKey: 'group.inProgress', hintKey: 'group.inProgressHint', tone: 'info', fallback: 'In progress', hintFallback: 'Quotes, orders and deliveries under way' },
  { key: 'invoiced', labelKey: 'group.invoiced', hintKey: 'group.invoicedHint', tone: 'warning', fallback: 'Invoiced, not paid', hintFallback: 'Supplier invoice received, payment due' },
  { key: 'done', labelKey: 'group.done', hintKey: 'group.doneHint', tone: 'positive', fallback: 'Done', hintFallback: 'Paid, returned or cancelled' },
];

export const ProcurementPage: React.FC<ProcurementPageProps> = ({ projectId: fixedProjectId, projectName, embedded = false, figureCards: showFigureCards = false, onCountChange }) => {
  const { t } = useTranslation('procurementList');
  const { t: tProcurement } = useTranslation('procurement');
  const copy = useListStateCopy();
  const navigate = useNavigate();
  const location = useLocation();
  const statusLabel = useProcurementStatusName();
  const home = useOrgCurrency();
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const userId = currentUser?.id;
  const may = usePermission();

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.get('create') === '1') {
      query.delete('create');
      if (fixedProjectId) query.set('project', fixedProjectId);
      navigate(`/procurement/new${query.size ? `?${query}` : ''}`, { replace: true });
    }
  }, [fixedProjectId, location.search, navigate]);

  const isEngineer = isDeliveryRole(realRole);
  // The read policy already limits an equipment officer to their own requests and rental purchases, so the list shows what it returned.
  const readsRentals = isEngineer && currentUser?.built_in_role === 'equipment_officer';
  const ownRequestsOnly = isEngineer && !readsRentals;
  const isProjectManager = realRole === 'Project Manager';
  // Every Project Manager-level role but the Operational Manager lists its own projects' procurement (2911).
  const ownProjectsOnly = listsOwnProjectsOnly(realRole, useBuiltInRoleKey());
  // The two job-role answers narrow an Engineer's or an own-projects role's rows; every other role sees the whole list either way.
  const scopedPurchaseRead = !fixedProjectId && isProjectManager;
  const legacyMayOrder = useMayOrderPurchases(!scopedPurchaseRead && (isEngineer || ownProjectsOnly));
  const legacyMayReadAllCases = usePurchaseCaseRead(!scopedPurchaseRead && (isEngineer || ownProjectsOnly));
  const canSeeOrphans = !fixedProjectId && realRole != null && orphanTabRoles.has(realRole);
  // A Project Manager reads the certificates of the projects they manage (the list is RLS-scoped).
  const canSeeCertificates = !fixedProjectId && !isEngineer && (isProjectManager || may('view', 'subcontractCertificate'));
  const canApprove = realRole != null && APPROVAL_ROLES.has(realRole);
  const canCreate = may('create', 'procurement');
  const canViewOrphans = canSeeOrphans && may('view', 'procurement');
  const tab = tabFromSearch(location.search, canSeeOrphans);
  const afterFirstData = useAfterFirstData();
  const loadProcurements = tab !== 'orphans' || afterFirstData;

  // Show the exact unfiltered header first; the complete list and its accounting documents still load after it paints.
  const queryClient = useQueryClient();
  const orgId = currentUser?.org_id;
  const cachedList = queryClient.getQueryState(procurementsKey(orgId, true, true));
  const [fullListStarted, setFullListStarted] = useState(false);
  const stageHeadline = !fixedProjectId && !embedded && canShowProcurementHeadline(realRole, location.search)
    && (fullListStarted || (cachedList?.data === undefined && cachedList?.fetchStatus !== 'fetching'));
  const headline = useQuery({
    queryKey: procurementHeadlineKey(orgId),
    queryFn: ({ signal }) => import('@/src/lib/db/procurements').then(({ getProcurementHeadline }) => getProcurementHeadline(undefined, signal)),
    enabled: Boolean(orgId) && stageHeadline,
    retry: false,
  });
  useEffect(() => {
    if (!stageHeadline || fullListStarted) return;
    if (headline.isError) { setFullListStarted(true); return; }
    if (!headline.isSuccess) return;
    let second: number | undefined;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setFullListStarted(true)); });
    return () => { cancelAnimationFrame(first); if (second !== undefined) cancelAnimationFrame(second); };
  }, [stageHeadline, fullListStarted, headline.isError, headline.isSuccess]);

  // A project's own list reads that project's procurements only and is not narrowed by the own-projects scope (PERF-1129).
  const listScope = useProcurementListScope(!fixedProjectId && ownProjectsOnly && !scopedPurchaseRead);
  const { workingSet, setWorkingSet } = useListWorkingSet('procurement', { sessionView: readProcurementView() });
  const currentView = routeViewFromSearch(location.search, workingSet.view);
  const partialParams = new URLSearchParams(location.search);
  const unfilteredList = tab === 'all' && workingSet.status === 'All' && ['q', 'project', 'supplier', 'raisedBy', 'category', 'status', 'stage', 'next'].every((key) => !partialParams.get(key));
  const [moreOpen, setMoreOpen] = useState(false);
  const requestedPage = Math.max(1, Math.floor(Number(partialParams.get('page'))) || 1);
  // The table's stage figures need the whole scope after first paint. Navigation can start earlier.
  const wholeSet = currentView !== 'table' || !unfilteredList || moreOpen || afterFirstData;
  const scopedQuery = useScopedPurchaseList(scopedPurchaseRead && loadProcurements, requestedPage, wholeSet);
  const mayOrder = scopedPurchaseRead ? scopedQuery.first?.mayOrder === true : legacyMayOrder;
  const mayReadAllCases = scopedPurchaseRead ? scopedQuery.first?.mayReadAllCases === true : legacyMayReadAllCases;
  const companyQuery = useProcurements({ withRefs: true, withSharedDetails: true, scopeUserId: listScope.scopeUserId, enabled: !fixedProjectId && !scopedPurchaseRead && listScope.ready && loadProcurements && (!stageHeadline || fullListStarted) });
  const projectProcurementsQuery = useProjectProcurements(fixedProjectId, { openCommitments: false });
  const { data, isPending, isError, refetch } = fixedProjectId ? projectProcurementsQuery : scopedPurchaseRead ? scopedQuery : companyQuery;
  // The import wizards' project and supplier lists are read when the More menu (their only entry) first opens.
  const [referencesWanted, setReferencesWanted] = useState(false);
  const projectQuery = useProjectOptions({ enabled: referencesWanted });
  const supplierQuery = useVendorOptions({ enabled: referencesWanted });
  const [importRefs, setImportRefs] = useState<{ projects: { id: string; name: string }[]; suppliers: { id: string; name: string }[] }>({ projects: [], suppliers: [] });
  const [importKind, setImportKind] = useState<'bulk' | 'cycle' | null>(null);
  const [refreshingRefs, setRefreshingRefs] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const refreshLock = useRef(false);
  const toRefs = (options: { value: string; label: string }[]) => options.map((option) => ({ id: option.value, name: option.label }));
  const sameRefs = (a: { id: string; name: string }[], b: { id: string; name: string }[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.name === b[i].name);
  // Keep mounted wizards responsive to subsequent query refreshes as well as the opening refresh.
  // The updater BAILS OUT (returns prev) only when the mapped id+name pairs are unchanged: a query
  // refresh hands back a fresh array identity even when the options are identical, and mirroring
  // that identity into state on every render would re-render → new identity → effect → setState
  // forever. A RENAME with stable ids must flow through, so names are compared too — an open
  // wizard's ref lookup would otherwise keep resolving the old name.
  useEffect(() => { if (projectQuery.data) setImportRefs((prev) => { const next = toRefs(projectQuery.data); return sameRefs(prev.projects, next) ? prev : { ...prev, projects: next }; }); }, [projectQuery.data]);
  useEffect(() => { if (supplierQuery.data) setImportRefs((prev) => { const next = toRefs(supplierQuery.data); return sameRefs(prev.suppliers, next) ? prev : { ...prev, suppliers: next }; }); }, [supplierQuery.data]);
  const referencesPending = projectQuery.isPending || supplierQuery.isPending || refreshingRefs;
  const referencesError = refreshError || projectQuery.isError || supplierQuery.isError || projectQuery.data === undefined || supplierQuery.data === undefined;
  const refreshReferences = async () => {
    if (refreshLock.current) return null;
    refreshLock.current = true;
    setRefreshingRefs(true);
    try {
      const [projects, suppliers] = await Promise.all([projectQuery.refetch(), supplierQuery.refetch()]);
      if (projects.isError || projects.error || suppliers.isError || suppliers.error || !projects.data || !suppliers.data) throw new Error('Reference refresh failed');
      const fresh = { projects: toRefs(projects.data), suppliers: toRefs(suppliers.data) };
      setImportRefs(fresh);
      setRefreshError(false);
      return fresh;
    } catch {
      setRefreshError(true);
      return null;
    } finally {
      refreshLock.current = false;
      setRefreshingRefs(false);
    }
  };
  const [makeImportDescriptor, setMakeImportDescriptor] = useState<MakeProcurementImportDescriptor | null>(null);
  const beginImport = async (kind: 'bulk' | 'cycle') => {
    if (await refreshReferences()) {
      if (kind === 'bulk' && !makeImportDescriptor) {
        const module = await import('@/src/lib/import/procurementDescriptor');
        setMakeImportDescriptor(() => module.makeProcurementImportDescriptor);
      }
      setMoreOpen(false);
      setImportKind(kind);
    }
  };
  const importProjects = useMemo(() => fixedProjectId
    ? [{ id: fixedProjectId, name: projectName ?? importRefs.projects.find((project) => project.id === fixedProjectId)?.name ?? fixedProjectId }]
    : importRefs.projects, [fixedProjectId, importRefs.projects, projectName]);
  const importDescriptor = useMemo(() => {
    if (!makeImportDescriptor) return null;
    const descriptor = makeImportDescriptor(importProjects, importRefs.suppliers, userId ?? '');
    if (!fixedProjectId) return descriptor;
    return {
      ...descriptor,
      fields: descriptor.fields.filter((field) => field.key !== 'projectId'),
      toInput: (cells: Record<string, string>) => ({ ...descriptor.toInput(cells), projectId: fixedProjectId }),
    };
  }, [fixedProjectId, importProjects, importRefs.suppliers, makeImportDescriptor, userId]);
  const cycleProjectLookup = useMemo(() => makeRefLookup(importProjects, 'Project', true), [importProjects]);
  const cycleSupplierLookup = useMemo(() => makeRefLookup(importRefs.suppliers, 'Supplier'), [importRefs.suppliers]);

  const urlFilters = useUrlFilters(['q', 'project', 'supplier', 'raisedBy', 'category', 'status', 'stage', 'groupBy', 'next']);
  // Live-address writer (1201): tab / view / stage changes must compose onto whatever the router
  // has committed — a row click's `?open=` in particular — not onto this render's captured copy.
  const updateQuery = useUpdateQuery();
  const search = urlFilters.values.q;
  // The typed text stays local and reaches the address after a pause, so the list is filtered once for the word, not once for each letter.
  const [typedSearch, setTypedSearch] = useUrlSearchInput(search, (q) => updateQuery({ q }));
  useListReturn({ list: 'procurement', contentReady: !isPending && !isError });

  // L12: unpaid totals read each procurement's linked accounting documents, as the record does (Engineers see no money).
  // Older cached rows have no embedded document list. Never treat missing evidence as zero.
  const includesDocuments = scopedPurchaseRead && (data ?? scopedQuery.loaded ?? scopedQuery.first?.rows ?? []).every(row => Array.isArray(row.linkedPurchaseDocuments));
  // A project's list shows nothing until it has them, so there they start with the rows.
  const legacyDocuments = useErpPurchases(fixedProjectId, { enabled: !includesDocuments && !isEngineer && (Boolean(fixedProjectId) || afterFirstData) });
  const scopedDocuments = useMemo(() => data?.flatMap(row => row.linkedPurchaseDocuments ?? []), [data]);
  const linkedDocuments = includesDocuments ? { data: scopedDocuments, isPending: false, isError: false, refetch } : legacyDocuments;
  const all = useMemo(() => {
    const rows = withLinkedDocuments(data, linkedDocuments.data) ?? [];
    const visible = mayOrder || mayReadAllCases ? rows
      : readsRentals ? rows
      : isEngineer ? (userId ? rows.filter((row) => row.requested_by_id === userId) : [])
        // A PM sees projects they manage plus every request they raised themselves (incl. overhead).
        : ownProjectsOnly ? (userId ? rows.filter((row) => row.requested_by_id === userId || row.project?.project_manager_id === userId) : [])
          : rows;
    return visible.filter((row) => !fixedProjectId || row.project_id === fixedProjectId);
  }, [data, linkedDocuments.data, fixedProjectId, isEngineer, readsRentals, ownProjectsOnly, userId, mayOrder, mayReadAllCases]);

  const needsYouRows = useMemo(() => all.flatMap((row) => {
    const result = needsYou(row, { role: realRole, userId });
    return result ? [{ row, result }] : [];
  }).sort((a, b) => a.result.since.getTime() - b.result.since.getTime()), [all, realRole, userId]);
  const needsById = useMemo(() => new Map(needsYouRows.map((item) => [item.row.id, item])), [needsYouRows]);
  const needsYouReasons = useMemo(() => new Map(needsYouRows.map(({ row, result }) => [
    row.id,
    { result: result.reason, text: reasonCopy(result, t) },
  ])), [needsYouRows, t]);

  const selectedStage = stageFromSearch(location.search);
  const selectedStageLabel = selectedStage === null ? null : (() => {
    switch (selectedStage) {
      case 'request': return t('stage.request', 'Request');
      case 'order': return t('stage.order', 'Order');
      case 'receive': return t('stage.receive', 'Receive');
      case 'pay': return t('stage.pay', 'Pay');
    }
  })();
  const projectId = fixedProjectId ?? urlFilters.values.project;
  const supplierId = urlFilters.values.supplier;
  const raisedById = urlFilters.values.raisedBy;
  const categoryValue = urlFilters.values.category;
  const nextValue = urlFilters.values.next;
  const scopedIds = useMemo(() => new Set(all.map((row) => row.id)), [all]);
  const rowFilter = useCallback((row: ProcurementWithRefs) => {
    return scopedIds.has(row.id)
      && (tab !== 'needs-you' || needsById.has(row.id))
      && matchesWorkingSetStatus(row.status, workingSet)
      && matchesSearch(row, search)
      && (!projectId || row.project_id === projectId)
      && (!supplierId || row.vendor_id === supplierId)
      && (!raisedById || row.requested_by_id === raisedById)
      && matchesCategory(row, categoryValue)
      && matchesStage(row, selectedStage)
      && (!nextValue || groupKeyForStatus(row.status) === nextValue);
  }, [nextValue, categoryValue, needsById, projectId, raisedById, scopedIds, search, selectedStage, supplierId, tab, workingSet]);
  const needsYouOrder = useCallback((a: ProcurementWithRefs, b: ProcurementWithRefs) =>
    (needsById.get(a.id)?.result.since.getTime() ?? 0) - (needsById.get(b.id)?.result.since.getTime() ?? 0),
  [needsById]);

  const setTab = useCallback((next: ProcurementTab) => updateQuery({ tab: next }), [updateQuery]);
  const onViewChange = useCallback((next: ProcurementRouteView) => {
    if (next === 'grouped') {
      updateQuery({ view: next });
      return;
    }
    writeProcurementView(next);
    setWorkingSet((current) => ({ ...current, view: next }));
  }, [setWorkingSet, updateQuery]);

  // Memoised: `filtered` is a dependency of the export button and the memoised list block, and an
  // inline `needsYouRows.map(...)` here gave it a fresh identity on every render — so every query
  // settle re-filtered and re-sorted the whole list for nothing.
  const tabRows = useMemo(() => (tab === 'needs-you' ? needsYouRows.map(({ row }) => row) : all), [all, needsYouRows, tab]);
  const filtered = useMemo(() => {
    return tabRows
      .filter((row) => matchesWorkingSetStatus(row.status, workingSet))
      .filter((row) => matchesSearch(row, search))
      .filter((row) => !projectId || row.project_id === projectId)
      .filter((row) => !supplierId || row.vendor_id === supplierId)
      .filter((row) => !raisedById || row.requested_by_id === raisedById)
      .filter((row) => matchesCategory(row, categoryValue))
      .filter((row) => matchesStage(row, selectedStage))
      .filter((row) => !nextValue || groupKeyForStatus(row.status) === nextValue)
      .sort((a, b) => tab === 'needs-you'
        ? (needsById.get(a.id)?.result.since.getTime() ?? 0) - (needsById.get(b.id)?.result.since.getTime() ?? 0)
        : new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [nextValue, categoryValue, needsById, projectId, raisedById, search, selectedStage, supplierId, tab, tabRows, workingSet]);

  const rawGroupBy = urlFilters.values.groupBy;
  // The Needs you view is read oldest first, so it groups only when asked to.
  const defaultGroup: ProcurementGroupBy | 'none' = tab === 'needs-you' ? 'none' : 'next';
  const groupByValue: ProcurementGroupBy | 'none' = fixedProjectId
    ? (['status', 'category', 'owner'].includes(rawGroupBy) ? rawGroupBy as ProcurementGroupBy : 'none')
    : rawGroupBy === 'none' ? 'none' : (['status', 'category', 'owner', 'next'].includes(rawGroupBy) ? rawGroupBy as ProcurementGroupBy : defaultGroup);
  const nextGroupLabel = useCallback((key: ReturnType<typeof groupKeyForStatus>) => {
    const group = NEXT_GROUPS.find((item) => item.key === key) ?? NEXT_GROUPS[1];
    return t(group.labelKey, group.fallback);
  }, [t]);
  const procurementGroupLabel = useCallback((row: ProcurementWithRefs) => {
    if (groupByValue === 'next') return nextGroupLabel(groupKeyForStatus(row.status));
    if (groupByValue === 'status') return statusLabel(row.status as ProcurementStatus);
    if (groupByValue === 'category') return row.budget_category
      ? budgetCategoryLabel(row.budget_category, tProcurement)
      : tProcurement('projectDetail.procurement.uncategorized', 'Uncategorized');
    if (groupByValue === 'owner') return row.requested_by?.full_name
      ?? tProcurement('projectDetail.procurement.unassigned', 'Unassigned');
    return '';
  }, [groupByValue, nextGroupLabel, statusLabel, tProcurement]);
  const procurementGroupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (groupByValue !== 'none') {
      for (const row of filtered) {
        const label = procurementGroupLabel(row);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    return counts;
  }, [filtered, groupByValue, procurementGroupLabel]);
  const procurementGroupOrder = useMemo(() => (groupByValue === 'next'
    ? NEXT_GROUPS.map((group) => t(group.labelKey, group.fallback)).filter((label) => procurementGroupCounts.has(label))
    : [...procurementGroupCounts.keys()].sort((a, b) => a.localeCompare(b))), [groupByValue, procurementGroupCounts, t]);
  const groupTotal = useCallback((_label: string, rows: ProcurementWithRefs[]) => {
    const money = tabMoney(totalsByCurrency(rows, realRole as ProcurementListRole, 'most-real'), home);
    return money ? <span className="text-control font-medium tabular-nums text-foreground">{money}</span> : null;
  }, [home, realRole]);
  const groupHeading = useCallback((label: string) => {
    const meta = groupByValue === 'next' ? NEXT_GROUPS.find((group) => t(group.labelKey, group.fallback) === label) : undefined;
    return <GroupHeader label={label} tone={meta?.tone} hint={meta ? t(meta.hintKey, meta.hintFallback) : undefined} count={procurementGroupCounts.get(label) ?? 0} />;
  }, [groupByValue, procurementGroupCounts, t]);

  // #2054: a Board card and a Grouped row open the drawer the table rows open, over the list. Back closes it.
  const [openId, setOpenId] = useOpenParam();
  const onOpenCard = useCallback((row: ProcurementWithRefs) => {
    trackProcurementDetailOpened('/procurement/:procurementId', 'card');
    setOpenId(row.id);
  }, [setOpenId]);

  // The list itself renders through ProcurementBlock (which owns the table's columns); this module owns the
  // page's description of the collection — the export's columns, the chips' fields and the view switch.
  const maySeePrices = useMaySeePrices();
  const exportColumns = useMemo(
    () => procurementExportColumns(t, statusLabel, maySeePrices),
    [t, statusLabel, maySeePrices],
  );

  const projectFilters = useMemo(() => distinctOptions(all.map((row) => ({ value: row.project_id, label: row.project ? projectDisplayName(row.project) : null }))), [all]);
  const supplierFilters = useMemo(() => distinctOptions(all.map((row) => ({ value: row.vendor_id, label: row.vendor?.name }))), [all]);
  const raisedByFilters = useMemo(() => distinctOptions(all.map((row) => ({ value: row.requested_by_id, label: row.requested_by?.full_name }))), [all]);
  const statusOptions: Array<{ value: string; label: string }> = useMemo(() => {
    const options = STATUS_FILTERS
      .filter((filter) => filter !== 'Needs approval' || canApprove)
      .map((filter) => ({
        value: filter === 'Ordered' ? 'group:Ordered' : filter,
        label: t(`statusFilter.${filter === 'Vendor Invoiced' ? 'supplierInvoiced' : filter === 'Needs approval' ? 'needsApproval' : filter.toLowerCase()}`, filter === 'Vendor Invoiced' ? 'Supplier invoiced' : filter),
      }));
    const selected = workingSet.statusMode === 'exact'
      ? `exact:${workingSet.status}`
      : workingSet.status === 'Ordered' ? 'group:Ordered' : workingSet.status;
    // A working set restored from the session can name a status no longer offered (e.g. Needs approval for a
    // role that lost approval rights); it still has to show as the selected option, so it is appended once.
    if (workingSet.statusMode === 'exact' && !options.some(({ value }) => value === selected)) {
      options.push({ value: selected, label: statusLabel(workingSet.status as ProcurementStatus) });
    }
    return options;
  }, [canApprove, statusLabel, t, workingSet.status, workingSet.statusMode]);
  const statusValue = workingSet.statusMode === 'exact'
    ? `exact:${workingSet.status}`
    : workingSet.status === 'Ordered' ? 'group:Ordered' : workingSet.status === 'All' ? '' : workingSet.status;
  const clearFilters = useCallback(() => {
    setTypedSearch('');
    urlFilters.clear();
  }, [setTypedSearch, urlFilters]);
  const changeStatusFilter = useCallback((value: string) => {
    const status = value.startsWith('exact:') ? value.slice('exact:'.length) : value;
    urlFilters.setFilter('status', status === 'All' || !status ? '' : status);
    trackFilterApplied('status', statusOptions.length, 'procurement');
  }, [statusOptions.length, urlFilters]);

  // A category filter only once some purchase carries a category: a picker whose every row says "Uncategorized" is noise.
  const categoryFilters = useMemo(() => {
    const named = distinctOptions(all.map((row) => ({ value: row.budget_category, label: row.budget_category ? budgetCategoryLabel(row.budget_category, tProcurement) : null })));
    if (named.length === 0) return [];
    return all.some((row) => !row.budget_category)
      ? [{ value: UNCATEGORIZED, label: tProcurement('projectDetail.procurement.uncategorized', 'Uncategorized') }, ...named]
      : named;
  }, [all, tProcurement]);
  const stageDef = useMemo<ListFilterDef>(() => ({
    key: 'stage', label: t('filter.stage', 'Stage'), kind: 'select',
    options: [
      { value: 'request', label: t('stage.request', 'Request') }, { value: 'order', label: t('stage.order', 'Order') },
      { value: 'receive', label: t('stage.receive', 'Receive') }, { value: 'pay', label: t('stage.pay', 'Pay') },
    ],
  }), [t]);
  const nextDef = useMemo<ListFilterDef>(() => ({
    key: 'next', label: t('view.groupNext', 'Next step'), kind: 'select',
    options: NEXT_GROUPS.map((group) => ({ value: group.key, label: t(group.labelKey, group.fallback) })),
  }), [t]);
  const filterDefs = useMemo<ListFilterDef[]>(() => [...procurementFilterDefs({
    t, tProcurement, statusOptions: statusOptions.filter((option) => option.value !== 'All'),
    projectOptions: projectFilters, supplierOptions: supplierFilters, raisedByOptions: raisedByFilters,
    categoryOptions: categoryFilters,
  }).filter((def) => !(fixedProjectId && def.key === 'project')), stageDef, nextDef], [nextDef, stageDef, categoryFilters, fixedProjectId, projectFilters, raisedByFilters, statusOptions, supplierFilters, t, tProcurement]);
  const procurementGroupOptions = useMemo(() => [
    ...(fixedProjectId ? [] : [{ value: 'next', label: t('view.groupNext', 'Next step') }]),
    { value: 'none', label: t('view.groupNone', 'None') },
    { value: 'status', label: t('filter.status', 'Status') },
    ...(categoryFilters.length > 0 ? [{ value: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category') }] : []),
    { value: 'owner', label: t('filter.raisedBy', 'Raised by') },
  ], [categoryFilters.length, fixedProjectId, t, tProcurement]);

  const filterValues = useMemo(() => ({
    q: urlFilters.values.q,
    project: fixedProjectId ?? urlFilters.values.project,
    supplier: urlFilters.values.supplier,
    raisedBy: urlFilters.values.raisedBy,
    category: urlFilters.values.category,
    status: statusValue,
    stage: selectedStage ?? '',
    next: nextValue,
  }), [nextValue, selectedStage, fixedProjectId, urlFilters.values.category, urlFilters.values.project, urlFilters.values.q, urlFilters.values.raisedBy, urlFilters.values.supplier, statusValue]);

  const onMoreOpenChange = useCallback((open: boolean) => {
    // The import wizards' project and supplier lists are read when the Export & import menu (their
    // only entry) first opens.
    setMoreOpen(open);
    if (open) setReferencesWanted(true);
  }, []);
  const onChipChange = useCallback((next: Record<string, string>) => {
    const status = next.status ?? '';
    if (status !== statusValue) changeStatusFilter(status);
    for (const key of ['project', 'supplier', 'raisedBy', 'category', 'stage', 'next'] as const) {
      if (key === 'project' && fixedProjectId) continue;
      const value = next[key] ?? '';
      if ((urlFilters.values[key] ?? '') !== value) urlFilters.setFilter(key, value);
    }
  }, [changeStatusFilter, fixedProjectId, statusValue, urlFilters]);
  const orphanQuery = useErpOrphans(undefined, { enabled: canViewOrphans && (afterFirstData || tab === 'orphans') });
  const projectQueryForOrphans = useProjects({ enabled: canViewOrphans && tab === 'orphans' && afterFirstData });
  const projectNames = useMemo(() => new Map((projectQueryForOrphans.data ?? []).map((project) => [project.id, project.name])), [projectQueryForOrphans.data]);
  // Stable empty list: an inline `?? []` re-identified every render and knocked out the memo on the
  // orphan money/count derived from it.
  const orphanRows = useMemo(() => orphanQuery.data ?? [], [orphanQuery.data]);
  const reasonText = useMemo(() => (tab === 'needs-you'
    ? new Map([...needsYouReasons].map(([id, value]) => [id, value.text]))
    : new Map<string, string>()), [needsYouReasons, tab]);

  const title = t('title.default', 'Procurement');
  // The page's one help: the definitions that used to sit in per-column and per-tile tooltips.
  const help = (
    <dl className="space-y-2">
      <div><dt className="font-semibold">{t('help.value.term', 'Value')}</dt><dd>{t('help.value.text', 'The latest amount recorded: paid, else supplier invoice, else purchase order, else request. Kept separate by currency.')}</dd></div>
      <div><dt className="font-semibold">{t('help.stage.term', 'In stage')}</dt><dd>{t('help.stage.text', 'Days since the procurement entered its current stage.')}</dd></div>
      {!isEngineer && <div><dt className="font-semibold">{t('help.invoiceAge.term', 'Invoice age')}</dt><dd>{t('help.invoiceAge.text', 'Days since the oldest unpaid supplier invoice was dated, or recorded when it has no date.')}</dd></div>}
    </dl>
  );
  const linkedReady = isEngineer || (!linkedDocuments.isPending && !linkedDocuments.isError && linkedDocuments.data !== undefined);
  const ready = tab === 'orphans' || (!isPending && !isError && data !== undefined && linkedReady);
  const partialPage = includesDocuments && !ready && !isError && unfilteredList && currentView === 'table'
    && scopedQuery.first !== undefined && scopedQuery.loaded !== undefined
    && scopedQuery.loaded.length > (requestedPage - 1) * scopedQuery.first.rows.length;
  const initialHeadline = scopedPurchaseRead && !ready && unfilteredList && scopedQuery.first
    ? { total: scopedQuery.first.total, approval: scopedQuery.first.totals.filter((x) => x.status === 'Requested').reduce((n, x) => n + x.count, 0) }
    : stageHeadline && !ready ? headline.data : undefined;
  useEffect(() => {
    onCountChange?.(ready && data !== undefined && linkedReady ? all.length : null);
  }, [all.length, data, linkedReady, onCountChange, ready]);
  const routeViewOptions: Array<{ value: ProcurementRouteView; label: string; icon: 'table' | 'cols' | 'grid' }> = useMemo(() => [
    { value: 'table', label: t('view.table', 'Table'), icon: 'table' },
    { value: 'grouped', label: t('view.grouped', 'Grouped'), icon: 'grid' },
    { value: 'board', label: t('view.board', 'Board'), icon: 'cols' },
  ], [t]);
  const newProcurementPath = fixedProjectId ? `/procurement/new?project=${encodeURIComponent(fixedProjectId)}` : '/procurement/new';
  const startProcurement = () => {
    if (fixedProjectId) safeTrack(() => trackJobStarted('ENG-3', 'ENG-4'));
    navigate(newProcurementPath);
  };
  const primaryAction = canCreate ? (
    <Button variant="primary" onClick={startProcurement}><Icon name="plus" />{t('newProcurement', 'New procurement')}</Button>
  ) : undefined;

  useEffect(() => {
    if (ready && data !== undefined && linkedReady && all.length === 0 && realRole) {
      trackEmptyStateSeen('procurement-empty', realRole, 'procurement');
    }
  }, [all.length, data, linkedReady, ready, realRole]);
  const currentNeedsReasons = useMemo(
    () => (tab === 'needs-you' ? needsYouReasons : new Map<string, { result: NeedsYouResult['reason']; text: string }>()),
    [needsYouReasons, tab],
  );
  // O7: the tabs are the one place the scope counts live, so the money they hold rides in the tab label.
  const needsYouMoney = useMemo(() => tabMoney(totalsByCurrency(needsYouRows.map(({ row }) => row), realRole as ProcurementListRole, 'needs-you', new Map(needsYouRows.map(({ row, result }) => [row.id, result.reason]))), home), [needsYouRows, realRole, home]);
  const orphanMoney = useMemo(() => (canViewOrphans && orphanQuery.data !== undefined ? tabMoney(orphanTotals(orphanRows), home) : ''), [canViewOrphans, orphanQuery.data, orphanRows, home]);
  // Three figure cards over the scope the person can see: what waits on a decision, what is under way, what waits for payment.
  const figureCards = useMemo(() => {
    const role = realRole as ProcurementListRole;
    const byKey = new Map(groupProcurements(all).map((group) => [group.key, group.rows]));
    const card = (key: ReturnType<typeof groupKeyForStatus>, caption: string, basis: 'most-real' | 'pay') => {
      const group = NEXT_GROUPS.find((item) => item.key === key)!;
      const rows = byKey.get(key) ?? [];
      const money = maySeePrices && linkedReady ? tabMoney(totalsByCurrency(rows, role, basis), home) : '';
      return {
        label: t(group.labelKey, group.fallback),
        tone: group.tone,
        count: t('count.procurements', { count: rows.length, defaultValue_one: '{{count}} procurement', defaultValue_other: '{{count}} procurements' }),
        value: money || String(rows.length),
        caption,
        testId: `procurement-card-${key}`,
        active: nextValue === key,
        onClick: () => urlFilters.setFilter('next', nextValue === key ? '' : key),
      };
    };
    return [
      card('needs-approval', t('card.needsApproval', 'Waiting for a decision'), 'most-real'),
      card('in-progress', t('card.inProgress', 'Quoted, ordered or delivered'), 'most-real'),
      card('invoiced', t('card.invoiced', 'Supplier invoice awaiting payment'), 'pay'),
    ];
  }, [all, home, linkedReady, maySeePrices, nextValue, realRole, t, urlFilters]);
  // The column menu lists the table's columns; the block keeps the cells and hides what the menu says.
  const chooserColumns = useMemo<Column<ProcurementWithRefs>[]>(() => [
    { key: 'procurement', header: t('column.procurement', 'Procurement'), kind: 'text', rowHeader: true, cell: () => null },
    // The purchase cell names the project and category, so their columns start hidden (#2134).
    { key: 'project', header: t('column.project', 'Project'), kind: 'text', defaultHidden: true, cell: () => null },
    { key: 'category', header: tProcurement('projectDetail.procurement.table.category', 'Category'), kind: 'text', defaultHidden: true, cell: () => null },
    ...(maySeePrices ? [{ key: 'value', header: t('column.value', 'Value'), kind: 'money' as const, cell: () => null }] : []),
    { key: 'stage', header: t('filter.status', 'Status'), kind: 'text', cell: () => null },
    { key: 'next-step', header: t('column.nextStep', 'Next step'), kind: 'text', cell: () => null },
    { key: 'owner', header: t('filter.raisedBy', 'Raised by'), kind: 'text', cell: () => null },
  ], [maySeePrices, t, tProcurement]);
  const columnVisibility = useColumnVisibility('procurement-list', chooserColumns, userId ?? undefined, ADDED_COLUMNS);
  const tabs: Array<{ key: ProcurementTab; label: string; count?: number; money: string }> = useMemo(() => [
    { key: 'needs-you', label: t('tab.needsYou', 'Needs you'), count: data === undefined || !linkedReady ? scopedQuery.first?.needsYouTotal : needsYouRows.length, money: maySeePrices && linkedReady ? needsYouMoney : '' },
    { key: 'all', label: t('tab.all', 'All'), count: data === undefined || !linkedReady ? scopedQuery.first?.total : all.length, money: '' },
    ...(canSeeOrphans ? [{ key: 'orphans' as const, label: t('tab.orphans', 'Not in a procurement'), count: orphanQuery.data === undefined ? undefined : orphanRows.length, money: maySeePrices ? orphanMoney : '' }] : []),
  ], [scopedQuery.first, all.length, canSeeOrphans, data, linkedReady, maySeePrices, needsYouMoney, needsYouRows.length, orphanMoney, orphanQuery.data, orphanRows.length, t]);

  const showCards = showFigureCards || new URLSearchParams(location.search).get('cards') === '1';
  // Needs you starts with its rows (#2134): its table has no stage band and no company figures above it.
  const queueTable = tab === 'needs-you' && currentView === 'table';
  const hasStageBand = tab !== 'orphans' && !queueTable && ready && currentView === 'table' && tabRows.length > 0;
  const extraCards = showCards ? <ListFigureBand className="contents!" items={figureCards.map((card, index) => ({
    key: card.testId ?? index, label: card.label, value: card.value, valueClassName: 'whitespace-normal! break-words',
    sub: <>{card.count}{card.count && card.caption ? ' · ' : null}{card.caption}</>,
    onClick: card.onClick, active: card.active, testId: card.testId,
  }))} /> : null;
  const positionFigures = maySeePrices && afterFirstData ? <ProcurementKpiRow rows={all} role={realRole as ProcurementListRole} joined /> : null;

  const embedOrphanExport = tab === 'orphans' && ready && orphanRows.length > 0 && !projectQueryForOrphans.isPending && !projectQueryForOrphans.isError && projectQueryForOrphans.data !== undefined;
  return (
    <FigureScope>
    <ListPage
      headerActionBesideOnPhone
      headerSubtitle={!embedded && !mayOrder && !mayReadAllCases && (ownRequestsOnly || ownProjectsOnly)
        ? (isEngineer
          ? t('description.engineer', 'Track the procurements you raised, from request through payment.')
          : t('description.projectManager', 'Procurements for projects you manage, from request through payment.'))
        : undefined}
      title={title}
      embedded={embedded}
      headingLevel={embedded ? 2 : 1}
      count={ready && (tab !== 'orphans' || orphanQuery.data !== undefined) ? (tab === 'orphans' ? orphanRows.length : filtered.length) : initialHeadline?.total}
      countLine={ready && tab !== 'orphans' ? tProcurement('listCountSummary', {
        count: filtered.length,
        approval: filtered.filter((row) => groupKeyForStatus(row.status) === 'needs-approval').length,
        defaultValue: '{{count}} purchases, {{approval}} need approval',
      }) : initialHeadline ? tProcurement('listCountSummary', { count: initialHeadline.total, approval: initialHeadline.approval, defaultValue: '{{count}} purchases, {{approval}} need approval' }) : undefined}
      total={ready && tab === 'orphans' && orphanQuery.data !== undefined ? orphanRows.length : undefined}
      footerCount={ready && tab !== 'orphans' ? tProcurement('listCountSummary', {
        count: filtered.length,
        approval: filtered.filter((row) => groupKeyForStatus(row.status) === 'needs-approval').length,
        defaultValue: '{{count}} purchases, {{approval}} need approval',
      }) : undefined}
      toolbarCount={ready && tab !== 'orphans' ? tProcurement('listCountShort', { count: filtered.length, defaultValue: '{{count}} purchases' }) : ready && tab === 'orphans' && orphanQuery.data !== undefined
        ? listCountText(tProcurement, { shown: orphanRows.length, total: orphanRows.length, noun: tProcurement('orphanCountNoun', { count: orphanRows.length, defaultValue_one: 'document', defaultValue_other: 'documents' }) })
        : undefined}
      help={help}
      primaryAction={primaryAction}
      exportImport={tab !== 'orphans' ? {
        icon: 'export' as const,
        open: moreOpen,
        onOpenChange: onMoreOpenChange,
        content: (
          <>
            {ready && <ExportButton rows={filtered} columns={exportColumns} entity="Procurement" label={t('moreTools.exportList', 'Export list')} className="w-full justify-start" />}
            {canSeeCertificates && <Button variant="outline" onClick={() => navigate('/subcontract-certificates')} className="w-full justify-start"><Icon name="reports" />{t('moreTools.subcontractCertificates', 'Subcontract certificates')}</Button>}
            {userId && canCreate && <Button variant="outline" disabled={referencesPending || referencesError} onClick={() => void beginImport('bulk')} className="w-full justify-start"><Icon name="upload" />{t('moreTools.importProcurements', 'Import procurements')}</Button>}
            {userId && canCreate && <Button variant="outline" disabled={referencesPending || referencesError} onClick={() => void beginImport('cycle')} className="w-full justify-start"><Icon name="upload" />{t('moreTools.importCycle', 'Import cycle data')}</Button>}
            {userId && canCreate && referencesPending && <div role="status">{t('references.loading', 'Loading references…')}</div>}
            {userId && canCreate && !referencesPending && referencesError && <div role="status">{t('references.error', "Couldn't refresh references.")} <Button variant="outline" onClick={() => void refreshReferences()}>{t('references.retry', 'Retry references')}</Button></div>}
          </>
        ),
      } : undefined}
      layoutsInHeader
      layouts={tab !== 'orphans' && ready ? {
        options: routeViewOptions,
        value: currentView,
        onChange: onViewChange,
        ariaLabel: t('view.label', 'Procurement view'),
      } : undefined}
      embeddedExportToHeader={embedOrphanExport}
      embeddedExportToOptions={embedOrphanExport}
      headerSecondaryActions={undefined}
      searchConfig={tab !== 'orphans' && ready ? {
        value: typedSearch,
        onChange: setTypedSearch,
        placeholder: t('search.label', 'Search procurements'),
        ariaLabel: t('search.label', 'Search procurements'),
        searchSurface: 'procurement-list',
        module: 'procurement',
        resultCount: filtered.length,
      } : undefined}
      filterBuilder={tab !== 'orphans' && ready ? (
        <ListFilterChips
          defs={filterDefs}
          values={filterValues}
          onChange={onChipChange}
          testId="procurement-filter-chips"
        />
      ) : undefined}
      viewsConfig={{
        semantics: 'menu',
        compact: tab !== 'orphans',
        ariaLabel: t('tabs.label', 'Procurement lists'),
        value: tab,
        onChange: (value: string) => setTab(value as ProcurementTab),
        options: tabs.map(({ key, label, count, money }) => ({ value: key, label, count, detail: money || undefined })),
      }}
      summaryPortal={hasStageBand}
      summary={tab !== 'orphans' && ready && showCards && !hasStageBand && !queueTable ? <ListFigureBandComposition>{extraCards}{positionFigures}</ListFigureBandComposition> : undefined}
      summaryFlush
      columnsConfig={!fixedProjectId && tab !== 'orphans' && ready ? { ...columnVisibility.columnsConfig, hidden: currentView !== 'table' } : undefined}
      groupConfig={tab !== 'orphans' && ready ? {
        label: t('view.groupBy', 'Group by'),
        value: groupByValue,
        // The company list groups by next step unless told otherwise, so "None" is a stored choice there.
        onChange: (value: string) => urlFilters.setFilter('groupBy', value === 'none' && fixedProjectId ? '' : value),
        options: procurementGroupOptions.map((option) => ({ ...option, label: `${t('view.groupBy', 'Group by')}: ${option.label}` })),
        hidden: currentView !== 'table',
      } : undefined}
      showing={tab !== 'orphans' && ready ? { shown: filtered.length, total: tabRows.length } : undefined}
      mobileToolbarTestId="procurement-mobile-toolbar"
      desktopToolbarTestId="procurement-toolbar-row"
      mobileCountTestId="procurement-mobile-count"
    >
      <div className="space-y-4" data-first-content={(tab === 'orphans' ? orphanQuery.isPending : isPending && !initialHeadline) ? 'pending' : 'ready'}>
        <FigureHiddenLine />
        {/* #2497: one filter row for all three views — now the block's own toolbar above. */}
        {tab !== 'orphans' && ready && selectedStageLabel && currentView !== 'table' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">{t('stage.filterActive', { stage: selectedStageLabel, defaultValue: '{{stage}} stage' })}<Button variant="ghost" size="sm" onClick={() => updateQuery({ stage: null })}>{t('clear', 'Clear')}</Button></div>
        )}

        <div>
          {tab !== 'orphans' && !isEngineer && linkedDocuments.isError && <ListState variant="error" title={tProcurement('linkedDocuments.error', 'Linked accounting documents could not be loaded.')} onRetry={() => void linkedDocuments.refetch()} />}
          {tab !== 'orphans' && !isEngineer && linkedDocuments.isPending && <ListState variant="loading" rows={4} />}
          {tab !== 'orphans' && isPending && !partialPage && <ListState variant="loading" shape="table" columns={6} rows={6} framed />}

          {tab !== 'orphans' && (isError || (!isPending && !data)) && (
            <ListState variant="error" title={t('error.title', 'Procurements could not be loaded.')} sub={t('error.sub', 'Reload the list to try again.')} onRetry={() => void refetch()} />
          )}

          {ready && tab === 'orphans' && (
            orphanQuery.isPending ? <ListState variant="loading" shape="table" rows={5} framed />
              : orphanQuery.isError ? <ListState variant="error" title={t('orphans.error', 'Documents not in a procurement could not be loaded.')} onRetry={() => void orphanQuery.refetch()} />
                : orphanRows.length === 0 ? <ListState variant="empty" icon="table" title={t('orphans.empty.title', 'Every accounting-system document is in a procurement')} sub={t('orphans.empty.sub', 'New documents appear here after the next sync.')} action={{ label: t('tab.needsYou', 'Needs you'), onClick: () => setTab('needs-you') }} actionVariant="ghost" />
                  : projectQueryForOrphans.isPending ? <ListState variant="loading" shape="table" rows={5} framed />
                    : projectQueryForOrphans.isError || projectQueryForOrphans.data === undefined
                      ? <ListState
                        variant="error"
                        title={t('orphans.projectsError', 'Project names could not be loaded.')}
                        sub={t('orphans.projectsErrorSub', 'Retry before reviewing project references.')}
                        onRetry={() => void projectQueryForOrphans.refetch()}
                      />
                      : <ErpOrphansSection rows={orphanRows} canLink={may('create', 'erpPurchaseLink')} projectNames={projectNames} embedExportInHeader />
          )}

          {ready && tab !== 'orphans' && all.length === 0 && (
            <ListState
              variant="empty"
              icon="cart"
              title={ownRequestsOnly ? t('empty.engineer.title', "You haven't raised any procurements yet") : copy.empty(tProcurement('recordPlural', 'procurements'))}
              sub={t('procurement:procurement.empty.scopeNote', 'Purchases recorded only in the accounting system are not listed here.')}
              action={canCreate ? { label: t('newProcurement', 'New procurement'), onClick: startProcurement, create: true } : undefined}
            />
          )}

          {ready && tab === 'needs-you' && all.length > 0 && tabRows.length === 0 && (
            <ListState variant="empty" icon="check" title={t('needsYou.empty.title', 'Nothing needs your attention')} sub={t('needsYou.empty.sub', 'You are up to date on the procurements in your scope.')} action={{ label: t('tab.all', 'All procurements'), onClick: () => setTab('all') }} />
          )}

          {ready && tab !== 'orphans' && currentView !== 'table' && all.length > 0 && tabRows.length > 0 && filtered.length === 0 && (
            <ListState variant="empty" icon="search" title={copy.noMatch(tProcurement('recordPlural', 'procurements'))} action={{ label: copy.clearAll, onClick: clearFilters }} actionVariant="outline" />
          )}

          {ready && tab !== 'orphans' && currentView !== 'table' && !maySeePrices && <WithheldPrice />}

          {(partialPage || (ready && tab !== 'orphans' && tabRows.length > 0)) && <h2 className="sr-only">{t('headings.list', 'Procurement list')}</h2>}

          {ready && tab !== 'orphans' && filtered.length > 0 && currentView === 'board' && (
            <ProcurementBoard procurements={filtered} onOpen={onOpenCard} selectedId={openId ?? undefined} viewerRole={realRole as ProcurementListRole} needsYouReasons={currentNeedsReasons} homeCurrency={home} />
          )}

          {ready && tab !== 'orphans' && filtered.length > 0 && currentView === 'grouped' && (
            <ProcurementGroupedView rows={filtered} role={realRole as ProcurementListRole} reasonText={reasonText} onOpen={setOpenId} openId={openId} />
          )}

          {/* Every row the person may list, not the filtered ones: a shared ?open= link opens a purchase the filter hides. */}
          {ready && tab !== 'orphans' && currentView !== 'table' && all.length > 0 && (
            <ProcurementBlock drawerOnly quickViewAction={requestPaymentAction} projectId={fixedProjectId} providedRows={all} providedMayOrder={scopedPurchaseRead ? mayOrder : undefined} />
          )}

          {(partialPage || (ready && tab !== 'orphans' && tabRows.length > 0 && currentView === 'table')) && (
            <ProcurementBlock
              quickViewAction={requestPaymentAction}
              projectId={fixedProjectId}
              providedRows={partialPage ? scopedQuery.loaded : scopedPurchaseRead ? data : undefined}
              partialTotal={partialPage ? scopedQuery.first?.total : undefined}
              providedMayOrder={scopedPurchaseRead ? mayOrder : undefined}
              rowFilter={partialPage ? undefined : rowFilter}
              rowOrder={tab === 'needs-you' ? needsYouOrder : undefined}
              groupBy={ready && groupByValue !== 'none' ? procurementGroupLabel : undefined}
              groupOrder={ready && groupByValue !== 'none' ? procurementGroupOrder : undefined}
              groupLabel={ready && groupByValue !== 'none' ? groupHeading : undefined}
              groupHeader={ready && groupByValue !== 'none' && maySeePrices ? groupTotal : undefined}
              hiddenColumns={fixedProjectId ? undefined : columnVisibility.hiddenColumns}
              summaryExtra={queueTable ? undefined : <>{extraCards}{positionFigures}</>}
              showStageBand={!queueTable}
              waitingReasons={reasonText}
              filtersOutside
              onClearFilters={clearFilters}
            />
          )}
        </div>

        {/* Position figures come after the rows that wait on the person (screen rule: order). */}
        {ready && maySeePrices && afterFirstData && currentView !== 'table' && !showCards && (
          <ProcurementKpiRow rows={all} role={realRole as ProcurementListRole} />
        )}

        {importKind === 'bulk' && userId && canCreate && importDescriptor && <Suspense fallback={null}><ImportWizard descriptor={importDescriptor} onClose={(didImport) => { setImportKind(null); if (didImport) void refetch(); }} /></Suspense>}
        {importKind === 'cycle' && userId && canCreate && (
          <Suspense fallback={null}><ProcurementCycleImportWizard
            requestedById={userId}
            projectLookup={cycleProjectLookup}
            vendorLookup={cycleSupplierLookup}
            onClose={(didImport) => {
              setImportKind(null);
              if (didImport) void refetch();
            }}
          /></Suspense>
        )}
      </div>
    </ListPage>
    </FigureScope>
  );
};

export { PaymentRequestList } from './payment-requests/PaymentRequestList';
export { PaymentRequestForm } from './payment-requests/PaymentRequestForm';
export { PaymentRequestPage } from './payment-requests/PaymentRequestPage';

export default ProcurementPage;
