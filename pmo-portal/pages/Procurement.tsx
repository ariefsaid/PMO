import { WithheldPrice } from '@/src/components/ui/WithheldPrice';
import { usePurchaseCaseRead } from '@/src/hooks/usePurchaseCaseRead';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ListPage,
  ViewToggle,
  ListState,
  Button,
  Icon,
  MobileToolbarDisclosure,
  Card,
  Tabs,
  Toolbar,
  FigureScope,
  FigureHiddenLine,
  FilterBar,
  type FilterBarFilter,
  useUrlFilters,
  type Column,
} from '@/src/components/ui';
import { ExportButton, withCurrencyColumn } from '@/src/components/export';
import { ImportWizard } from '@/src/components/import/ImportWizard';
import { ProcurementCycleImportWizard } from '@/src/components/import/procurementCycle/ProcurementCycleImportWizard';
import { makeProcurementImportDescriptor, makeRefLookup } from '@/src/lib/import';
import { useProjectOptions, useVendorOptions } from '@/src/hooks/useFkOptions';
import { useProcurementStatusName } from '@/src/components/procurement/useProcurementStatusName';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useProcurements, useProjectProcurements } from '@/src/hooks/useProcurements';
import { useErpOrphans, useErpPurchases } from '@/src/hooks/useErpPurchases';
import { withLinkedDocuments } from '@/src/lib/procurement/procurementMoney';
import { useProjects } from '@/src/hooks/useProjects';
import { trackProcurementDetailOpened, trackFilterApplied, trackEmptyStateSeen } from '@/src/lib/analytics';
import { useProcurementListScope } from '@/src/hooks/useProcurementListScope';
import { ProcurementBlock } from '@/src/components/procurement';
import { COMPANY_LIST_PAGE_SIZE } from '@/src/components/procurement/ProcurementBlock';
import { ProcurementKpiRow, type ProcurementTab } from './procurement/list/ProcurementKpiRow';
import { formatDay, formatMoneyLines } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { externalRefsOf, type ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import ProcurementBoard from '../components/ProcurementBoard';
import { readProcurementView, writeProcurementView } from '@/src/hooks/useProcurementView';
import type { ProcurementView } from '@/src/hooks/useProcurementView';
import { useListWorkingSet } from '@/src/hooks/useListWorkingSet';
import { useIsDesktop } from '@/src/components/ui/useIsDesktop';
import { useListReturn } from '@/src/hooks/useListReturn';
import { ErpOrphansSection } from './procurement/ErpOrphansSection';
import { needsYou, type NeedsYouResult } from './procurement/blocks/needsYou';
import type { StageKey } from '@/src/lib/procurement/stage';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { matchesSearch, matchesStage, orphanTotals, shownAmount, totalsByCurrency, type CurrencyTotal, type ProcurementListRole } from '@/src/lib/procurement/listModel';
import { ProcurementGroupedView } from './procurement/list/ProcurementGroupedView';
import { tabId, tabPanelId } from '@/src/components/ui/tabIds';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';

type StatusFilter = 'All' | 'Needs approval' | 'Open' | 'Ordered' | 'Vendor Invoiced' | 'Paid';
type ProcurementRouteView = ProcurementView | 'grouped';
type ProcurementGroupBy = 'status' | 'category' | 'owner';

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

/** The list renders through ProcurementBlock; these columns only describe the export, so they carry no cell. */
const noCell = () => null;

function distinctOptions<T extends string>(entries: Array<{ value: T | null; label: string | null | undefined }>) {
  const options = new Map<T, string>();
  for (const entry of entries) {
    if (entry.value && entry.label) options.set(entry.value, entry.label);
  }
  return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

export interface ProcurementPageProps {
  projectId?: string;
  projectName?: string;
  embedded?: boolean;
  onCountChange?: (count: number | null) => void;
}

export const ProcurementPage: React.FC<ProcurementPageProps> = ({ projectId: fixedProjectId, projectName, embedded = false, onCountChange }) => {
  const { t } = useTranslation('procurementList');
  const { t: tProcurement } = useTranslation('procurement');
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

  const isEngineer = realRole === 'Engineer';
  const isProjectManager = realRole === 'Project Manager';
  // The two job-role answers narrow an Engineer's or a Project Manager's rows; every other role sees the whole list either way.
  const mayOrder = useMayOrderPurchases(isEngineer || isProjectManager);
  const mayReadAllCases = usePurchaseCaseRead(isEngineer || isProjectManager);
  const canSeeOrphans = !fixedProjectId && (realRole === 'Finance' || realRole === 'Admin');
  // A Project Manager reads the certificates of the projects they manage (the list is RLS-scoped).
  const canSeeCertificates = !fixedProjectId && !isEngineer && (isProjectManager || may('view', 'subcontractCertificate'));
  const canApprove = realRole != null && APPROVAL_ROLES.has(realRole);
  const canCreate = may('create', 'procurement');
  const canViewOrphans = canSeeOrphans && may('view', 'procurement');

  // A project's own list reads that project's procurements only and is not narrowed by the Project Manager scope (PERF-1129).
  const listScope = useProcurementListScope(!fixedProjectId && realRole === 'Project Manager');
  const companyQuery = useProcurements({ withRefs: true, withSharedDetails: true, scopeUserId: listScope.scopeUserId, enabled: !fixedProjectId && listScope.ready });
  const projectProcurementsQuery = useProjectProcurements(fixedProjectId);
  const { data, isPending, isError, refetch } = fixedProjectId ? projectProcurementsQuery : companyQuery;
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
  const beginImport = async (kind: 'bulk' | 'cycle') => {
    if (await refreshReferences()) setImportKind(kind);
  };
  const importProjects = useMemo(() => fixedProjectId
    ? [{ id: fixedProjectId, name: projectName ?? importRefs.projects.find((project) => project.id === fixedProjectId)?.name ?? fixedProjectId }]
    : importRefs.projects, [fixedProjectId, importRefs.projects, projectName]);
  const importDescriptor = useMemo(() => {
    const descriptor = makeProcurementImportDescriptor(importProjects, importRefs.suppliers, userId ?? '');
    if (!fixedProjectId) return descriptor;
    return {
      ...descriptor,
      fields: descriptor.fields.filter((field) => field.key !== 'projectId'),
      toInput: (cells: Record<string, string>) => ({ ...descriptor.toInput(cells), projectId: fixedProjectId }),
    };
  }, [fixedProjectId, importProjects, importRefs.suppliers, userId]);
  const cycleProjectLookup = useMemo(() => makeRefLookup(importProjects, 'Project', true), [importProjects]);
  const cycleSupplierLookup = useMemo(() => makeRefLookup(importRefs.suppliers, 'Supplier'), [importRefs.suppliers]);

  const { workingSet, setWorkingSet } = useListWorkingSet('procurement', { sessionView: readProcurementView() });
  const urlFilters = useUrlFilters(['q', 'project', 'supplier', 'raisedBy', 'category', 'status', 'stage', 'groupBy']);
  const updateQuery = useCallback((updates: Record<string, string | null>) => {
    const params = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(updates)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const next = params.toString();
    navigate(`${location.pathname}${next ? `?${next}` : ''}`, { replace: true, state: location.state });
  }, [location.pathname, location.search, location.state, navigate]);
  const search = urlFilters.values.q;
  const { openRecord } = useListReturn({ list: 'procurement', contentReady: !isPending && !isError });

  // L12: unpaid totals read each procurement's linked accounting documents, as the record does (Engineers see no money).
  const linkedDocuments = useErpPurchases(fixedProjectId, { enabled: !isEngineer });
  const all = useMemo(() => {
    const rows = withLinkedDocuments(data, linkedDocuments.data) ?? [];
    const visible = mayOrder || mayReadAllCases ? rows
      : isEngineer ? (userId ? rows.filter((row) => row.requested_by_id === userId) : [])
        // A PM sees projects they manage plus every request they raised themselves (incl. overhead).
        : isProjectManager ? (userId ? rows.filter((row) => row.requested_by_id === userId || row.project?.project_manager_id === userId) : [])
          : rows;
    return visible.filter((row) => !fixedProjectId || row.project_id === fixedProjectId);
  }, [data, linkedDocuments.data, fixedProjectId, isEngineer, isProjectManager, userId, mayOrder, mayReadAllCases]);

  const needsYouRows = useMemo(() => all.flatMap((row) => {
    const result = needsYou(row, { role: realRole, userId });
    return result ? [{ row, result }] : [];
  }).sort((a, b) => a.result.since.getTime() - b.result.since.getTime()), [all, realRole, userId]);
  const needsById = useMemo(() => new Map(needsYouRows.map((item) => [item.row.id, item])), [needsYouRows]);
  const needsYouReasons = useMemo(() => new Map(needsYouRows.map(({ row, result }) => [
    row.id,
    { result: result.reason, text: reasonCopy(result, t) },
  ])), [needsYouRows, t]);

  const tab = tabFromSearch(location.search, canSeeOrphans);
  const selectedStage = stageFromSearch(location.search);
  const currentView = routeViewFromSearch(location.search, workingSet.view);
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
      && matchesStage(row, selectedStage);
  }, [categoryValue, needsById, projectId, raisedById, scopedIds, search, selectedStage, supplierId, tab, workingSet]);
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
      .sort((a, b) => tab === 'needs-you'
        ? (needsById.get(a.id)?.result.since.getTime() ?? 0) - (needsById.get(b.id)?.result.since.getTime() ?? 0)
        : new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [categoryValue, needsById, projectId, raisedById, search, selectedStage, supplierId, tab, tabRows, workingSet]);

  const groupByValue = fixedProjectId && ['status', 'category', 'owner'].includes(urlFilters.values.groupBy)
    ? urlFilters.values.groupBy as ProcurementGroupBy
    : 'none';
  const procurementGroupLabel = useCallback((row: ProcurementWithRefs) => {
    if (groupByValue === 'status') return statusLabel(row.status as ProcurementStatus);
    if (groupByValue === 'category') return row.budget_category
      ? budgetCategoryLabel(row.budget_category, tProcurement)
      : tProcurement('projectDetail.procurement.uncategorized', 'Uncategorized');
    if (groupByValue === 'owner') return row.requested_by?.full_name
      ?? tProcurement('projectDetail.procurement.unassigned', 'Unassigned');
    return '';
  }, [groupByValue, statusLabel, tProcurement]);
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
  const procurementGroupOrder = useMemo(() => [...procurementGroupCounts.keys()].sort((a, b) => a.localeCompare(b)), [procurementGroupCounts]);
  const setProcurementGroupBy = useCallback((value: string) => {
    urlFilters.setFilter('groupBy', value === 'none' ? '' : value);
  }, [urlFilters]);

  const onOpen = useCallback((row: ProcurementWithRefs) => {
    trackProcurementDetailOpened('/procurement/:procurementId', 'card');
    openRecord(`/procurement/${row.id}`);
  }, [openRecord]);

  // The list itself renders through ProcurementBlock; these columns only describe the export.
  const maySeePrices = useMaySeePrices();
  const exportColumns: Column<ProcurementWithRefs>[] = useMemo(() => [
    ...withCurrencyColumn<ProcurementWithRefs>([
      { key: 'request', header: t('column.procurement', 'Procurement'), cell: noCell, exportValue: (row) => row.title },
      { key: 'project', header: t('column.project', 'Project'), cell: noCell, exportValue: (row) => row.project?.name ?? '' },
      { key: 'requester', header: t('column.raisedBy', 'Raised by'), cell: noCell, exportValue: (row) => row.requested_by?.full_name ?? '' },
      ...(maySeePrices ? [{ key: 'value', header: t('column.value', 'Value'), align: 'num' as const, cell: noCell, exportValue: (row: ProcurementWithRefs) => row.total_value }] : []),
      { key: 'lifecycle', header: t('column.lifecycle', 'Lifecycle'), cell: noCell, exportValue: (row) => statusLabel(row.status as ProcurementStatus) },
      { key: 'status', header: t('column.status', 'Status'), cell: noCell, exportValue: (row) => statusLabel(row.status as ProcurementStatus) },
    ], 'value', (row) => row.currency),
    { key: 'external-refs', header: t('column.externalReferences', 'External references'), cell: noCell, exportValue: (row) => externalRefsOf(row).join(', ') },
  ], [statusLabel, t, maySeePrices]);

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
    urlFilters.clear();
  }, [urlFilters]);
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
  const procurementGroupOptions = useMemo(() => [
    { value: 'none', label: t('view.groupNone', 'None') },
    { value: 'status', label: t('filter.status', 'Status') },
    ...(categoryFilters.length > 0 ? [{ value: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category') }] : []),
    { value: 'owner', label: t('filter.raisedBy', 'Raised by') },
  ], [categoryFilters.length, t, tProcurement]);
  const procurementFilters = useMemo<FilterBarFilter[]>(() => [
    { key: 'status', label: t('filter.status', 'Status'), kind: 'select', options: statusOptions.filter((option) => option.value !== 'All') },
    ...(!fixedProjectId ? [{ key: 'project', label: t('filter.project', 'Project'), kind: 'select' as const, options: projectFilters }] : []),
    { key: 'supplier', label: t('filter.supplier', 'Supplier'), kind: 'select', options: supplierFilters },
    { key: 'raisedBy', label: t('filter.raisedBy', 'Raised by'), kind: 'select', options: raisedByFilters },
    ...(categoryFilters.length > 0 ? [{ key: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category'), kind: 'select' as const, options: categoryFilters }] : []),
  ], [categoryFilters, fixedProjectId, projectFilters, raisedByFilters, statusOptions, supplierFilters, t, tProcurement]);

  const filterValues = useMemo(() => ({
    q: urlFilters.values.q,
    project: fixedProjectId ?? urlFilters.values.project,
    supplier: urlFilters.values.supplier,
    raisedBy: urlFilters.values.raisedBy,
    category: urlFilters.values.category,
    status: statusValue,
  }), [fixedProjectId, urlFilters.values.category, urlFilters.values.project, urlFilters.values.q, urlFilters.values.raisedBy, urlFilters.values.supplier, statusValue]);

  const handleFilterChange = useCallback((key: string, value: string) => {
    if (key === 'status') {
      changeStatusFilter(value);
    } else {
      if (key === 'project' && fixedProjectId) return;
      urlFilters.setFilter(key, value);
    }
  }, [changeStatusFilter, fixedProjectId, urlFilters]);
  const filterBuilderDefs = useMemo<ListFilterDef[]>(() => [
    { key: 'status', label: t('filter.status', 'Status'), kind: 'select', options: statusOptions.filter((option) => option.value !== 'All') },
    { key: 'supplier', label: t('filter.supplier', 'Supplier'), kind: 'select', options: supplierFilters },
    { key: 'raisedBy', label: t('filter.raisedBy', 'Raised by'), kind: 'select', options: raisedByFilters },
    ...(categoryFilters.length > 0 ? [{ key: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category'), kind: 'select' as const, options: categoryFilters }] : []),
  ], [categoryFilters, raisedByFilters, statusOptions, supplierFilters, t, tProcurement]);
  const handleBuilderFilters = useCallback((next: Record<string, string>) => {
    const status = next.status ?? '';
    const normalizedStatus = status.startsWith('exact:') ? status.slice('exact:'.length) : status;
    urlFilters.setFilters({
      status: !normalizedStatus || normalizedStatus === 'All' ? '' : normalizedStatus,
      supplier: next.supplier ?? '',
      raisedBy: next.raisedBy ?? '',
      category: next.category ?? '',
    });
    if (status !== (urlFilters.values.status ?? '')) trackFilterApplied('status', statusOptions.length, 'procurement');
  }, [statusOptions.length, urlFilters]);
  const orphanQuery = useErpOrphans(undefined, { enabled: canViewOrphans });
  const projectQueryForOrphans = useProjects({ enabled: canViewOrphans && tab === 'orphans' });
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
  const ready = !isPending && !isError && data !== undefined && (tab === 'orphans' || linkedReady);
  useEffect(() => {
    onCountChange?.(ready ? all.length : null);
  }, [all.length, onCountChange, ready]);
  const isDesktop = useIsDesktop();
  const routeViewOptions: Array<{ value: ProcurementRouteView; label: string; icon: 'table' | 'cols' | 'grid' }> = useMemo(() => [
    { value: 'table', label: t('view.table', 'Table'), icon: 'table' },
    { value: 'grouped', label: t('view.grouped', 'Grouped'), icon: 'grid' },
    { value: 'board', label: t('view.board', 'Board'), icon: 'cols' },
  ], [t]);
  const projectPrimaryAction = canCreate ? (
    <Button variant="primary" onClick={() => navigate(`/procurement/new?project=${encodeURIComponent(fixedProjectId ?? '')}`)}>
      <Icon name="plus" />{t('newProcurement', 'New procurement')}
    </Button>
  ) : null;
  const primaryAction = fixedProjectId ? projectPrimaryAction : (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
      {tab !== 'orphans' && ready && isDesktop && <ViewToggle<ProcurementRouteView> options={routeViewOptions} value={currentView} onChange={onViewChange} ariaLabel={t('view.label', 'Procurement view')} />}
      <MobileToolbarDisclosure
        label={t('more', 'More')}
        onOpenChange={(open) => { if (open) setReferencesWanted(true); }}
        className="relative shrink-0"
        panelClassName="absolute left-0 right-auto top-full z-30 sm:left-auto sm:right-0 mt-1 flex w-auto min-w-56 flex-col gap-1 rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md"
      >
        {tab !== 'orphans' && <ExportButton rows={filtered} columns={exportColumns} entity="Procurement" label={t('moreTools.exportList', 'Export list')} className="w-full justify-start" />}
        {canSeeCertificates && <Button variant="outline" onClick={() => navigate('/subcontract-certificates')} className="w-full justify-start"><Icon name="reports" />{t('moreTools.subcontractCertificates', 'Subcontract certificates')}</Button>}
        {userId && canCreate && <Button variant="outline" disabled={referencesPending || referencesError} onClick={() => void beginImport('bulk')} className="w-full justify-start"><Icon name="upload" />{t('moreTools.importProcurements', 'Import procurements')}</Button>}
        {userId && canCreate && <Button variant="outline" disabled={referencesPending || referencesError} onClick={() => void beginImport('cycle')} className="w-full justify-start"><Icon name="upload" />{t('moreTools.importCycle', 'Import cycle data')}</Button>}
        {userId && canCreate && referencesPending && <div role="status">{t('references.loading', 'Loading references…')}</div>}
        {userId && canCreate && !referencesPending && referencesError && <div role="status">{t('references.error', "Couldn't refresh references.")} <Button variant="outline" onClick={() => void refreshReferences()}>{t('references.retry', 'Retry references')}</Button></div>}
      </MobileToolbarDisclosure>
        {canCreate && <span><Button variant="primary" onClick={() => navigate(fixedProjectId ? `/procurement/new?project=${encodeURIComponent(fixedProjectId)}` : '/procurement/new')}><Icon name="plus" />{t('newProcurement', 'New procurement')}</Button></span>}
    </div>
  );

  useEffect(() => {
    if (ready && all.length === 0 && realRole) {
      trackEmptyStateSeen('procurement-empty', realRole, 'procurement');
    }
  }, [all.length, ready, realRole]);
  const currentNeedsReasons = useMemo(
    () => (tab === 'needs-you' ? needsYouReasons : new Map<string, { result: NeedsYouResult['reason']; text: string }>()),
    [needsYouReasons, tab],
  );
  // O7: the tabs are the one place the scope counts live, so the money they hold rides in the tab label.
  const needsYouMoney = useMemo(() => tabMoney(totalsByCurrency(needsYouRows.map(({ row }) => row), realRole as ProcurementListRole, 'needs-you', new Map(needsYouRows.map(({ row, result }) => [row.id, result.reason]))), home), [needsYouRows, realRole, home]);
  const orphanMoney = useMemo(() => (canViewOrphans ? tabMoney(orphanTotals(orphanRows), home) : ''), [canViewOrphans, orphanRows, home]);
  const tabs: Array<{ key: ProcurementTab; label: string; count: number; money: string }> = useMemo(() => [
    { key: 'needs-you', label: t('tab.needsYou', 'Needs you'), count: needsYouRows.length, money: maySeePrices && linkedReady ? needsYouMoney : '' },
    { key: 'all', label: t('tab.all', 'All'), count: all.length, money: '' },
    ...(canSeeOrphans ? [{ key: 'orphans' as const, label: t('tab.orphans', 'Not in a procurement'), count: orphanRows.length, money: maySeePrices ? orphanMoney : '' }] : []),
  ], [all.length, canSeeOrphans, linkedReady, maySeePrices, needsYouMoney, needsYouRows.length, orphanMoney, orphanRows.length, t]);

  return (
    // L6: the All tab carries the total, so the title has no second count.
    <FigureScope>
    <ListPage
      title={title}
      embedded={embedded}
      headingLevel={embedded ? 2 : 1}
      count={ready && tab === 'orphans' ? orphanRows.length : undefined}
      total={ready && tab === 'orphans' ? orphanRows.length : undefined}
      help={help}
      primaryAction={primaryAction}
      layouts={fixedProjectId && tab !== 'orphans' ? {
        options: routeViewOptions,
        value: currentView,
        onChange: onViewChange,
        ariaLabel: t('view.label', 'Procurement view'),
      } : undefined}
      exportImport={fixedProjectId && tab !== 'orphans' ? {
        content: (
          <>
            <ExportButton rows={filtered} columns={exportColumns} entity="Procurement" label={t('moreTools.exportList', 'Export list')} className="w-full justify-start" />
            {userId && canCreate && <Button variant="outline" disabled={referencesPending || referencesError} onClick={() => void beginImport('bulk')} className="w-full justify-start"><Icon name="upload" />{t('moreTools.importProcurements', 'Import procurements')}</Button>}
            {userId && canCreate && <Button variant="outline" disabled={referencesPending || referencesError} onClick={() => void beginImport('cycle')} className="w-full justify-start"><Icon name="upload" />{t('moreTools.importCycle', 'Import cycle data')}</Button>}
            {userId && canCreate && referencesPending && <div role="status">{t('references.loading', 'Loading references…')}</div>}
            {userId && canCreate && !referencesPending && referencesError && <div role="status">{t('references.error', "Couldn't refresh references.")} <Button variant="outline" onClick={() => void refreshReferences()}>{t('references.retry', 'Retry references')}</Button></div>}
          </>
        ),
        onOpenChange: (open) => { if (open) setReferencesWanted(true); },
      } : undefined}
      searchConfig={fixedProjectId ? {
        value: search,
        onChange: (value) => urlFilters.setFilter('q', value),
        placeholder: t('search.short', 'Search'),
        ariaLabel: t('search.label', 'Search procurements'),
        searchSurface: 'procurement-list',
        module: 'procurement',
        resultCount: filtered.length,
      } : undefined}
      filterBuilder={fixedProjectId ? <ListFilterChips
        defs={filterBuilderDefs}
        values={{ status: statusValue, supplier: supplierId, raisedBy: raisedById, category: categoryValue }}
        onChange={handleBuilderFilters}
      /> : undefined}
      groupConfig={fixedProjectId ? {
        label: t('view.groupBy', 'Group by'),
        value: groupByValue,
        onChange: setProcurementGroupBy,
        options: procurementGroupOptions,
        hidden: currentView !== 'table',
      } : undefined}
      showing={fixedProjectId && ready ? { shown: filtered.length, total: tabRows.length } : undefined}
    >
      <div className="space-y-4">
        <FigureHiddenLine />
        {!mayOrder && !mayReadAllCases && (isEngineer || isProjectManager) && (
          <p className="text-sm text-muted-foreground">
            {isEngineer
              ? t('description.engineer', 'Track the procurements you raised, from request through payment.')
              : t('description.projectManager', 'Procurements for projects you manage, from request through payment.')}
          </p>
        )}
        <Tabs
          items={tabs.map(({ key, label, count, money }) => ({ value: key, label, count, detail: money || undefined }))}
          value={tab}
          onChange={setTab}
          ariaLabel={t('tabs.label', 'Procurement lists')}
          idBase="procurement-list-tabs"
          startAtFirst
          className="mb-0 min-w-0 gap-5"
        />

        {/* #2497: one filter bar, in one place, for all three views (and the same frame as the Projects list). */}
        {!fixedProjectId && tab !== 'orphans' && ready && (
          <Toolbar standalone data-testid="list-page-toolbar" className="mb-0">
            {/* Phone: the header has room only for its actions, so the switcher leads the filter row. */}
            {!isDesktop && <div className="w-full"><ViewToggle<ProcurementRouteView> options={routeViewOptions} value={currentView} onChange={onViewChange} ariaLabel={t('view.label', 'Procurement view')} /></div>}
            <FilterBar
              searchKey="q"
              searchLabel={t('search.label', 'Search procurements')}
              searchSurface="procurement-list"
              module="procurement"
              filters={procurementFilters}
              values={filterValues}
              onChange={handleFilterChange}
              onClear={clearFilters}
              shown={filtered.length}
              // Past one page the table's own foot carries the count ("Showing a–b of n"): one count line.
              total={currentView === 'table' && filtered.length > COMPANY_LIST_PAGE_SIZE ? undefined : tabRows.length}
              labels={{
                all: t('tab.all', 'All'),
                filters: t('filter.filters', 'Filters'),
              }}
            />
          </Toolbar>
        )}
        {tab !== 'orphans' && ready && selectedStageLabel && currentView !== 'table' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">{t('stage.filterActive', { stage: selectedStageLabel, defaultValue: '{{stage}} stage' })}<Button variant="ghost" size="sm" onClick={() => updateQuery({ stage: null })}>{t('clear', 'Clear')}</Button></div>
        )}

        <div id={tabPanelId('procurement-list-tabs', tab)} role="tabpanel" aria-labelledby={tabId('procurement-list-tabs', tab)}>
          {tab !== 'orphans' && !isEngineer && linkedDocuments.isError && <ListState variant="error" title={tProcurement('linkedDocuments.error', "Couldn't load linked accounting documents")} onRetry={() => void linkedDocuments.refetch()} />}
          {tab !== 'orphans' && !isEngineer && linkedDocuments.isPending && <ListState variant="loading" rows={4} />}
          {isPending && <div className="rounded-lg border border-border bg-card"><ListState variant="loading" shape="table" columns={6} rows={6} /></div>}

          {(isError || (!isPending && !data)) && (
            <ListState variant="error" title={t('error.title', "Couldn't load procurements")} sub={t('error.sub', 'Reload the list to try again.')} onRetry={() => void refetch()} />
          )}

          {ready && tab === 'orphans' && (
            orphanQuery.isPending ? <div className="rounded-lg border border-border bg-card"><ListState variant="loading" shape="table" rows={5} /></div>
              : orphanQuery.isError ? <ListState variant="error" title={t('orphans.error', "Couldn't load documents not in a procurement")} onRetry={() => void orphanQuery.refetch()} />
                : orphanRows.length === 0 ? <ListState variant="empty" icon="table" title={t('orphans.empty.title', 'Every accounting-system document is in a procurement')} sub={t('orphans.empty.sub', 'New documents appear here after the next sync.')} action={{ label: t('tab.needsYou', 'Needs you'), onClick: () => setTab('needs-you') }} />
                  : projectQueryForOrphans.isPending ? <div className="rounded-lg border border-border bg-card"><ListState variant="loading" shape="table" rows={5} /></div>
                    : projectQueryForOrphans.isError || projectQueryForOrphans.data === undefined
                      ? <ListState
                        variant="error"
                        title={t('orphans.projectsError', "Couldn't load project names")}
                        sub={t('orphans.projectsErrorSub', 'Retry before reviewing project references.')}
                        onRetry={() => void projectQueryForOrphans.refetch()}
                      />
                      : <Card className="overflow-hidden"><ErpOrphansSection rows={orphanRows} canLink={may('create', 'erpPurchaseLink')} projectNames={projectNames} /></Card>
          )}

          {ready && tab !== 'orphans' && all.length === 0 && (
            <ListState
              variant="empty"
              icon="cart"
              title={isEngineer ? t('empty.engineer.title', "You haven't raised any procurements yet") : t('empty.title', 'No procurements yet')}
              sub={t('procurement:procurement.empty.scopeNote', 'Purchases recorded only in the accounting system are not listed here.')}
              action={canCreate ? { label: t('newProcurement', 'New procurement'), onClick: () => navigate(fixedProjectId ? `/procurement/new?project=${encodeURIComponent(fixedProjectId)}` : '/procurement/new') } : undefined}
            />
          )}

          {ready && tab === 'needs-you' && all.length > 0 && tabRows.length === 0 && (
            <ListState variant="empty" icon="check" title={t('needsYou.empty.title', 'Nothing needs your attention')} sub={t('needsYou.empty.sub', 'You are up to date on the procurements in your scope.')} action={{ label: t('tab.all', 'All procurements'), onClick: () => setTab('all') }} />
          )}

          {ready && tab !== 'orphans' && currentView !== 'table' && all.length > 0 && tabRows.length > 0 && filtered.length === 0 && (
            <ListState variant="empty" title={t('noMatch.title', 'No procurements match these filters')} sub={t('noMatch.sub', 'Clear a filter or change the search to see more procurements.')} action={{ label: t('noMatch.clear', 'Clear filters'), onClick: clearFilters }} />
          )}

          {ready && tab !== 'orphans' && currentView !== 'table' && !maySeePrices && <WithheldPrice />}

          {ready && tab !== 'orphans' && filtered.length > 0 && currentView === 'board' && (
            <ProcurementBoard procurements={filtered} onOpen={onOpen} viewerRole={realRole as ProcurementListRole} needsYouReasons={currentNeedsReasons} homeCurrency={home} />
          )}

          {ready && tab !== 'orphans' && filtered.length > 0 && currentView === 'grouped' && (
            <ProcurementGroupedView rows={filtered} role={realRole as ProcurementListRole} reasonText={reasonText} />
          )}

          {ready && tab !== 'orphans' && tabRows.length > 0 && currentView === 'table' && (
            <ProcurementBlock
              rowFilter={rowFilter}
              rowOrder={tab === 'needs-you' ? needsYouOrder : undefined}
              groupBy={fixedProjectId && groupByValue !== 'none' ? procurementGroupLabel : undefined}
              groupOrder={fixedProjectId && groupByValue !== 'none' ? procurementGroupOrder : undefined}
              groupLabel={fixedProjectId && groupByValue !== 'none' ? (label) => <>
                {label}<span className="ml-2 font-normal text-muted-foreground">{procurementGroupCounts.get(label) ?? 0}</span>
              </> : undefined}
              showCreate={false}
              filtersOutside
              onClearFilters={clearFilters}
            />
          )}
        </div>

        {/* Position figures come after the rows that wait on the person (screen rule: order). */}
        {ready && maySeePrices && (
          <ProcurementKpiRow rows={all} role={realRole as ProcurementListRole} />
        )}

        {importKind === 'bulk' && userId && canCreate && <ImportWizard descriptor={importDescriptor} onClose={(didImport) => { setImportKind(null); if (didImport) void refetch(); }} />}
        {importKind === 'cycle' && userId && canCreate && (
          <ProcurementCycleImportWizard
            requestedById={userId}
            projectLookup={cycleProjectLookup}
            vendorLookup={cycleSupplierLookup}
            onClose={(didImport) => {
              setImportKind(null);
              if (didImport) void refetch();
            }}
          />
        )}
      </div>
    </ListPage>
    </FigureScope>
  );
};

export default ProcurementPage;
