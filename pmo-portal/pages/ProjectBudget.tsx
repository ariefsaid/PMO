import { isStaleRefusal } from '@/src/lib/staleRefusal';
import { useBudgetFirstContent } from './project-detail/BudgetFirstContentContext';
import { DisclosurePanel } from '@/src/components/blocks/DisclosurePanel';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { budgetLeftAfterOrders } from '@/src/lib/projectFinances';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import React, { useState, useMemo, useCallback } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useNearViewport } from '@/src/hooks/useNearViewport';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  useBudgetVersions,
  useBudgetMutations,
  useBudgetArchiveTargets,
  useBudgetDistribution,
} from '@/src/hooks/useBudget';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useProfileNames } from '@/src/hooks/useProfileNames';
import { useProjectProcurements } from '@/src/hooks/useProcurements';
import { useErpnextBinding } from '@/src/hooks/useErpnextBinding';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatDay, formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { formatBudgetAmount, formatBudgetTile } from './project-detail/budget/budgetMoney';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatExactCents, parseExactCents } from '@/src/lib/exactDecimal';
import { yearsInSpan } from '@/src/lib/budget/budgetDistribution';
import { staleDistributionBasis } from '@/src/lib/budget/distributionStaleness';
import { TaxBasisLabel, ProgressBar } from '@/src/components/blocks/figures';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { Drawer } from '@/src/components/templates/Drawer';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import type { BudgetDistributionPlan, BudgetVersionWithItems } from '@/src/lib/db/budgets';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { useBudgetPosition } from '@/src/hooks/useProjectPosition';
import { useBudgetUsed } from '@/src/hooks/useBudgetUsed';
import { useFxIdrRate } from '@/src/hooks/useFxIdrRate';
import { idrPosition } from '@/src/lib/budget/idrPosition';
import { claimsOnOpenOrders, ordersBesideSpending } from '@/src/lib/budget/wholeBudgetInputs';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { formatFxEquivalent, formatIdrApprox, fxRateCaption, fxRateSourceNote } from '@/src/lib/fxEquivalent';
import { useOdooProjectActuals } from '@/src/hooks/useOdooLedger';
import { buildBudgetSummaryRows, hasUncategorizedPurchase, resolveProjectCommitment, UNCATEGORIZED, type BudgetSummaryRow } from '@/src/lib/budget/budgetModel';
import { budgetFindings, type BudgetFinding, type BudgetStatusKey } from '@/src/lib/budget/budgetFindings';
import { Constants } from '@/src/lib/supabase/database.types';
import type { BudgetProjectionExport } from '@/src/lib/budget/budgetProjectionExport';
import { PiggyBankIcon, ReceiptIcon, ShoppingCartIcon, WalletIcon } from 'lucide-react';
import BudgetBoard, { type BudgetBoardFinding, type BudgetBoardRow, type BudgetTile } from './project-budget/BudgetBoard';
import { leftTileTone } from './project-budget/leftTileTone';
import type { DistributionReadinessStatus, DistributionSourceWitness } from './project-budget/DistributionGrid';
import type { BudgetModeSwitchRequest } from './project-budget/BudgetModeSwitchDialog';
import { useBudgetReadiness } from './project-budget/BudgetReadiness';
import { useBudgetVersionActions } from './project-budget/BudgetVersionActions';
import type { BudgetPushStatusRow } from '@/src/lib/repositories/budgetProjection';
import { repositories } from '@/src/lib/repositories';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { statusLabel } from '@/src/lib/status/statusMap';

import { DataTable, type Column, type RowMenuItem, MenuButton } from '@/src/components/templates/table';
const BudgetVersionsDrawer = lazyWithPreload(() => import('./project-detail/budget/BudgetVersionsDrawer'));
const BudgetErpNotice = lazyWithPreload(() => import('./project-detail/budget/BudgetErpNotice'));
const BudgetProjection = lazyWithPreload(() => import('./BudgetProjection'));
const AttributedSpendingNote = lazyWithPreload(() => import('./project-detail/AttributedSpendingNote').then((m) => ({ default: m.AttributedSpendingNote })));
const BudgetLineItemEditor = lazyWithPreload(() => import('./project-budget/BudgetLineItemEditor'));
const BudgetPasteRowsDialog = lazyWithPreload(() => import('./project-budget/BudgetPasteRowsDialog'));
const BudgetModeSwitchDialog = lazyWithPreload(() => import('./project-budget/BudgetModeSwitchDialog'));
const DistributionGrid = lazyWithPreload(() => import('./project-budget/DistributionGrid'));
const BudgetOdooActuals = lazyWithPreload(() => import('./project-detail/budget/BudgetOdooActuals').then((m) => ({ default: m.BudgetOdooActuals })));
const BudgetSpendingRecords = lazyWithPreload(() => import('./project-detail/budget/BudgetSpendingRecords').then((m) => ({ default: m.BudgetSpendingRecords })));
const BudgetOdooCategoryLines = lazyWithPreload(() => import('./project-detail/budget/BudgetOdooActuals').then((m) => ({ default: m.BudgetOdooCategoryLines })));
// ---------------------------------------------------------------------------
// Main page component (NFR-BV-UI-001)
// ---------------------------------------------------------------------------
interface ProjectBudgetProps {
  projectId: string;
  project: ProjectWithRefs;
}

type AuthoringRecoveryKind = 'saved-read-failed' | 'saved-changed' | 'stale-read-failed' | 'stale-rejected' | 'uncertain' | 'rereview';

interface AuthoringSnapshotExpectation {
  projectId: string;
  versionNumber: number;
  mode: 'whole_project' | 'per_year';
  lines: DistributionSourceWitness[];
  distribution: BudgetDistributionPlan | null;
}

interface AuthoringRecovery {
  kind: AuthoringRecoveryKind;
  versionId: string;
  expected?: AuthoringSnapshotExpectation;
  /** The grid's opened copy is no longer the saved one (#3797): the review loads the saved distribution into the grid. */
  reloadGrid?: boolean;
}

interface AuthoringRefreshResult {
  status: 'current' | 'changed' | 'failed';
}

function sourceWitnesses(version: BudgetVersionWithItems): DistributionSourceWitness[] | null {
  const lines = version.line_items.map((line) => {
    const cents = parseExactCents(String(line.budgeted_amount));
    if (cents === null) return null;
    return {
      id: line.id,
      category: line.category,
      budgeted_amount: formatExactCents(cents),
      fiscal_year: line.fiscal_year ?? null,
    };
  });
  if (lines.some((line) => line === null)) return null;
  return (lines as DistributionSourceWitness[]).sort((left, right) => left.id.localeCompare(right.id));
}

function canonicalBudgetPlan(plan: BudgetDistributionPlan | null): string {
  if (!plan) return 'null';
  const { updatedAt: _version, ...content } = plan;   // the save time is not part of what a plan says
  const rows = [...plan.rows].sort((left, right) => left.category.localeCompare(right.category) || left.ordinal - right.ordinal || left.fiscal_year.localeCompare(right.fiscal_year));
  const sortKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, sortKeys(entry)]));
  };
  return JSON.stringify(sortKeys({ ...content, rows }));
}

function expectedModeSnapshot(request: BudgetModeSwitchRequest, projectId: string, versionNumber: number): AuthoringSnapshotExpectation {
  const assignmentById = new Map(request.assignments.map((assignment) => [assignment.id, assignment.fiscal_year]));
  const lines = request.expectedLines.map((line) => ({
    id: line.id,
    category: line.category,
    budgeted_amount: line.budgeted_amount,
    fiscal_year: request.targetMode === 'whole_project' ? null : assignmentById.get(line.id) ?? null,
  })).sort((left, right) => left.id.localeCompare(right.id));
  return { projectId, versionNumber, mode: request.targetMode, lines, distribution: null };
}

const ProjectBudget: React.FC<ProjectBudgetProps> = ({ projectId, project }) => {
  const { t, i18n } = useTranslation('finance');
  const { toast } = useToast();
  const can = usePermission();
  const { realRole } = useEffectiveRole();
  const canWrite = can('edit', 'budgetLine');
  // Paste rows creates lines, so it needs create AND edit on the real session role (impersonation is view-only).
  const canPaste = can('create', 'budgetLine') && can('edit', 'budgetLine');
  const canReadMoney = can('view', 'salesInvoice');
  const canReadProcurements = can('view', 'procurement');
  const canManageAccounting = can('manage', 'orgAccounting');
  // #1402 scopes ERP push status to Finance and Admin.
  const canViewBudgetEnforcement = realRole === 'Admin' || realRole === 'Finance';
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const { ready: budgetContentReady, markReady: markBudgetContentReady } = useBudgetFirstContent();
  const usersQuery = useProfileNames(useAfterFirstData() && budgetContentReady);
  // #1507 S7 (FR-ODA-052): an Odoo-ledger project with no linked cost account shows no actual cost rather than a zero.
  const odooActuals = useOdooProjectActuals(projectId, budgetContentReady);
  const currentUserId = currentUser?.id ?? null;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedForecast = searchParams.get('budgetView') === 'forecast';
  const setBudgetView = (nextView: 'actual' | 'forecast') => {
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    if (nextView === 'forecast') next.set('budgetView', 'forecast');
    else next.delete('budgetView');
    setSearchParams(next, { replace: true });
  };
  const openCategory = (row: BudgetSummaryRow) => {
    if (isNotSplitRow(row)) return; // A display-only remainder has no category drawer.
    if (opensPurchases(row)) {
      void navigate(`/projects/${encodeURIComponent(projectId)}/procurement?category=none`);
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.set('open', row.category);
    setSearchParams(next);
  };
  const closeCategory = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
  };

  const versionsQuery = useBudgetVersions(projectId);
  React.useEffect(() => {
    if (budgetContentReady || versionsQuery.isPending) return;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(markBudgetContentReady); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [budgetContentReady, versionsQuery.isPending, markBudgetContentReady]);
  const mutations = useBudgetMutations(projectId);
  const position = useBudgetPosition(project, true, { refetchOnMount: false, secondaryEnabled: budgetContentReady });
  // The PMO ledger makes Forecast available independently of an ERP binding. If the position
  // fails or is not PMO, retain the binding read and its existing availability rule.
  const erpBindingQuery = useErpnextBinding(budgetContentReady && !position.budgetPositionPending && position.ledgerBasis !== 'pmo');
  const { t: tCommon } = useTranslation(['common', 'finance']);
  const idrRate = useFxIdrRate();
  const budgetUsed = useBudgetUsed(project, budgetContentReady);
  const procurementsQuery = useProjectProcurements(canReadProcurements && budgetContentReady ? projectId : null);
  const [versionsRef, versionsNear] = useNearViewport();
  const [enforcementOpened, setEnforcementOpened] = useState(false);
  const pushStatusQuery = useQuery<BudgetPushStatusRow[]>({
    queryKey: ['budget-push-status', projectId],
    queryFn: () => import('@/src/lib/repositories/budgetProjection').then((m) => m.fetchBudgetPushStatus(projectId)),
    enabled: budgetContentReady && canViewBudgetEnforcement && Boolean(projectId) && versionsNear
      && (versionsQuery.data ?? []).some((version) => version.status === 'Active'),
  });

  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsSeen, setVersionsSeen] = useState(false);
  React.useEffect(() => { if (versionsOpen) setVersionsSeen(true); }, [versionsOpen]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [draftEditorOpen, setDraftEditorOpen] = useState(false);
  const [editorSeen, setEditorSeen] = useState(false);
  React.useEffect(() => { if (draftEditorOpen) setEditorSeen(true); }, [draftEditorOpen]);
  const [hasOpenEditorBuffers, setHasOpenEditorBuffers] = useState(false);
  const [hasUnsavedEditorChanges, setHasUnsavedEditorChanges] = useState(false);
  const [pasteDirty, setPasteDirty] = useState(false);
  const [starterInput, setStarterInput] = useState(false);
  const [starterGeneration, setStarterGeneration] = useState(0);   // a new value drops the typed starter rows (#2426)
  const [editorGeneration, setEditorGeneration] = useState(0);
  const [pendingLeave, setPendingLeave] = useState<{ leave: () => void; stay: () => void } | null>(null);
  const [pasteTargetId, setPasteTargetId] = useState<string | null>(null);
  const pasteOpen = pasteTargetId !== null;
  const hasOpenLineBuffers = hasOpenEditorBuffers || pasteOpen;
  const [selectedRows, setSelectedRows] = useState<Set<string>>(() => new Set());
  const [modeSwitchOpen, setModeSwitchOpen] = useState(false);
  const [modeSwitchStaleNonce, setModeSwitchStaleNonce] = useState(0);
  const [gridLoads, setGridLoads] = useState(0);   // a new value mounts the distribution grid again, from the saved distribution
  const [distributionReadiness, setDistributionReadiness] = useState<{ versionId: string | null; status: DistributionReadinessStatus }>({ versionId: null, status: 'loading' });
  const [authoringRecovery, setAuthoringRecovery] = useState<AuthoringRecovery | null>(null);
  const [authoringRefreshPending, setAuthoringRefreshPending] = useState(false);
  const authoringRefreshNeeded = authoringRecovery !== null;

  const versions = useMemo<BudgetVersionWithItems[]>(
    () => (versionsQuery.data ?? []) as BudgetVersionWithItems[],
    [versionsQuery.data],
  );
  const activeVersion = versions.find((version) => version.status === 'Active');
  const approvedBudgetYears = useMemo(() => activeVersion?.budget_mode === 'per_year'
    ? [...new Set(activeVersion.line_items.flatMap((line) => line.fiscal_year ? [line.fiscal_year] : []))]
    : [], [activeVersion]);
  const draftVersion = versions.find((version) => version.status === 'Draft');
  const draftMode = draftVersion?.budget_mode === 'whole_project' ? 'whole_project' : 'per_year';
  const budgetDistributionQuery = useBudgetDistribution(
    projectId,
    budgetContentReady && draftVersion?.budget_mode === 'whole_project' ? draftVersion.id : undefined,
  );
  // FR-022: read-only look at the Active whole-project plan; nothing here writes or pushes.
  const activeDistributionQuery = useBudgetDistribution(
    projectId,
    budgetContentReady && activeVersion?.budget_mode === 'whole_project' ? activeVersion.id : undefined,
  );
  const archiveTargetsQuery = useBudgetArchiveTargets(
    versions.map((version) => version.id),
    budgetContentReady && versions.some((version) => version.status === 'Archived'),
  );
  const archiveTargetsLoading = archiveTargetsQuery.isPending || (archiveTargetsQuery.isFetching && (archiveTargetsQuery.isError || !archiveTargetsQuery.data));
  const archiveTargets = archiveTargetsQuery.data ?? [];
  const pushedActiveGrains = new Set(
    archiveTargets.flatMap((target) => {
      const matchingActiveVersion = versions.find((version) =>
        version.id === target.budget_version_id &&
        version.status === 'Active' &&
        version.activated_at === target.activated_at_witness,
      );
      if (
        !matchingActiveVersion || target.budget_intent !== 'ensure' || target.push_state !== 'pushed' ||
        target.erp_cancelled_at !== null || target.erp_docstatus === 2
      ) return [];
      return [JSON.stringify([target.erp_account, target.fiscal_year])];
    }),
  );
  const archivedLiveTargets = archiveTargets.filter((target) =>
    versions.some((version) => version.id === target.budget_version_id && version.status === 'Archived') &&
    typeof target.erp_budget_name === 'string' && target.erp_budget_name.trim() !== '' &&
    target.erp_cancelled_at === null && target.erp_docstatus !== 2 &&
    !pushedActiveGrains.has(JSON.stringify([target.erp_account, target.fiscal_year])),
  );
  const hasActiveErpBinding = erpBindingQuery.data?.status === 'active';
  // #2325: with no accounting system the comparison reads PMO's own paid purchases, so it needs no ERP binding.
  const canOpenForecast = hasActiveErpBinding || position.ledgerBasis === 'pmo';
  const view = requestedForecast && canOpenForecast && activeVersion ? 'forecast' : 'actual';
  // #2325: on PMO's own figures the per-category Spent is the comparison's paid-purchases column (get_budget_comparison, All
  // years): the same read and cache key as the Forecast view, so no second call. Paid purchases with no category are
  // not read here: the Uncategorized row takes them from the project finances (uncategorizedSpent below), once.
  const pmoBasis = position.ledgerBasis === 'pmo';
  const pmoSpendQuery = useQuery({
    queryKey: ['budget-comparison', currentUser?.org_id, projectId, activeVersion?.id, JSON.stringify({ kind: 'all' })],
    queryFn: () => import('@/src/lib/repositories/budgetProjection').then((m) => m.fetchBudgetComparison(projectId, null)),
    enabled: Boolean(budgetContentReady && pmoBasis && currentUser?.org_id && activeVersion),
  });
  const pmoSpendRows = pmoBasis && !pmoSpendQuery.isError && pmoSpendQuery.data?.length
    ? pmoSpendQuery.data.filter((row) => row.category !== null).map((row) => ({ category: row.category as string, actual: row.recorded }))
    : null;
  // Per category, the paid claims that an open order holds already (OD-DP-2). The position above reads the same project finances.
  const financesQuery = useProjectFinances(projectId, { enabled: budgetContentReady && pmoBasis });
  const claimsOnOrders = new Map(((financesQuery.data?.actuals.categories ?? []) as { category: string; claims_on_orders?: string }[])
    .map((row) => [row.category, row.claims_on_orders]));
  const orderedVersions = [...versions].sort((a, b) => a.version - b.version);
  const selectedVersion = view === 'forecast'
    ? activeVersion
    : versions.find((version) => version.id === selectedVersionId) ?? activeVersion ?? draftVersion ?? orderedVersions.at(-1);
  // A target change drops the paste preview: it was reviewed against one Draft only.
  const pasteTargetChanged = pasteTargetId !== null && !(selectedVersion?.id === pasteTargetId && selectedVersion.status === 'Draft');
  React.useEffect(() => { if (pasteTargetChanged) setPasteTargetId(null); }, [pasteTargetChanged]);

  const distributionReadinessStatus: DistributionReadinessStatus = draftMode !== 'whole_project'
    ? 'current'
    : budgetDistributionQuery.isError
      ? 'error'
      : budgetDistributionQuery.isPending || budgetDistributionQuery.isFetching
        ? 'loading'
        : distributionReadiness.versionId === draftVersion?.id
          ? distributionReadiness.status
          : budgetDistributionQuery.data
            ? 'stale'
            : 'absent';
  const acceptDistributionReadiness = useCallback((readiness: { versionId: string; status: DistributionReadinessStatus }) => {
    setDistributionReadiness((current) => current.versionId === readiness.versionId && current.status === readiness.status
      ? current
      : readiness);
  }, []);
  const distributionDirty = draftMode === 'whole_project' && distributionReadiness.versionId === draftVersion?.id &&
    ['dirty', 'invalid', 'saving'].includes(distributionReadiness.status);
  const unsavedBudgetChanges = hasUnsavedEditorChanges || pasteDirty || distributionDirty;
  const guardLeave = useUnsavedChangesGuard({
    dirty: unsavedBudgetChanges,
    guardHistory: true,
    onBlocked: (leave, stay) => setPendingLeave({ leave, stay }),
  });

  const { readinessMessages, canConfirmActivation, canActivate, canReturn, activateBlockedReason, soleOperator, activationPrecheckQuery } = useBudgetReadiness(draftVersion, currentUserId, hasOpenLineBuffers, distributionReadinessStatus, budgetContentReady);

  const { newVersionForm, showNewVersionForm, setShowNewVersionForm, pendingConfirm, budgetConfirm, requestActivate, requestReturn, requestResubmit, requestClone, requestArchive, requestDeleteDraft, requestDeleteLineItem } = useBudgetVersionActions({ projectId, versions, draftVersion, canActivate, canReturn, canConfirmActivation, hasOpenLineBuffers, soleOperator, activateBlockedReason, readinessMessages, archiveTargetsQuery, activationPrecheckQuery, mutations, setSelectedVersionId, setDraftEditorOpen, setBudgetView });

  const fiscalYears = activationPrecheckQuery.data?.fiscalYears ?? null;
  const fiscalYearNames = (() => {
    if (!project.start_date || !fiscalYears) return [];
    try {
      return yearsInSpan(project.start_date, project.end_date, fiscalYears).map((year) => year.name);
    } catch {
      return [];
    }
  })();
  const staleActivePlan = activeVersion && activeDistributionQuery.data
    ? staleDistributionBasis(activeDistributionQuery.data.basis, project.start_date ?? null, project.end_date ?? null, fiscalYears)
    : null;
  const modeSwitchContextKey = JSON.stringify([
    modeSwitchStaleNonce,
    draftVersion?.id,
    draftMode,
    currentUserId,
    realRole,
    canWrite,
    project.start_date,
    project.end_date,
    fiscalYears,
    draftVersion?.line_items.map((line) => [line.id, line.category, String(line.budgeted_amount), line.fiscal_year]),
  ]);
  const refreshAuthoringSnapshot = async (versionId: string, expected?: AuthoringSnapshotExpectation): Promise<AuthoringRefreshResult> => {
    const results = await Promise.allSettled([
      versionsQuery.refetch(),
      activationPrecheckQuery.refetch(),
      queryClient.fetchQuery({
        queryKey: ['budget-distribution', currentUser?.org_id, projectId, versionId],
        queryFn: () => repositories.budget.getDistribution(versionId),
        staleTime: 0,
      }),
    ]);
    const healthy = results.every((result) => result.status === 'fulfilled' && !(
      typeof result.value === 'object' && result.value !== null && 'isError' in result.value && result.value.isError
    ));
    if (!healthy) return { status: 'failed' };
    const versionsRead = results[0].status === 'fulfilled' ? results[0].value as { data?: unknown } : undefined;
    const precheckRead = results[1].status === 'fulfilled' ? results[1].value as { data?: unknown } : undefined;
    const distributionRead = results[2].status === 'fulfilled' ? results[2].value as BudgetDistributionPlan | null : undefined;
    if (!Array.isArray(versionsRead?.data) || precheckRead?.data === undefined || distributionRead === undefined) {
      return { status: 'failed' };
    }
    if (!expected) return { status: 'current' };

    const refreshedVersion = (versionsRead.data as BudgetVersionWithItems[]).find((version) => version.id === versionId);
    const refreshedSource = refreshedVersion ? sourceWitnesses(refreshedVersion) : null;
    if (!refreshedVersion || refreshedVersion.project_id !== expected.projectId || refreshedVersion.version !== expected.versionNumber ||
      refreshedVersion.status !== 'Draft' || refreshedVersion.budget_mode !== expected.mode ||
      refreshedSource === null || JSON.stringify(refreshedSource) !== JSON.stringify(expected.lines) ||
      canonicalBudgetPlan(distributionRead) !== canonicalBudgetPlan(expected.distribution)) {
      return { status: 'changed' };
    }
    return { status: 'current' };
  };
  const retryAuthoringRefresh = async () => {
    if (!authoringRecovery) return;
    setAuthoringRefreshPending(true);
    try {
      const refreshed = await refreshAuthoringSnapshot(authoringRecovery.versionId, authoringRecovery.expected);
      if (refreshed.status === 'failed') {
        if (authoringRecovery.kind === 'stale-read-failed') setAuthoringRecovery({ ...authoringRecovery, kind: 'stale-read-failed' });
        return;
      }
      if (authoringRecovery.kind === 'saved-read-failed' && refreshed.status === 'current') {
        setAuthoringRecovery(null);
        setGridLoads((current) => current + 1);
        toast(t('projectDetail.budget.budgetRefreshComplete', 'Budget data is current again.'), undefined, 'success');
        return;
      }
      setAuthoringRecovery({ kind: refreshed.status === 'changed' && authoringRecovery.expected ? 'saved-changed' : 'rereview', versionId: authoringRecovery.versionId, reloadGrid: authoringRecovery.reloadGrid });
      setDraftEditorOpen(true);
    } finally {
      setAuthoringRefreshPending(false);
    }
  };
  const changeDraftMode = async (request: BudgetModeSwitchRequest) => {
    const { versionId, targetMode, expectedLines, assignments } = request;
    const expected = expectedModeSnapshot(request, projectId, draftVersion?.id === versionId ? draftVersion.version : -1);
    try {
      await mutations.switchDraftMode.mutateAsync({ versionId, targetMode, expectedLines, assignments });
      setModeSwitchOpen(false);
      setAuthoringRecovery({ kind: 'saved-read-failed', versionId, expected });
      setDraftEditorOpen(true);
      const refreshed = await refreshAuthoringSnapshot(versionId, expected);
      if (refreshed.status === 'failed') return;
      if (refreshed.status === 'changed') {
        setAuthoringRecovery({ kind: 'saved-changed', versionId, expected });
        setDraftEditorOpen(true);
        return;
      }
      setAuthoringRecovery(null);
      toast(t('projectDetail.budget.modeChanged', 'Budget mode changed'), undefined, 'success');
    } catch (error) {
      if ((error as { code?: string })?.code === '40001') {
        setModeSwitchOpen(false);
        setDraftEditorOpen(true);
        setAuthoringRecovery({ kind: 'stale-read-failed', versionId });
        const refreshed = await refreshAuthoringSnapshot(versionId);
        setAuthoringRecovery({ kind: refreshed.status === 'failed' ? 'stale-read-failed' : 'stale-rejected', versionId });
        setModeSwitchStaleNonce((current) => current + 1);
        return;
      }
      if (!(error as { code?: string })?.code) {
        setModeSwitchOpen(false);
        setDraftEditorOpen(true);
        setAuthoringRecovery({ kind: 'uncertain', versionId });
        return;
      }
      const { headline, detail } = classifyMutationError(error);
      toast(headline, detail, 'warning');
    }
  };
  const saveDistribution = async (plan: BudgetDistributionPlan, source: DistributionSourceWitness[], openedUpdatedAt?: string) => {
    if (!draftVersion) return false;
    const expected: AuthoringSnapshotExpectation = {
      projectId,
      versionNumber: draftVersion.version,
      mode: 'whole_project',
      lines: source,
      distribution: plan,
    };
    try {
      await mutations.saveDistribution.mutateAsync({ versionId: draftVersion.id, plan, openedUpdatedAt });
      setAuthoringRecovery({ kind: 'saved-read-failed', versionId: draftVersion.id, expected });
      setDraftEditorOpen(true);
      const refreshed = await refreshAuthoringSnapshot(draftVersion.id, expected);
      if (refreshed.status === 'failed') return false;
      if (refreshed.status === 'changed') {
        setAuthoringRecovery({ kind: 'saved-changed', versionId: draftVersion.id, expected });
        setDraftEditorOpen(true);
        return false;
      }
      setAuthoringRecovery(null);
      toast(t('projectDetail.budget.distributionSavedToast', 'Fiscal-year distribution saved'), undefined, 'success');
      return true;
    } catch (error) {
      // 40001: the source lines moved. SAV_CHANGED (#3797): a colleague saved a distribution since this one was opened. Both read the budget again.
      if ((error as { code?: string })?.code === '40001' || isStaleRefusal(error)) {
        setDraftEditorOpen(true);
        const reloadGrid = isStaleRefusal(error);
        setAuthoringRecovery({ kind: 'stale-read-failed', versionId: draftVersion.id, reloadGrid });
        const refreshed = await refreshAuthoringSnapshot(draftVersion.id);
        setAuthoringRecovery({ kind: refreshed.status === 'failed' ? 'stale-read-failed' : 'stale-rejected', versionId: draftVersion.id, reloadGrid });
        setModeSwitchStaleNonce((current) => current + 1);
        return false;
      }
      if (!(error as { code?: string })?.code) {
        setDraftEditorOpen(true);
        setAuthoringRecovery({ kind: 'uncertain', versionId: draftVersion.id });
        return false;
      }
      const { headline, detail } = classifyMutationError(error);
      toast(headline, detail, 'warning');
      return false;
    }
  };

  const authoringRecoveryMessage = authoringRecovery ? (() => {
    switch (authoringRecovery.kind) {
      case 'saved-read-failed': return t('projectDetail.budget.authoringSavedReadFailed', 'A change was saved, but a selected budget read failed. Refresh to reconcile the saved version and distribution before another write.');
      case 'saved-changed': return t('projectDetail.budget.authoringSavedChanged', 'The change was saved, but the refreshed draft differs from what you reviewed. Review the current draft before continuing.');
      case 'stale-read-failed': return t('projectDetail.budget.authoringStaleReadFailed', 'The server rejected this change because the draft changed; it was not saved. The current draft could not be refreshed. Retry the read before reviewing it.');
      case 'stale-rejected': return t('projectDetail.budget.authoringStaleRejected', 'The server rejected this change because the draft changed; it was not saved. Review the current draft before trying again.');
      case 'uncertain': return t('projectDetail.budget.authoringOutcomeUncertain', 'The save outcome is uncertain. Refresh budget data before deciding what to do; no write was retried.');
      case 'rereview': return t('projectDetail.budget.authoringRereviewRequired', 'The current budget data is loaded. Review the draft before continuing.');
    }
  })() : null;
  const authoringRecoveryNotice = authoringRecovery && authoringRecoveryMessage ? (
    <StatusNotice tone="warning" flow role="alert" data-testid="budget-authoring-recovery">
      <p>{authoringRecoveryMessage}</p>
      {['saved-read-failed', 'stale-read-failed', 'uncertain'].includes(authoringRecovery.kind) ? (
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void retryAuthoringRefresh()} disabled={authoringRefreshPending}>
          {authoringRefreshPending ? t('projectDetail.budget.budgetRefreshPending', 'Refreshing…') : t('projectDetail.budget.retryBudgetRefresh', 'Refresh budget data')}
        </Button>
      ) : (
        <Button variant="outline" size="sm" className="mt-2" onClick={() => {
          setSelectedVersionId(authoringRecovery.versionId);
          setDraftEditorOpen(true);
          setModeSwitchStaleNonce((current) => current + 1);
          if (authoringRecovery.reloadGrid || authoringRecovery.kind === 'saved-changed') setGridLoads((current) => current + 1);
          setAuthoringRecovery(null);
        }}>
          {t('projectDetail.budget.reviewCurrentDraft', 'Review current draft')}
        </Button>
      )}
    </StatusNotice>
  ) : null;

  // #2197: this page shows no figure from the budget total read, only from the versions, so it neither reads the total nor waits for it (E03-REQ-33).
  if (versionsQuery.isPending) {
    return <div data-first-content="pending" data-testid="budget-loading" className="space-y-3">{authoringRecoveryNotice}<ListState variant="loading" shape="detail" rows={4} /></div>;
  }
  if (versionsQuery.isError) {
    return (
      <div data-first-content="ready" className="space-y-3">
        {authoringRecoveryNotice}
        <ListState
          variant="error"
          section={t('projectDetail.budget.title', 'Project budget')}
          onRetry={() => {
            if (authoringRecovery) void retryAuthoringRefresh();
            else {
              void versionsQuery.refetch();
            }
          }}
        />
      </div>
    );
  }

  const canSeeActuals = budgetContentReady && canReadMoney && position.canSeeActual && !odooActuals.unlinked;
  const canSeeCommitments = canReadMoney && canReadProcurements && !procurementsQuery.isPending && !procurementsQuery.isError;
  const summaryRows = selectedVersion && canReadMoney ? buildBudgetSummaryRows({
    lines: selectedVersion.line_items,
    actuals: pmoSpendRows ?? position.spendRows ?? position.rows,
    procurements: procurementsQuery.data,
    canReadProcurements: canSeeCommitments,
    currency: project.currency,
    ...(position.uncategorized ? { uncategorizedSpent: position.uncategorized.amount } : {}),
  }) : [];
  const selectedCurrency = selectedVersion?.currency || project.currency;
  // #2066: every figure carries its own currency (the Odoo spend in the Odoo company's, the budget in its version's, commitments in the project's); Left needs all three equal.
  const spendCurrency = position.spendCurrency ?? project.currency;
  const compatibleBasis = selectedCurrency === spendCurrency && spendCurrency === project.currency;
  // Labour that cannot be added (its rates are in another currency) leaves the category's spending unknown, never a part of it.
  const labourUnknown = (row: Pick<BudgetSummaryRow, 'category'>) => row.category === 'Labor' && canSeeActuals && position.labour?.unknown === true;
  const enrichedRows = summaryRows.map((summary) => {
    const row = labourUnknown(summary) ? { ...summary, spent: null } : summary;
    const actualKnown = canSeeActuals && row.spent !== null;
    const projectBasisKnown = position.ledgerBasis === 'pmo' || position.ledgerBasis === 'erp';
    const basisFiguresKnown = actualKnown && projectBasisKnown;
    const categoryConsumption = row.spent ?? 0;
    const left = compatibleBasis && basisFiguresKnown ? row.budget - categoryConsumption : null;
    const used = compatibleBasis && row.budget > 0 && basisFiguresKnown
      ? categoryConsumption / row.budget * 100
      : null;
    return { ...row, left, used, ordersBeside: ordersBesideSpending(row.committed, claimsOnOrders.get(row.category)) };
  });
  const selectedCategory = view === 'actual'
    ? enrichedRows.find((row) => row.category === searchParams.get('open')) ?? null
    : null;
  const totalBudget = activeVersion?.total ?? null;
  // When the active version has no recorded currency, use the project currency for display.
  const activeBudgetCurrency = activeVersion?.currency || project.currency;
  const tableBudgetTotal = selectedVersion?.total ?? null;
  // On the Odoo ledger a category with no mapped account reads "—" and is listed beside the table as not counted, so the total is the sum of the figures the table shows.
  const spentRows = enrichedRows.filter((row) => row.spent !== null);
  // Spent and Left say so when they leave out budget categories that have no Odoo account.
  const spentExcluded = odooActuals.onLedger ? enrichedRows.length - spentRows.length : 0;
  const totalSpent = canSeeActuals ? (position.displaySpent?.amount ?? position.spent) : null;
  const totalSpentCurrency = position.displaySpent?.currency ?? spendCurrency;
  // The spending figure is known but no category carries it: the caption and the one display-only
  // row below both say so, and the row is what makes the Spent column add up to the Total row.
  const spentNotSplitByCategory = !odooActuals.onLedger && !position.uncategorized && position.unknown > 0 && (position.spendRows ?? position.rows).some((row) => row.actual === null) && totalSpent !== null;
  // Display-only rows for the category table (the shared figures logic and every other screen are
  // untouched). When the known spending is not split by category, it shows on ONE row so the Spent
  // column adds up to the Total row; an "Uncategorized" row that carries nothing is left out rather
  // than reading as a $0 that contradicts the Spent card.
  const NOT_SPLIT_CATEGORY = 'not-split-by-category';
  const isNotSplitRow = (row: Pick<BudgetSummaryRow, 'category'>) => row.category === NOT_SPLIT_CATEGORY;
  // Uncategorized opens the project's purchases without a category (#2426). With no such purchase its spending comes from
  // other records, such as expense claims, and those are listed in its drawer.
  const uncategorizedPurchases = canSeeCommitments && hasUncategorizedPurchase(procurementsQuery.data);
  const opensPurchases = (row: Pick<BudgetSummaryRow, 'category'>) => row.category === UNCATEGORIZED && uncategorizedPurchases;
  const notSplitSpent = spentNotSplitByCategory ? totalSpent! - enrichedRows.reduce((sum, row) => sum + (row.spent ?? 0), 0) : null;
  const categoryRows = enrichedRows.filter((row) => !(row.category === UNCATEGORIZED && row.budget === 0 && row.spent === 0 && (row.committed ?? 0) === 0));
  const displayRows: (typeof enrichedRows) = notSplitSpent !== null && notSplitSpent !== 0
    ? [...categoryRows, { category: NOT_SPLIT_CATEGORY, budget: 0, spent: notSplitSpent, committed: 0, ordersBeside: 0, lines: [], left: null, used: null }]
    : categoryRows;
  const budgetRowName = (row: Pick<BudgetSummaryRow, 'category'>) => isNotSplitRow(row)
    ? t('projectDetail.budget.uncategorizedTotalKnown', 'Not split by category')
    : budgetCategoryLabel(row.category, t);
  const projectConsumptionIncludesOrders = position.ledgerBasis === 'pmo';
  const projectBudgetBasisKnown = position.ledgerBasis === 'pmo' || position.ledgerBasis === 'erp';
  const totalCommitted = canSeeCommitments ? resolveProjectCommitment(position.openCommitment, enrichedRows) : null;
  const totalOrdersBeside = ordersBesideSpending(totalCommitted, claimsOnOpenOrders(position));
  const totalLeft = budgetLeftAfterOrders(position.budgetComparisonKnown && compatibleBasis ? position.budget : null, canSeeActuals ? position.spent : null, totalOrdersBeside);
  const totalLeftLabel = t('projectDetail.budget.leftAfterOrders', 'Left after open orders');
  const totalLeftFormula = t('projectDetail.budget.leftFormula', 'Calculated as budget minus spent and open orders, before tax.');
  const budgetAvailable = position.budgetAvailable ?? (position.spent === null || position.budgetComparisonKnown);
  const missingPositionInputs = [
    !budgetAvailable ? t('projectDetail.budget.budgetUnavailable', 'Budget is unavailable for comparison') : null,
    totalSpent === null ? t('projectDetail.budget.spendingUnavailable', 'Spending is unknown or unavailable.') : null,
    totalCommitted === null ? t('projectDetail.budget.commitmentsUnavailable', 'Commitments are unknown or unavailable.') : null,
  ].filter((reason): reason is string => reason !== null).map((reason) => reason.replace(/\.$/, ''));
  // The one hidden-figures notice as plain sentences, not ";"-glued reason fragments: every hidden
  // tile carries the SAME sentence, so FigureHiddenLine's duplicate-fold renders it once. It names
  // what a person cannot see and the one reason it is hidden, in this page's own currencies.
  const joinClauses = (clauses: string[]): string => clauses.length <= 1 ? clauses[0] ?? ''
    : `${clauses.slice(0, -1).join(', ')} ${t('projectDetail.budget.hiddenNoticeAnd', 'and')} ${clauses[clauses.length - 1]}`;
  const hiddenFigures = [
    position.usedPercent === null ? t('projects:columns.budgetUsed', 'Budget used') : null,
    totalSpent === null ? t('projectDetail.budget.hiddenFigureSpent', 'the amount spent') : null,
    totalCommitted === null ? t('projectDetail.budget.hiddenFigureCommitted', 'the amount committed') : null,
    totalLeft === null ? t('projectDetail.budget.hiddenFigureLeft', 'the amount left') : null,
  ].filter((figure): figure is string => figure !== null);
  // Across currencies the comparison is the missing figure, so the currencies say it; commitments
  // are named only when their currency differs from the budget's.
  const hiddenCause = !compatibleBasis
    ? t('projectDetail.budget.hiddenCauseCurrency', 'Budget is in {{budgetCurrency}} and spending is in {{spendCurrency}}', { budgetCurrency: selectedCurrency, spendCurrency })
      + (project.currency !== selectedCurrency ? t('projectDetail.budget.hiddenCauseCommitmentCurrency', ', and commitments are in {{projectCurrency}}', { projectCurrency: project.currency }) : '')
    : missingPositionInputs.length ? joinClauses(missingPositionInputs)
      : t('projectDetail.budget.budgetPositionUnknown', 'The canonical project budget position could not be read.');
  const hiddenCauseSentence = hiddenCause.replace(/\.$/, '');
  const hiddenFiguresNotice = hiddenFigures.length === 0 ? undefined : hiddenFigures.length === 1
    ? t('projectDetail.budget.hiddenNoticeOne', '{{cause}}, so {{figures}} is not shown.', { cause: hiddenCauseSentence.charAt(0).toUpperCase() + hiddenCauseSentence.slice(1), figures: hiddenFigures[0] })
    : t('projectDetail.budget.hiddenNotice', '{{cause}}, so {{figures}} are not shown.', { cause: hiddenCauseSentence.charAt(0).toUpperCase() + hiddenCauseSentence.slice(1), figures: joinClauses(hiddenFigures) });
  const canonicalUtilizationFormula = t('projectDetail.budget.canonicalUtilizationFormula', 'Spent as a share of budget, before tax.');
  const categoryUtilizationFormula = projectConsumptionIncludesOrders
    ? t('projectDetail.budget.utilizationFormula', 'Calculated as spending divided by the category budget before tax.')
    : position.ledgerBasis === 'erp'
      ? t('projectDetail.budget.utilizationFormulaLedger', 'Calculated as recorded ledger spending divided by the category budget before tax.')
      : t('projectDetail.budget.budgetPositionUnknown', 'The canonical project budget position could not be read.');
  const categoryLeftFormula = t('projectDetail.budget.leftAfterSpendingFormula', 'Calculated as the category budget minus recorded spending, before tax.');
  const activeVersionSelected = selectedVersion?.id === activeVersion?.id;
  const canonicalConsumption = projectBudgetBasisKnown && position.budgetComparisonKnown && compatibleBasis && position.spent !== null
    ? position.spent
    : null;
  const historicalLeftKnown = canonicalConsumption !== null && tableBudgetTotal !== null;
  const historicalLeftFormula = t('projectDetail.budget.historicalLeftFormula', 'Calculated as the selected budget minus recorded spending, before tax.');
  const tableLeftFormula = historicalLeftFormula;
  const tableLeftTotal = historicalLeftKnown ? tableBudgetTotal! - canonicalConsumption! : null;
  // C4: an unknown author or date is left out of the line, never printed as "unavailable".
  const authorName = (version: BudgetVersionWithItems) => version.created_by != null && version.created_by === currentUserId
    ? t('common.you', 'You')
    : usersQuery.data?.find((user) => user.id === version.created_by)?.full_name ?? null;
  const versionMeta = (version: BudgetVersionWithItems) => [
    version.created_at ? formatDay(version.created_at) : null,
    authorName(version),
  ].filter(Boolean).join(' · ');
  /** A row's budget status, or null when spending or commitments are unknown (the page states that reason once). */
  const statuses = {
    notBudgeted: { key: 'notBudgeted', variant: 'warn', label: t('projectDetail.budget.notBudgeted', 'Not budgeted') },
    overBudget: { key: 'overBudget', variant: 'lost', label: t('projectDetail.budget.overBudget', 'Over budget') },
    atRisk: { key: 'atRisk', variant: 'warn', label: t('projectDetail.budget.atRisk', 'At risk') },
    watch: { key: 'watch', variant: 'warn', label: t('projectDetail.budget.watch', 'Watch') },
    onTrack: { key: 'onTrack', variant: 'neutral', label: t('projectDetail.budget.onTrack', 'On track') },
  } satisfies Record<BudgetStatusKey, { key: BudgetStatusKey; variant: 'warn' | 'lost' | 'neutral'; label: string }>;
  const getStatus = (row: { budget: number; spent: number | null; committed: number | null; ordersBeside: number | null; used: number | null; left: number | null }) => {
    if (row.budget === 0 && ((row.spent ?? 0) > 0 || (row.committed ?? 0) > 0)) return statuses.notBudgeted;
    if (row.used === null || row.left === null) return null;
    if (row.left < 0) return statuses.overBudget;
    const leftAfterOrders = budgetLeftAfterOrders(row.budget, row.spent, row.ordersBeside);
    if (projectConsumptionIncludesOrders && leftAfterOrders === null) return null;
    if (projectConsumptionIncludesOrders && leftAfterOrders !== null && leftAfterOrders < 0) {
      return statuses.overBudget;
    }
    const orderRiskPercent = projectConsumptionIncludesOrders && leftAfterOrders !== null && row.budget > 0
      ? (row.budget - leftAfterOrders) / row.budget * 100 : null;
    if (row.used >= 90 || (orderRiskPercent !== null && orderRiskPercent >= 90)) return statuses.atRisk;
    if (row.used >= 70 || (orderRiskPercent !== null && orderRiskPercent >= 70)) return statuses.watch;
    return statuses.onTrack;
  };
  const formatAmount = (value: number | null, currency = project.currency) => value === null ? '—' : formatBudgetAmount(value, currency);
  const formatBudget = (value: number | null) => formatAmount(value, selectedCurrency);
  const formatSpent = (value: number | null) => formatAmount(value, spendCurrency);
  // F11: KPI tiles carry the short amount; the full amount stays on hover and for screen readers.
  const tileAmount = (value: number | null, currency = project.currency) => {
    const tile = value === null ? null : formatBudgetTile(value, currency);
    if (tile === null) return { value: null };
    const exact = value !== null && value !== 0 && Math.abs(value) < 0.5 ? tile : formatTableMoney(value, currency);
    return exact && exact !== tile ? { value: tile, exactValue: exact } : { value: tile };
  };
  const checkingSpending = !budgetContentReady || position.actualsPending || position.budgetPositionPending;
  const spendingSetupLink = !checkingSpending && canManageAccounting ? { to: '/administration/accounting#budget-account-map', label: t('projectDetail.cost.finishSetup', 'Finish spending setup') } : undefined;
  const budgetUnit = <span className="inline-block whitespace-nowrap text-sm text-muted-foreground">{project.currency}{project.tax_treatment && <> · <TaxBasisLabel treatment={project.tax_treatment} showDetails={false} className="text-sm" /></>}</span>;
  // #2426: the line under the title names the exceptions of the active budget, worst first. #2330: its last clause is the
  // paid spending with no budget category, which sits in the Uncategorized row; the page says so once.
  const findings = view === 'actual' && selectedVersion?.status === 'Active' ? budgetFindings({
    rows: categoryRows.map((row) => ({
      ...row,
      leftAfterOrders: projectConsumptionIncludesOrders ? budgetLeftAfterOrders(row.budget, row.spent, row.ordersBeside) : null,
      status: getStatus(row)?.key ?? null,
    })),
    spendingKnown: canSeeActuals && totalSpent !== null && !checkingSpending,
    totalLeft,
    uncategorized: position.uncategorized,
  }) : [];
  const findingText = (finding: BudgetFinding): string => {
    const category = 'category' in finding ? budgetCategoryLabel(finding.category, t) : '';
    const amount = 'amount' in finding ? formatAmount(finding.amount) : '';
    switch (finding.kind) {
      case 'over': return t('projectDetail.budget.finding.over', '{{category}} is {{amount}} over budget', { category, amount });
      case 'overAfterOrders': return t('projectDetail.budget.finding.overAfterOrders', '{{category}} is {{amount}} over budget after open orders', { category, amount });
      case 'moreOver': return t('projectDetail.budget.finding.moreOver', { count: finding.count, defaultValue_one: '{{count}} more over budget', defaultValue_other: '{{count}} more over budget' });
      case 'unbudgetedSpent': return t('projectDetail.budget.finding.unbudgetedSpent', '{{category}} has {{amount}} spent and no budget', { category, amount: formatSpent(finding.amount) });
      case 'unbudgetedOrders': return t('projectDetail.budget.finding.unbudgetedOrders', '{{category}} has {{amount}} in open orders and no budget', { category, amount });
      case 'unbudgetedMany': return t('projectDetail.budget.finding.unbudgetedMany', { count: finding.count, defaultValue_one: '{{count}} category used without a budget', defaultValue_other: '{{count}} categories used without a budget' });
      case 'atRiskCount': return t('projectDetail.budget.finding.atRiskCount', { count: finding.count, defaultValue_one: '{{count}} at risk', defaultValue_other: '{{count}} at risk' });
      case 'atRisk': return t('projectDetail.budget.finding.atRisk', '{{category}} is at risk, {{percent}}% used', { category, percent: finding.percent });
      case 'moreAtRisk': return t('projectDetail.budget.finding.moreAtRisk', { count: finding.count, defaultValue_one: '{{count}} more at risk', defaultValue_other: '{{count}} more at risk' });
      case 'totalOver': return t('projectDetail.budget.finding.totalOver', 'The budget is {{amount}} over after open orders', { amount });
      case 'uncategorized': return finding.amount === null
        ? t('projectDetail.budget.uncategorizedSpendUnknown', 'Some paid spending has no budget category')
        : t('projectDetail.budget.uncategorizedSpend', '{{amount}} paid has no budget category', { amount });
    }
  };
  const findingFilter: Partial<Record<BudgetFinding['kind'], BudgetStatusKey>> = { moreOver: 'overBudget', unbudgetedMany: 'notBudgeted', atRiskCount: 'atRisk', moreAtRisk: 'atRisk' };
  const boardFindings: BudgetBoardFinding[] = findings.map((finding, index) => {
    const filter = findingFilter[finding.kind];
    const category = 'category' in finding ? finding.category : finding.kind === 'uncategorized' ? UNCATEGORIZED : null;
    const row = displayRows.find((item) => item.category === category);
    return {
      key: finding.kind,
      text: findingText(finding),
      // Only the first clause is coloured.
      tone: index > 0 ? 'quiet' : ['over', 'overAfterOrders', 'totalOver'].includes(finding.kind) ? 'bad' : 'warn',
      ...(filter ? { statusFilter: statuses[filter].label } : row ? { onPress: () => openCategory(row) } : {}),
    };
  });
  const spentExcludedNote = position.uncategorized
    ? undefined
    : spentNotSplitByCategory && position.spendRows
    ? t('projectDetail.budget.uncategorizedTotalKnown', 'Not split by category')
    : position.unknown > 0 && totalSpent !== null && !pmoSpendRows && (position.spendRows ?? position.rows).some((row) => row.actual === null)
    ? t('projectDetail.budget.uncategorizedTotalNotMapped', 'Project spending is known; some category amounts are not mapped.')
    : spentExcluded > 0 && totalSpent !== null
      ? t('projectDetail.budget.spentExcludes', { count: spentExcluded, defaultValue_one: 'Excludes {{count}} unmapped category', defaultValue_other: 'Excludes {{count}} unmapped categories' })
      : undefined;
  const actualSource = odooActuals.onLedger
    ? t('projectDetail.budget.actualsSourceOdoo', 'Source: the Odoo ledger by budget category. Accounts without a budget category are listed above the table and not counted.')
    : t('projectDetail.budget.actualsSource', 'Source: project finance by category; this is an as-of aggregate, with no transaction trend in this view.');
  // Display-only: when the budget, the spending and the open orders sit in different currencies the position is
  // shown in rupiah, marked approximate, at the latest rate on or before the organisation's today.
  const sameCurrencies = activeBudgetCurrency === totalSpentCurrency && totalSpentCurrency === project.currency;
  const fxMatch = idrRate.status === 'ready' ? idrRate.match : null;
  const idr = idrPosition({
    budget: { amount: totalBudget, currency: activeBudgetCurrency },
    spent: { amount: totalSpent, currency: totalSpentCurrency },
    committed: { amount: totalOrdersBeside, currency: project.currency },
  }, fxMatch?.rate ?? null);
  const hasForeign = [activeBudgetCurrency, totalSpentCurrency, project.currency].some((currency) => currency !== 'IDR');
  const rateReason = idrRate.status === 'none' ? tCommon('finance:fx.noRate', 'No exchange rate uploaded')
    : idrRate.status === 'error' ? tCommon('fx.rateError', 'JISDOR rate could not be loaded.') : undefined;
  const sourceNote = fxMatch ? fxRateSourceNote(fxMatch, tCommon) ?? undefined : undefined;
  /** `≈ IDR … (using IDR … rate)` under a card whose own figure is in USD; nothing for a rupiah figure or without a rate. */
  const equivalentCaption = (amount: number | null, currency: string): string | undefined => {
    if (amount === null || currency !== 'USD' || idrRate.status === 'off') return undefined;
    if (!fxMatch) return rateReason;
    return formatFxEquivalent(amount, fxMatch, tCommon);
  };
  /** The rate's source date, for screen readers only, beside an equivalent line. */
  const equivalentNote = (amount: number | null, currency: string): string | undefined =>
    amount !== null && currency === 'USD' && fxMatch ? sourceNote : undefined;
  // A card that carries `≈ IDR … (using IDR … rate)` needs the whole line on one row, so the strip gives its cells that width.
  const spentUnknownCaption = checkingSpending ? t('projectDetail.cost.spendingChecking', 'Checking spending…') : t('projectDetail.budget.captionSpendingUnlinked', 'Spending is not linked');
  // The cause is said once, on the Spent card where it is fixed; the figures that depend on it say the same short thing.
  const dependsOnSpending = checkingSpending ? t('projectDetail.cost.spendingChecking', 'Checking spending…') : t('projectDetail.budget.captionNeedsSpending', 'Shown once spending is linked');
  const noActiveBudgetCaption = t('projectDetail.budget.noActiveBudget', 'No active budget');
  const unknownCaption = !activeVersion ? undefined : totalSpent === null ? dependsOnSpending
    : totalCommitted === null ? t('projectDetail.budget.captionCommitmentsUnknown', 'Open orders are unknown')
      : !budgetAvailable ? t('projectDetail.budget.captionBudgetUnavailable', 'Budget is unavailable') : rateReason;
  // With spending unknown there is no percentage: never a cached one.
  // The header reads the same value through the same reader; here an unlinked or hidden spending figure shows no percentage.
  const usedPercentShown = totalSpent === null ? null : budgetUsed.percent;
  const usedApproximate = usedPercentShown !== null && budgetUsed.approximate;
  const usedValue = usedPercentShown === null ? null : budgetUsed.value;
  const usedCaption = usedApproximate && fxMatch ? fxRateCaption(fxMatch, tCommon) : undefined;
  const leftApproximate = !sameCurrencies && hasForeign && idr.left !== null;
  const leftTile = sameCurrencies || !hasForeign
    ? tileAmount(totalLeft)
    : idr.left === null ? { value: null as string | null } : { value: formatIdrApprox(idr.left), exactValue: `${formatIdrApprox(idr.left)} (${sourceNote ?? ''})` };
  const leftValueNegative = sameCurrencies || !hasForeign ? totalLeft !== null && totalLeft < 0 : idr.left !== null && idr.left < 0;
  const leftCaption = leftTile.value === null ? unknownCaption
    : [spentExcludedNote, sameCurrencies || !hasForeign ? equivalentCaption(totalLeft, project.currency) : leftApproximate && fxMatch ? fxRateCaption(fxMatch, tCommon) : null].filter(Boolean).join(' · ') || undefined;
  /** The card's help carries the longer reason when the figure cannot be shown. */
  const withDetail = (text: string, unknown: boolean) => unknown && hiddenFiguresNotice ? `${text} ${hiddenFiguresNotice}` : text;
  const exportRows = (rows: BudgetSummaryRow[], filename: string) => {
    const leftLabel = t('projectDetail.budget.leftAfterSpending', 'Left after spending');
    const header = [t('financeCopy.category', 'Category'), `${t('projectDetail.budget.budgetBeforeTax', 'Budget')} (${selectedCurrency})`, `${t('projectDetail.budget.spent', 'Spent')} (${spendCurrency})`, `${t('projectDetail.budget.committed', 'Committed')} (${project.currency})`, `${leftLabel} (${project.currency})`];
    const csv = [header, ...rows.map((row) => {
      const actualKnown = canSeeActuals && row.spent !== null;
      const left = compatibleBasis && actualKnown && !isNotSplitRow(row) ? row.budget - row.spent! : null;
      return [budgetRowName(row), isNotSplitRow(row) ? '' : row.budget, row.spent ?? '', row.committed ?? '', left ?? ''];
    })].map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const openPaste = (draftId: string) => {
    if (!starterInput) { setPasteTargetId(draftId); return; }
    setPendingLeave({ leave: () => { setStarterGeneration((generation) => generation + 1); setPasteTargetId(draftId); }, stay: () => {} });
  };
  const openDraftEditor = () => {
    if (draftVersion) {
      setBudgetView('actual');
      setSelectedVersionId(draftVersion.id);
      setDraftEditorOpen(true);
    }
  };
  const adjustInDraft = () => {
    if (draftVersion) openDraftEditor();
    else {
      closeCategory();
      setBudgetView('actual');
      if (activeVersion && canWrite) requestClone(activeVersion.id);
      else if (canWrite) setShowNewVersionForm(true);
    }
  };

  const budgetSource = t('projectDetail.budget.budgetSource', 'Source: selected budget version line items before tax, grouped by category.');
  const committedSource = t('projectDetail.budget.committedSource', 'Source: ordered, received, supplier-invoiced and paid procurement totals in the project currency, including those with no budget category.');
  const boardSources = { budget: budgetSource, spent: actualSource, committed: committedSource, left: categoryLeftFormula, used: categoryUtilizationFormula, totalLeft: tableLeftFormula, totalUsed: canonicalUtilizationFormula };
  // The same totals the old table footer printed, as text.
  const boardTotals = enrichedRows.length ? {
    budget: formatBudget(tableBudgetTotal),
    spent: totalSpent === null ? null : formatAmount(totalSpent, totalSpentCurrency),
    committed: formatAmount(totalCommitted),
    left: tableLeftTotal === null ? null : formatAmount(tableLeftTotal),
    leftValue: tableLeftTotal,
    used: activeVersionSelected
      ? position.usedPercent === null ? null : `${position.usedPercent}%`
      : historicalLeftKnown && tableBudgetTotal ? `${Math.round(canonicalConsumption! / tableBudgetTotal * 100)}%` : null,
  } : null;
  // Display only: a tile's bar is its amount as a share of the active budget, drawn when both are known in one currency.
  const shareOfBudget = (amount: number | null) => sameCurrencies && totalBudget !== null && totalBudget > 0 && amount !== null
    ? Math.min(100, Math.max(0, amount / totalBudget * 100)) : null;
  const budgetUsedLabel = t('projects:columns.budgetUsed', 'Budget used');
  // Red when more is spent and ordered than the budget holds, amber when under a tenth of the budget is left.
  const leftTone = leftTileTone(leftValueNegative, shareOfBudget(totalLeft));
  const boardTiles: BudgetTile[] = [
    {
      key: 'budget', icon: WalletIcon, tone: 'violet', label: t('projectDetail.budget.budgetBeforeTax', 'Budget'), ...tileAmount(totalBudget, activeBudgetCurrency),
      caption: totalBudget === null ? (activeVersion || versions.length === 0 ? t('projectDetail.budget.captionBudgetUnavailable', 'Budget is unavailable') : noActiveBudgetCaption) : equivalentCaption(totalBudget, activeBudgetCurrency),
      captionNote: equivalentNote(totalBudget, activeBudgetCurrency),
      help: t('projectDetail.budget.activeBudgetSource', 'Source: active budget version line items before tax, grouped by category.'),
      share: usedPercentShown === null ? null : Math.min(100, Math.max(0, usedPercentShown)),
      shareLine: <><span className="font-medium text-foreground">{usedValue ?? '—'}</span> {budgetUsedLabel}{usedCaption && <> · <span>{usedCaption}</span></>}</>,
      shareHelp: { label: budgetUsedLabel, text: withDetail(canonicalUtilizationFormula, usedValue === null) },
    },
    {
      key: 'spent', icon: ReceiptIcon, tone: 'blue', label: t('projectDetail.budget.spent', 'Spent'), ...tileAmount(totalSpent, totalSpentCurrency),
      caption: [spentExcludedNote, totalSpent === null ? spentUnknownCaption : equivalentCaption(totalSpent, totalSpentCurrency)].filter(Boolean).join(' · ') || undefined,
      captionNote: equivalentNote(totalSpent, totalSpentCurrency),
      captionLink: spendingSetupLink,
      loading: position.actualsPending, error: position.actualsError, onRetry: () => { void position.refetchActuals(); },
      help: withDetail(actualSource, totalSpent === null),
      share: shareOfBudget(totalSpent),
      shareLine: usedPercentShown !== null && usedPercentShown > 100 && shareOfBudget(totalSpent) !== null
        ? <><span className="font-medium text-foreground">{usedValue}</span> {t('projectDetail.budget.shareOfBudget', 'of budget')}</>
        : undefined,
    },
    {
      key: 'committed', icon: ShoppingCartIcon, tone: 'amber', label: t('projectDetail.budget.committed', 'Committed'), ...tileAmount(totalCommitted),
      caption: totalCommitted === null ? t('projectDetail.budget.captionCommitmentsUnknown', 'Open orders are unknown') : equivalentCaption(totalCommitted, project.currency),
      captionNote: equivalentNote(totalCommitted, project.currency),
      help: withDetail(committedSource, totalCommitted === null),
      share: shareOfBudget(totalCommitted),
    },
    {
      key: 'left', icon: PiggyBankIcon, tone: leftTone, label: totalLeftLabel, ...leftTile,
      caption: leftCaption, negative: leftValueNegative,
      help: withDetail(totalLeftFormula, leftTile.value === null),
      share: shareOfBudget(totalLeft),
    },
  ];
  const categoryMenu = (row: (typeof enrichedRows)[number]): RowMenuItem[] => isNotSplitRow(row) ? [] : [
    ...(canWrite ? [{ label: t('projectDetail.budget.adjustInDraft', 'Adjust in a draft'), onClick: adjustInDraft }] : []),
    { label: t('projectDetail.budget.exportCategory', 'Export category'), onClick: () => exportRows([row], `Budget_${row.category}`) },
  ];
  const unpricedHours = Number(position.labour?.unpriced_hours ?? 0);
  const labourNote = position.labour?.unknown ? t('budgetRecords.labour.rowUnknown', 'Labour is not added: its rates are in another currency')
    : unpricedHours > 0 ? t('budgetRecords.labour.rowUnpriced', { count: unpricedHours, hours: formatNumberExact(unpricedHours), defaultValue_one: '{{hours}} hour without a rate, not counted', defaultValue_other: '{{hours}} hours without a rate, not counted' })
      : undefined;
  const boardRows: BudgetBoardRow[] = displayRows.map((row) => {
    const remainder = isNotSplitRow(row);
    return {
      id: row.category,
      name: budgetRowName(row),
      note: row.category === UNCATEGORIZED && position.uncategorized && canSeeActuals ? t('projectDetail.budget.uncategorizedRowReason', 'Paid with no budget category') : undefined,
      openable: !remainder,
      openLabel: opensPurchases(row) ? t('projectDetail.budget.openUncategorizedPurchases', 'See the purchases without a category') : undefined,
      budget: remainder ? null : row.budget,
      // The not-split spending has no budget line, so its Budget cell stays empty, never a $0.
      budgetText: remainder ? null : formatBudget(row.budget),
      spent: canSeeActuals ? row.spent : null,
      spentText: canSeeActuals && row.spent !== null ? formatSpent(row.spent)
        : labourUnknown(row) || (canSeeActuals && row.category === UNCATEGORIZED && position.uncategorized) ? t('projectDetail.budget.spentUnknown', 'Unknown') : null,
      spentMuted: !(canSeeActuals && row.spent !== null),
      spentNote: row.category === 'Labor' && canSeeActuals ? labourNote : undefined,
      committed: canSeeCommitments ? row.committed : null,
      committedText: canSeeCommitments ? formatAmount(row.committed) : '—',
      left: row.left,
      leftText: row.left === null ? null : formatAmount(row.left),
      used: row.used,
      // The remainder row is not a planning category, so it claims no status.
      status: remainder ? null : (() => { const status = getStatus(row); return status ? { tone: status.variant, label: status.label } : null; })(),
      lines: row.lines.map((line, index) => ({
        id: line.id ?? `${line.category}-${line.description}-${index}`,
        description: line.description ?? '',
        fiscalYear: line.fiscal_year ?? t('financeCopy.unPhased', 'Un-phased'),
        amountText: formatBudget(Number(line.budgeted_amount)),
      })),
      menu: categoryMenu(row).map((item) => ({ label: item.label, onClick: () => { void item.onClick?.(); } })),
    };
  });
  const versionRows = orderedVersions.slice().reverse();
  /** The version before this one, when both are in one currency. */
  const comparableVersion = (version: BudgetVersionWithItems) => {
    const previous = orderedVersions[orderedVersions.findIndex((item) => item.id === version.id) - 1];
    return previous && (version.currency || project.currency) === (previous.currency || project.currency) ? previous : null;
  };
  // Each column has one help for every row: the keyboard reads it on the first row and is not stopped again.
  const firstChangedId = versionRows.find(comparableVersion)?.id;
  const versionColumns: Column<BudgetVersionWithItems>[] = [
    {
      key: 'version', header: t('projectDetail.budget.version', 'Version'), kind: 'primary', rowHeader: true,
      cell: (version) => <span><span className="record-id">v{version.version}</span> <span className="font-semibold">{version.name}</span></span>,
      secondaryCell: (version) => versionMeta(version) ? <span className="text-sm text-muted-foreground">{versionMeta(version)}</span> : null,
    },
    { key: 'status', header: t('projectDetail.budget.status', 'Status'), kind: 'status', cell: (version) => <StatusPill record="budgetVersion" state={version.status} /> },
    { key: 'total', header: t('financeCopy.total', 'Total'), kind: 'money', align: 'num', cell: (version) => <Tooltip content={t('projectDetail.budget.versionTotalSource', 'Source: sum of the budget line items in this version.')}><span tabIndex={version.id === versionRows[0]?.id ? 0 : undefined}>{formatAmount(version.total, version.currency || project.currency)}</span></Tooltip> },
    { key: 'change', header: t('projectDetail.budget.change', 'Change'), kind: 'money', align: 'num', cell: (version) => {
      const previous = comparableVersion(version);
      return previous ? <Tooltip content={t('projectDetail.budget.versionChangeSource', 'Calculated as this version total minus the prior numbered version total.')}><span tabIndex={version.id === firstChangedId ? 0 : undefined} className={version.total > previous.total ? 'text-destructive-text' : undefined}>{version.total > previous.total ? t('projectDetail.budget.changeIncrease', '+') : ''}{formatAmount(version.total - previous.total, version.currency || project.currency)}</span></Tooltip> : '—';
    } },
    ...(canViewBudgetEnforcement ? [{ key: 'accounting', header: t('projectDetail.budget.accountingSystem', 'Accounting system'), cell: (version: BudgetVersionWithItems) => {
      if (version.status !== 'Active') return '—';
      if (pushStatusQuery.isPending) return <span className="text-muted-foreground">{t('projectDetail.budget.checkingPushState', 'Checking')}</span>;
      if (pushStatusQuery.isError) return <span className="inline-flex items-center gap-1 text-muted-foreground">{t('projectDetail.budget.pushStateError', "Couldn't check")}<Button variant="ghost" size="sm" onClick={() => void pushStatusQuery.refetch()}>{t('common.retry', 'Retry')}</Button></span>;
      const states = (pushStatusQuery.data ?? []).filter((row) => row.pushState !== null);
      if (!states.length) return <StatusPill variant="neutral">{t('projectDetail.budget.pushNotEnforced', 'Not enforced')}</StatusPill>;
      const labels: Record<string, { label: string; variant: 'won' | 'warn' | 'lost' | 'progress' }> = {
        pushed: { label: t('financeCopy.enforcedByERPNext', 'Enforced by ERPNext'), variant: 'won' },
        pending: { label: t('projectDetail.budget.pushQueued', 'Queued'), variant: 'progress' },
        pushing: { label: t('projectDetail.budget.pushSending', 'Sending'), variant: 'progress' },
        failed: { label: t('projectDetail.budget.pushFailed', 'Not sent'), variant: 'lost' },
        held: { label: t('projectDetail.budget.pushHeld', 'On hold'), variant: 'warn' },
        'never-pushed': { label: t('projectDetail.budget.neverPushed', 'No ERP budget yet'), variant: 'lost' },
        'unstamped-activation': { label: t('projectDetail.budget.activationDateNeeded', 'Add an activation date'), variant: 'lost' },
      };
      return <span className="flex flex-wrap gap-x-3 gap-y-1">{states.map((row, index) => {
        const state = labels[row.pushState ?? ''] ?? { label: t('projectDetail.budget.pushNotEnforced', 'Not enforced'), variant: 'lost' as const };
        return <StatusPill key={`${row.fiscalYear ?? 'project'}-${index}`} variant={state.variant}>{state.label}{row.fiscalYear ? ` · ${row.fiscalYear}` : ''}</StatusPill>;
      })}</span>;
    } } satisfies Column<BudgetVersionWithItems>] : []),
  ];
  const versionMenu = (version: BudgetVersionWithItems): RowMenuItem[] => [
    { label: t('projectDetail.budget.openVersion', 'Open version'), onClick: () => { setBudgetView('actual'); setSelectedVersionId(version.id); setVersionsOpen(true); } },
    { label: t('projectDetail.budget.compare', 'Compare'), onClick: () => setVersionsOpen(true) },
    ...(!authoringRefreshNeeded && canWrite && !draftVersion && (version.status === 'Active' || version.status === 'Archived') ? [{ label: t('financeCopy.cloneToRevise', 'Clone to revise'), onClick: () => requestClone(version.id) }] : []),
    ...(!authoringRefreshNeeded && canWrite && version.status === 'Active' ? [{ label: t('financeCopy.archive', 'Archive'), onClick: () => requestArchive(version.id), danger: true }] : []),
    ...(!authoringRefreshNeeded && canWrite && version.status === 'Draft' && canActivate ? [{ label: t('financeCopy.activate', 'Activate'), onClick: () => requestActivate(version.id) }] : []),
    ...(!authoringRefreshNeeded && canWrite && version.status === 'Draft' ? [{ label: t('financeCopy.deleteDraft', 'Delete draft'), onClick: () => requestDeleteDraft(version.id), danger: true }] : []),
  ];

  const draftEditor = draftVersion && canWrite ? (
    <section key={editorGeneration} hidden={!draftEditorOpen || selectedVersion?.id !== draftVersion.id || view !== 'actual'} aria-label={t('projectDetail.budget.draftEditor', 'Draft budget editor')} className="min-w-0 space-y-3" data-testid="budget-draft-editor">
      <fieldset disabled={authoringRefreshNeeded} className="min-w-0 space-y-3 border-0 p-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{draftVersion.name} · v{draftVersion.version}</h3>
        <div className="flex flex-wrap items-center gap-2">
          {canPaste && <Button variant="outline" size="sm" onClick={() => openPaste(draftVersion.id)}>{t('budgetPaste.open', 'Paste rows')}</Button>}
          <Button variant="outline" size="sm" onClick={() => setModeSwitchOpen(true)}>{t('projectDetail.budget.changeBudgetMode', 'Change budget mode')}</Button>
          <Button variant="ghost" size="sm" onClick={() => guardLeave(() => {
            setEditorGeneration((generation) => generation + 1);
            setHasUnsavedEditorChanges(false);
            setDraftEditorOpen(false);
          })}>{t('common.close', 'Close')}</Button>
        </div>
      </div>
      {(draftEditorOpen || editorSeen) && <React.Suspense fallback={<ListState variant="loading" rows={2} />}><BudgetLineItemEditor
        key={draftVersion.id}
        lineItems={draftVersion.line_items}
        currency={draftVersion.currency || project.currency}
        onCreateLineItem={(item) => mutations.createLineItem.mutateAsync({ versionId: draftVersion.id, item })}
        onDeleteLineItem={requestDeleteLineItem}
        onUpdateLineItem={(id, patch) => mutations.updateLineItem.mutateAsync({ id, patch })}
        onOpenBuffersChange={setHasOpenEditorBuffers}
        onDirtyChange={setHasUnsavedEditorChanges}
        onSaveSuccess={() => toast(t('financeCopy.lineItemUpdated', 'Line item updated'), undefined, 'success')}
        createIsPending={mutations.createLineItem.isPending}
        updateIsPending={mutations.updateLineItem.isPending}
        onSaveError={(error) => {
          const { headline, detail } = classifyMutationError(error);
          toast(headline, detail, 'warning');
        }}
        fiscalYearNames={activationPrecheckQuery.data?.fiscalYearNames ?? null}
        // budget_mode is DB-check-constrained to 'whole_project' | 'per_year'; anything else (a
        // legacy fixture without the column) must behave per_year — the historic default.
        budgetMode={draftMode}
        starter={canPaste ? {
          projectId,
          targetId: draftVersion.id,
          selectedId: selectedVersion?.id ?? null,
          isDraft: selectedVersion?.status === 'Draft',
          canCreate: can('create', 'budgetLine'),
          canEdit: can('edit', 'budgetLine'),
          generation: starterGeneration,
          onInputChange: setStarterInput,
        } : undefined}
      /></React.Suspense>}
      {draftMode === 'whole_project' && (
        <React.Suspense fallback={<ListState variant="loading" rows={2} />}>
        <DistributionGrid
          key={gridLoads}
          versionId={draftVersion.id}
          lines={draftVersion.line_items}
          projectStart={project.start_date}
          projectEnd={project.end_date}
          fiscalYears={fiscalYears}
          currency={draftVersion.currency || project.currency}
          editorIdentity={`${currentUserId ?? 'anonymous'}:${realRole}:${canWrite}`}
          savedPlan={budgetDistributionQuery.data ?? null}
          savedPlanLoading={budgetDistributionQuery.isPending || budgetDistributionQuery.isFetching}
          savedPlanError={budgetDistributionQuery.isError}
          saving={mutations.saveDistribution.isPending}
          writesDisabled={authoringRefreshNeeded}
          onRetryRead={() => { void budgetDistributionQuery.refetch(); }}
          onReadinessChange={acceptDistributionReadiness}
          onSave={saveDistribution}
        />
        </React.Suspense>
      )}
      </fieldset>
    </section>
  ) : null;
  const readonlyDistributionReadiness = draftVersion && draftMode === 'whole_project' && !canWrite ? (
    <div hidden aria-hidden="true">
      <React.Suspense fallback={null}>
      <DistributionGrid
        versionId={draftVersion.id}
        lines={draftVersion.line_items}
        projectStart={project.start_date}
        projectEnd={project.end_date}
        fiscalYears={fiscalYears}
        currency={draftVersion.currency || project.currency}
        editorIdentity={`${currentUserId ?? 'anonymous'}:${realRole}:read-only`}
        savedPlan={budgetDistributionQuery.data ?? null}
        savedPlanLoading={budgetDistributionQuery.isPending || budgetDistributionQuery.isFetching}
        savedPlanError={budgetDistributionQuery.isError}
        editable={false}
        onReadinessChange={acceptDistributionReadiness}
        onSave={async () => false}
      />
      </React.Suspense>
    </div>
  ) : null;

  if (!canReadMoney) {
    return (
      <Card data-first-content="ready" data-testid="budget-option-a">
        <CardHead id="budget-title">{t('projectDetail.budget.title', 'Project budget')}</CardHead>
        <CardPad><p className="text-sm text-muted-foreground">{t('projectDetail.budget.noMoneyAccess', 'Budget details are available to project management and finance.')}</p></CardPad>
      </Card>
    );
  }

  return (
    <div data-first-content="ready" className="flex min-w-0 flex-col gap-[var(--space-panel-gap)]" data-testid={versions.length === 0 ? 'budget-empty' : 'budget-option-a'}>

      {authoringRecoveryNotice}

      {activeVersion && staleActivePlan && (
        <section aria-label={t('projectDetail.budget.staleDistributionTitle', 'Budget no longer covers the project')} className="panel-card flex min-w-0 flex-wrap items-center justify-between gap-3 p-[var(--panel-inset)]" data-testid="budget-stale-distribution">
          <p role="status" className="min-w-0 text-sm text-foreground">
            {staleActivePlan.projectEnd
              ? t('projectDetail.budget.staleDistribution', 'The project now runs to {{date}}; this budget covers {{years}}.', { date: staleActivePlan.projectEnd, years: staleActivePlan.coveredYears.join(', ') })
              : t('projectDetail.budget.staleDistributionOpenEnd', 'The project no longer has an end date; this budget covers {{years}}.', { years: staleActivePlan.coveredYears.join(', ') })}
          </p>
          {canWrite && !draftVersion && !authoringRefreshNeeded && (
            <Button variant="outline" size="sm" onClick={() => requestClone(activeVersion.id)}>{t('projectDetail.budget.prepareNewDraft', 'Prepare new draft')}</Button>
          )}
        </section>
      )}

      {draftVersion?.returned_at && (
        <section aria-label={t('projectDetail.budget.draftReturned', 'Draft returned to the drafter')} className="panel-card flex min-w-0 flex-wrap items-center justify-between gap-3 p-[var(--panel-inset)]" data-testid="budget-returned-banner">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <StatusPill record="budgetVersion" state="Draft" />
              <h3 className="font-semibold">{t('projectDetail.budget.draftReturned', 'Draft returned to the drafter')}</h3>
              <span className="text-sm text-muted-foreground">{draftVersion.name} · v{draftVersion.version}</span>
            </div>
            <p className="mt-1 text-sm text-foreground">{t('projectDetail.budget.returnedReasonLine', 'Reason: {{reason}}', { reason: draftVersion.return_reason })}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t('projectDetail.budget.returnedWaitingResubmit', 'Not waiting for approval until it is resubmitted.')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && <Button variant="outline" size="sm" onClick={() => { setSelectedVersionId(draftVersion.id); setDraftEditorOpen(true); }}>{t('projectDetail.budget.editDraft', 'Edit draft')}</Button>}
            {canWrite && !authoringRefreshNeeded && <Button variant="primary" size="sm" disabled={hasOpenLineBuffers} onClick={() => requestResubmit(draftVersion.id)}>{t('projectDetail.budget.resubmitVersion', 'Resubmit for approval')}</Button>}
          </div>
        </section>
      )}

      {draftVersion && !draftVersion.returned_at && (
        <section aria-label={t('projectDetail.budget.draftWaiting', 'Draft waiting for approval')} className="panel-card flex min-w-0 flex-wrap items-center justify-between gap-3 p-[var(--panel-inset)]" data-testid="budget-draft-banner">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <StatusPill record="budgetVersion" state="Draft" />
              <h3 className="font-semibold">{t('projectDetail.budget.draftWaiting', 'Draft waiting for approval')}</h3>
              <span className="text-sm text-muted-foreground">{draftVersion.name} · v{draftVersion.version}</span>
            </div>
            {!canActivate && <p role="status" className="mt-1 text-sm text-muted-foreground">{activateBlockedReason ?? t('projectDetail.budget.waitingForFinance', 'Waiting for approval by finance')}</p>}
            {canActivate && !hasOpenLineBuffers && <p className="mt-1 text-sm text-muted-foreground">{t('projectDetail.budget.draftReady', 'This draft is ready for an eligible approver to activate.')}</p>}
            {canActivate && hasOpenLineBuffers && <p role="status" className="mt-1 text-sm text-muted-foreground">{t('projectDetail.budget.saveOrDiscardLines', 'Save or discard all open line item edits before activating.')}</p>}
            <div data-testid="budget-readiness-summary" aria-live="polite" className="mt-2 text-sm text-muted-foreground">
              {readinessMessages.map((message, index) => <p key={`${index}-${message}`}>{message}</p>)}
            </div>
            {!canWrite && draftMode === 'whole_project' && budgetDistributionQuery.isError && (
              <Button variant="outline" size="sm" className="mt-2" onClick={() => { void budgetDistributionQuery.refetch(); }}>
                {t('projectDetail.budget.retryDistributionRead', 'Retry saved distribution read')}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && <Button variant="outline" size="sm" onClick={() => { setSelectedVersionId(draftVersion.id); setDraftEditorOpen(true); }}>{t('projectDetail.budget.editDraft', 'Edit draft')}</Button>}
            {canReturn && !authoringRefreshNeeded && <Button variant="outline" size="sm" disabled={hasOpenLineBuffers} onClick={() => requestReturn(draftVersion.id)}>{t('projectDetail.budget.returnVersion', 'Return')}</Button>}
            {canActivate && !authoringRefreshNeeded && <Button variant="primary" size="sm" disabled={hasOpenLineBuffers || (draftMode === 'whole_project' && distributionReadinessStatus !== 'current')} onClick={() => requestActivate(draftVersion.id)}>{t('projectDetail.budget.activateVersionNamed', 'Activate v{{version}}', { version: draftVersion.version })}</Button>}
          </div>
        </section>
      )}
      {/* SUB-D: with no versions at all, the empty state below says it once. */}

      {showNewVersionForm && canWrite && newVersionForm}

      {versions.length === 0 && <ListState variant="empty" icon="dollar" title={t('financeCopy.noBudgetVersionsYet', 'No budget versions yet')} sub={canWrite ? t('projectDetail.budget.starter.empty', 'The draft starts with the {{count}} budget categories. You enter the amounts.', { count: Constants.public.Enums.budget_category.length }) : undefined} action={canWrite ? { label: t('projectDetail.budget.createBudget', 'Create budget'), onClick: () => setShowNewVersionForm(true) } : undefined} />}

      <BudgetBoard
        title={t('projectDetail.budget.title', 'Project budget')}
        unit={budgetUnit}
        primaryAction={canWrite && !authoringRefreshNeeded && activeVersion && !draftVersion ? { label: t('projectDetail.budget.updateBudget', 'Update budget'), onClick: () => requestClone(activeVersion.id) } : undefined}
        tiles={boardTiles}
        findings={boardFindings}
        view={view}
        onViewChange={(next) => { setBudgetView(next); setSelectedRows(new Set()); if (next === 'forecast') setDraftEditorOpen(false); }}
        forecastAvailable={Boolean(canOpenForecast && activeVersion)}
        versions={versions.map((version) => ({ id: version.id, label: `v${version.version} · ${statusLabel('budgetVersion', version.status, tCommon)}` }))}
        versionId={selectedVersion?.id ?? ''}
        onVersionChange={(value) => { setSelectedVersionId(value); setDraftEditorOpen(false); }}
        rows={selectedVersion ? boardRows : null}
        totals={boardTotals}
        sources={boardSources}
        selected={selectedRows}
        onSelectedChange={setSelectedRows}
        onOpenRow={(category) => { const row = displayRows.find((item) => item.category === category); if (row) openCategory(row); }}
        onExport={() => exportRows(displayRows, 'ProjectBudget')}
        onExportSelected={() => exportRows(displayRows.filter((row) => selectedRows.has(row.category)), 'ProjectBudgetSelected')}
        onAdjustSelected={canWrite ? adjustInDraft : undefined}
        aboveGrid={<>
          {view === 'actual' && selectedVersion && selectedVersion.status !== 'Active' && <p className="text-sm text-muted-foreground">{t('projectDetail.budget.viewingVersion', 'Viewing {{status}} v{{version}}; project spending and commitments reflect the current project totals.', { status: statusLabel('budgetVersion', selectedVersion.status, tCommon), version: selectedVersion.version })}</p>}
          {draftEditor}
          {readonlyDistributionReadiness}
          {budgetContentReady && view === 'actual' && selectedVersion && <React.Suspense fallback={null}><BudgetOdooActuals projectId={projectId} /></React.Suspense>}
        </>}
        belowGrid={(position.actualsPending || position.actualsError) ? <>
          {position.actualsPending && <p role="status" className="text-sm text-muted-foreground">{t('projectDetail.cost.spendingChecking', 'Checking spending…')}</p>}
          {position.actualsError && <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{t('projectDetail.budget.actualsError', "Couldn't check spending.")}<Button variant="ghost" size="sm" onClick={() => void position.refetchActuals()}>{t('common.retry', 'Retry')}</Button></p>}
        </> : undefined}
        noVersion={versions.length === 0 ? undefined : <ListState variant="empty" title={t('projectDetail.budget.noActiveBudget', 'No active budget')} sub={t('financeCopy.createADraftVersionToStartPlanningTheProjectBudget', 'Create a Draft version to start planning the project budget.')} />}
        forecast={
        activeVersion ? <React.Suspense fallback={<ListState variant="loading" rows={3} />}><AttributedSpendingNote projectId={projectId} /><BudgetProjection projectId={projectId} orgId={currentUser?.org_id} budgetVersionId={activeVersion.id} projectStartDate={project.start_date ?? null} projectEndDate={project.end_date ?? null} budgetMode={activeVersion.budget_mode} approvedBudgetYears={approvedBudgetYears} currency={project.currency} budgetCurrency={activeBudgetCurrency} canEdit={canWrite} committedByCategory={Object.fromEntries(summaryRows.map((row) => [row.category, canSeeCommitments ? row.committed : null]))} canReadCommitments={canSeeCommitments} ledgerBasis={position.ledgerBasis} onAdjustInDraft={adjustInDraft} onExport={async (payload: BudgetProjectionExport) => {
          const { buildBudgetProjectionCsv } = await import('@/src/lib/budget/budgetProjectionExport');
          const csv = buildBudgetProjectionCsv(payload, {
            locale: i18n.resolvedLanguage ?? i18n.language,
            allYearsLabel: t('projectDetail.budget.allYearsProjectToDate', 'All years (project to date)'),
            budgetCurrency: activeBudgetCurrency,
            projectCurrency: project.currency,
            categoryLabel: (category) => budgetCategoryLabel(category, t),
            pmoBasis: position.ledgerBasis === 'pmo',
          });
          const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
          const link = document.createElement('a'); link.href = url; link.download = payload.scope.kind === 'all' ? 'ProjectBudgetComparison.csv' : 'ProjectBudgetForecast.csv'; link.click(); URL.revokeObjectURL(url);
        }} /></React.Suspense> : <ListState variant="empty" title={t('projectDetail.budget.forecastNeedsActive', 'Activate a budget to view its forecast')} />
        }
      />

      <div ref={versionsRef}>
      <Card role="region" aria-label={t('projectDetail.budget.versionsTitle', 'Budget versions')} className="min-w-0">
        <CardHead actions={<>
            {canWrite && !authoringRefreshNeeded && versions.length > 0 && !draftVersion && <Button variant="outline" size="sm" onClick={() => setShowNewVersionForm(true)}>{t('projectDetail.budget.newVersion', 'New version')}</Button>}
            {versions.length > 0 && <Button id="budget-versions-trigger" variant="ghost" size="sm" onClick={() => setVersionsOpen(true)}>{t('projectDetail.budget.manageVersions', 'Manage versions')}</Button>}
          </>}>
          {t('projectDetail.budget.versionsTitle', 'Budget versions')}
        </CardHead>
        {versions.length > 0 ? <DataTable
          embedded
          rows={versionRows}
          columns={versionColumns}
          rowKey={(version) => version.id}
          onActivate={(version) => { setBudgetView('actual'); setSelectedVersionId(version.id); setVersionsOpen(true); }}
          selectedKey={selectedVersion?.id}
          rowMenu={versionMenu}
          tableId="project-budget-versions-card"
          accessibleName={t('projectDetail.budget.versionsTitle', 'Budget versions')}
          cardBelow={600}
        /> : null}
      </Card>
      </div>

      {versions.some((version) => version.status === 'Archived') && archiveTargetsLoading && (
        <p role="status" className="text-sm text-muted-foreground">{t('budgetArchive.checkingArchivedBudget', 'Checking archived budget status…')}</p>
      )}
      {versions.some((version) => version.status === 'Archived') && !archiveTargetsLoading && archiveTargetsQuery.isError && (
        <StatusNotice tone="warning" flow role="alert">
          <p>{t('budgetArchive.archivedBudgetStatusError', 'Could not check archived budget status.')}</p>
          <Button variant="ghost" size="sm" onClick={() => void archiveTargetsQuery.refetch()}>{t('budgetArchive.retryArchivedBudget', 'Retry archived budget check')}</Button>
        </StatusNotice>
      )}
      {!archiveTargetsLoading && !archiveTargetsQuery.isError && archivedLiveTargets.length > 0 && (
        <StatusNotice tone="warning" flow role="alert">
          {t('budgetArchive.archivedBudgetStillLiveInErp')}
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground" aria-label={t('budgetArchive.stillLiveListAria', 'ERPNext Budget documents that may still be live')}>
            {archivedLiveTargets.map((target, index) => {
              const yearLabel = target.to_fiscal_year
                ? `${target.fiscal_year}–${target.to_fiscal_year}`
                : target.fiscal_year;
              const status = target.push_state === 'pending'
                ? { label: t('projectDetail.budget.pushQueued', 'Queued'), variant: 'progress' as const }
                : target.push_state === 'held'
                  ? { label: t('projectDetail.budget.pushHeld', 'On hold'), variant: 'warn' as const }
                  : target.push_state === 'failed'
                    ? { label: t('projectDetail.budget.pushFailed', 'Not sent'), variant: 'lost' as const }
                    : null;
              return (
                <li key={`${target.source_kind}:${target.fiscal_year}:${target.erp_budget_name}:${index}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{target.source_kind === 'legacy'
                    ? t('budgetArchive.legacyTargetLine', '{{year}} — {{name}} (older push)', { year: yearLabel, name: target.erp_budget_name })
                    : t('budgetArchive.targetLine', '{{year}} — {{name}}', { year: yearLabel, name: target.erp_budget_name })}</span>
                  {status && <StatusPill variant={status.variant}>{status.label}</StatusPill>}
                </li>
              );
            })}
          </ul>
        </StatusNotice>
      )}

      {canViewBudgetEnforcement && <DisclosurePanel label={t('projectDetail.budget.sourcesEnforcement', 'Sources and budget enforcement')} onClick={() => setEnforcementOpened(true)}>
        <div className="mt-3 space-y-3">
          <p className="text-sm text-muted-foreground">{t('projectDetail.budget.sourceDescription', 'Budget totals come from version line items. Spent comes from project finance. Commitments come from qualifying procurement records. Forecasts use the ERP ledger and estimates for the selected client fiscal year.')}</p>
          {enforcementOpened && <React.Suspense fallback={<ListState variant="loading" rows={2} />}><BudgetErpNotice
            projectId={projectId}
            activeVersion={activeVersion}
            hasDraft={Boolean(draftVersion)}
            onOpenDraft={canWrite ? (draftVersionId) => { setBudgetView('actual'); setSelectedVersionId(draftVersionId); setDraftEditorOpen(true); } : undefined}
            onRecover={!canWrite ? undefined : () => {
              setBudgetView('actual');
              if (draftVersion) {
                setSelectedVersionId(draftVersion.id);
                setDraftEditorOpen(true);
              } else if (activeVersion) {
                requestClone(activeVersion.id);
              }
            }}
          /></React.Suspense>}
        </div>
      </DisclosurePanel>}

      <Drawer
        open={Boolean(selectedCategory)}
        title={selectedCategory ? budgetCategoryLabel(selectedCategory.category, t) : ''}
        icon={<Icon name="dollar" />}
        status={selectedCategory && (() => { const status = getStatus(selectedCategory); return status ? <StatusPill variant={status.variant}>{status.label}</StatusPill> : undefined; })()}
        onClose={closeCategory}
        width="lg"
        nestedOpen={Boolean(pendingConfirm)}
        headerActions={selectedCategory && <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {canWrite && <Button variant="primary" size="sm" onClick={adjustInDraft}>{t('projectDetail.budget.adjustInDraft', 'Adjust in a draft')}</Button>}
          <Link className={buttonClasses('outline', 'sm')} to={`/projects/${encodeURIComponent(projectId)}/budget`}>{t('projectDetail.budget.openFullPage', 'Open full page')}</Link>
          {/* B1: the same drawer header as every record — main action · Open full page · ⋯. */}
          <MenuButton items={[{ label: t('projectDetail.budget.exportCategory', 'Export category'), onClick: () => exportRows([selectedCategory], `Budget_${selectedCategory.category}`) }]}
            ariaLabel={t('projectDetail.budget.categoryActions', '{{category}} actions', { category: budgetCategoryLabel(selectedCategory.category, t) })} />
        </div>}
      >
        {selectedCategory && <div className="space-y-5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2 className="text-sm font-semibold">{t('projectDetail.budget.categoryFigures', 'Figures')}</h2>
            {budgetUnit}
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              [t('projectDetail.budget.budgetBeforeTax', 'Budget'), formatBudget(selectedCategory.budget), t('projectDetail.budget.budgetSource', 'Source: selected budget version line items before tax, grouped by category.')],
              [t('projectDetail.budget.spent', 'Spent'), labourUnknown(selectedCategory) ? t('projectDetail.budget.spentUnknown', 'Unknown') : canSeeActuals ? formatSpent(selectedCategory.spent) : '—', actualSource],
              [t('projectDetail.budget.committed', 'Committed'), canSeeCommitments ? formatAmount(selectedCategory.committed) : '—', t('projectDetail.budget.committedSource', 'Source: ordered, received, supplier-invoiced and paid procurement totals in the project currency, including those with no budget category.')],
              [t('projectDetail.budget.leftAfterSpending', 'Left after spending'), formatAmount(selectedCategory.left), categoryLeftFormula],
            ].map(([label, value, source]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums"><Tooltip content={source}><span tabIndex={0}>{value}</span></Tooltip></dd></div>)}
          </dl>
          {/* C4: cost to finish and forecast final are per fiscal year, so they live in Forecast — pointed to, not printed as placeholders. */}
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            {t('projectDetail.budget.forecastPointer', 'Cost to finish and forecast final are set per fiscal year in Forecast.')}
            {canOpenForecast && activeVersion && <button type="button" className="touch-target rounded-sm font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setBudgetView('forecast')}>{t('projectDetail.budget.openForecast', 'Open Forecast')}</button>}
          </p>
          {selectedCategory.used !== null && <div className="flex flex-col items-start gap-1.5"><Tooltip content={categoryUtilizationFormula}><span tabIndex={0} className="text-sm font-medium">{t('projectDetail.budget.percentUsed', '% used')}</span></Tooltip><ProgressBar value={Math.round(selectedCategory.used)} showValue aria-label={t('projectDetail.budget.percentUsedFor', '{{category}} percent used', { category: budgetCategoryLabel(selectedCategory.category, t) })} /></div>}
          <section aria-labelledby="budget-records-heading" className="space-y-2">
            <h2 id="budget-records-heading" className="text-sm font-semibold">{t('projectDetail.budget.recordsBehindSpending', 'Records behind the spending')}</h2>
            <React.Suspense fallback={<ListState variant="loading" rows={2} />}><BudgetOdooCategoryLines projectId={projectId} category={selectedCategory.category} fallback={null} />
              {canSeeActuals
                ? <BudgetSpendingRecords projectId={projectId} category={selectedCategory.category} ledgerBasis={position.ledgerBasis} spent={selectedCategory.spent} currency={spendCurrency} />
                : !odooActuals.onLedger && <p className="text-sm text-muted-foreground">{t('projectDetail.budget.ledgerRowsUnavailable', 'Transaction-level ledger records are unavailable in the project finance summary.')}</p>}
            </React.Suspense>
          </section>
          <section aria-labelledby="budget-category-lines-heading" className="space-y-2">
            <h2 id="budget-category-lines-heading" className="text-sm font-semibold">{t('projectDetail.budget.budgetLineItems', 'Budget line items')}</h2>
            <ul className="divide-y divide-border" aria-label={t('projectDetail.budget.budgetLineItems', 'Budget line items')}>
              {selectedCategory.lines.map((line, index) => <li key={line.id ?? `${line.category}-${line.description}`} className="flex min-w-0 items-start justify-between gap-3 py-2 text-sm"><span className="min-w-0 break-words text-muted-foreground">{line.description || '—'}<span className="ml-2 text-sm">{t('financeCopy.fiscalYear', 'Fiscal year')}: {line.fiscal_year ?? t('financeCopy.unPhased', 'Un-phased')}</span></span><Tooltip content={t('projectDetail.budget.budgetLineSource', 'Source: selected budget version line item.')}><span tabIndex={index === 0 ? 0 : undefined} className="shrink-0 tabular-nums">{formatBudget(Number(line.budgeted_amount))}</span></Tooltip></li>)}
              {selectedCategory.lines.length === 0 && <li className="py-2 text-sm text-muted-foreground">{t('projectDetail.budget.noLineItems', 'No budget line items are recorded for this category.')}</li>}
            </ul>
          </section>
          <section aria-labelledby="budget-notes-heading" className="space-y-2">
            <h2 id="budget-notes-heading" className="text-sm font-semibold">{t('projectDetail.budget.notes', 'Notes')}</h2>
            <p className="text-sm text-muted-foreground">{t('projectDetail.budget.categoryNotesUnavailable', 'No category notes are recorded.')}</p>
          </section>
        </div>}
      </Drawer>

      {(versionsOpen || versionsSeen) && <React.Suspense fallback={<ListState variant="loading" rows={2} />}><BudgetVersionsDrawer
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        versions={versions}
        fallbackCurrency={project.currency}
        canWrite={canWrite}
        hasDraft={Boolean(draftVersion)}
        nestedOpen={Boolean(pendingConfirm)}
        readinessSummary={draftVersion ? (
          <div data-testid="budget-readiness-summary" aria-live="polite" className="mt-2 text-sm text-muted-foreground">
            {readinessMessages.map((message, index) => <p key={`${index}-${message}`}>{message}</p>)}
          </div>
        ) : null}
        onArchive={requestArchive}
        onClone={requestClone}
        onDeleteDraft={requestDeleteDraft}
      /></React.Suspense>}
      {draftVersion && modeSwitchOpen && !authoringRefreshNeeded && (
        <React.Suspense fallback={<ListState variant="loading" rows={2} />}>
        <BudgetModeSwitchDialog
          open={modeSwitchOpen && !authoringRefreshNeeded}
          versionId={draftVersion.id}
          currentMode={draftMode}
          lines={draftVersion.line_items}
          fiscalYearNames={fiscalYearNames}
          currency={draftVersion.currency || project.currency}
          contextKey={modeSwitchContextKey}
          loading={mutations.switchDraftMode.isPending}
          onConfirm={changeDraftMode}
          onCancel={() => setModeSwitchOpen(false)}
        />
        </React.Suspense>
      )}
      {pasteOpen && !pasteTargetChanged && draftVersion?.id === pasteTargetId && canPaste && !authoringRefreshNeeded && (
        <React.Suspense fallback={<ListState variant="loading" rows={2} />}>
        <BudgetPasteRowsDialog
          key={draftVersion.id}
          onClose={() => setPasteTargetId(null)}
          onDirtyChange={setPasteDirty}
          projectId={projectId}
          targetId={draftVersion.id}
          selectedId={selectedVersion?.id ?? null}
          isDraft={selectedVersion?.status === 'Draft'}
          canCreate={can('create', 'budgetLine')}
          canEdit={can('edit', 'budgetLine')}
          currency={draftVersion.currency || project.currency}
          versionLabel={`${draftVersion.name} · v${draftVersion.version}`}
        />
        </React.Suspense>
      )}
      {!authoringRefreshNeeded && budgetConfirm}
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { const pending = pendingLeave; setPendingLeave(null); pending?.leave(); }}
        onKeepEditing={() => { const pending = pendingLeave; setPendingLeave(null); pending?.stay(); }}
      />
    </div>
  );
};

export default ProjectBudget;
