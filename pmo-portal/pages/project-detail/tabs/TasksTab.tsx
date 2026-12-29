import React, { useCallback, useDeferredValue, useMemo, useReducer, useState, useEffect, useRef } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ProjectIntegrationsCard } from '@/src/components/projects/ProjectIntegrationsCard';
import { statusLabel } from '@/src/lib/status/statusMap';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { useTasks, useTaskMutations, useAssignableProfiles } from '@/src/hooks/useTasks';
import { useTaskSourceIssues } from '@/src/hooks/useTaskSourceIssues';
import { useMilestones } from '@/src/hooks/useMilestones';
import { useTaskGroups } from '@/src/hooks/useTaskGroups';
import { buildRollups, collectDescendants, countedTasks } from '@/src/lib/tasks/taskTree';
import { baselineCounts, projectBaseline } from '@/src/lib/tasks/taskBaseline';
import { formatDay } from '@/src/lib/format';
import { BaselineControls, BaselineDialog, type BaselineAction } from './TimelineBaseline';
import type { SubtaskDraft, TaskInput } from '@/src/lib/db/tasks';
import { MoveTaskDialog, NewGroupingDialog } from './TaskOutlineDialogs';
import { boardOrder, compareTaskOrder, placePatch, taskMoves } from './taskViewModel';
import { useReorderTasks } from '@/src/hooks/useReorderTasks';
import { saveDependencyEdges } from '@/src/lib/saveDependencyEdges';
import { settleLimited } from '@/src/lib/settleLimited';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { classifyExternalError } from '@/src/lib/adapterSeam/pendingPush';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { useTaskRouteState } from '@/src/hooks/useOwnershipCacheSync';
import { IDLE_PENDING_PUSH, type PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import { recordLinkOf, type ProjectTabTask, type TaskStatus, type TaskPatch } from '@/src/lib/db/tasks';

// The Gantt chart and the ReUI calendar (~100 KB) are heavy; only their own views pay for them.
const ProjectGantt = lazyWithPreload(() => import('../ProjectGantt'));
const TaskCalendarView = lazyWithPreload(() => import('./TaskCalendarView').then((m) => ({ default: m.TaskCalendarView })));
import TaskBoard from './TaskBoard';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import MilestoneGroupedList, { type TaskRowMenuItem, type TaskSelection } from './MilestoneGroupedList';
import TasksGrid from './TasksGrid';
import { ListFilterChips } from '../../lists/ListFilterChips';
import TaskGroupsPanel from './TaskGroupsPanel';
import { useProjectTaskColumns } from './TaskList';
import type { TaskTreeView } from './TaskList';
import { TasksBulkBar, TasksCreateAction, TasksHeaderMenus, BULK_UNASSIGNED } from './TasksToolbar';
import { tasksToolbar } from './tasksBlockConfig';
import CreateFromTemplateDialog from './CreateFromTemplateDialog';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import type { ViewMode, TaskScope, BulkAction, GroupMode } from './taskViewModel';
import {
  EMPTY_TASK_LIST_VIEW, TASK_SUMMARY_MIN, TASK_SUMMARY_STATUSES, TASKS_LIST_ID, applyTaskListView, taskFilterDefs,
  taskFilterStateOfValues, taskFilterValues, taskListViewFromParams, taskListViewToParams, taskSummaryConfig,
  type TaskListViewState,
} from './tasksListView';

import { cycleSort, useColumnVisibility, type SortState } from '@/src/components/templates/table';
const TaskRecordDrawer = lazyWithPreload(() => import('./TaskRecordDrawer'));
const TaskFormModal = lazyWithPreload(() => import('./TaskFormModal'));
/** The column factory needs a tree for its cells only: the chooser asks for the labels, not the fold state. */
const EMPTY_TREE: TaskTreeView = { depths: new Map(), rollups: new Map(), collapsed: new Set(), onToggle: () => undefined };

/** #2104: hoisted once. A fresh `{}` per render handed the memoised task tables a new prop identity
 *  on every render even when nothing was pending. */
const EMPTY_PENDING_PUSH: Record<string, PendingPushState> = {};

export interface TasksTabProps {
  projectId: string;
  projectName?: string;
  /** #3282: when set, scopes the task workspace to this work order (the SPK Tasks tab). */
  workOrderId?: string;
  onCountChange?: (count: number | null) => void;
}

const TasksTab: React.FC<TasksTabProps> = (props) => {
  return <TasksWorkspace {...props} />;
};

/**
 * Project Tasks tab — the per-project task register (crud-components §9.7,
 * rbac-visibility §F). Create / edit / assign / status / delete + dependency
 * add/remove, all gated via `can()` on the REAL JWT role. The single carefully
 * gated split: an Engineer may change the status of their OWN assigned task
 * only (the status control is the one editable affordance; everything else is
 * static), enforced by the column-pinned RLS (migration 0016) — the FE is the
 * clarity projection, RLS is the authority.
 *
 * Composition (XG03-005 / T-44): this workspace owns permissions, task selection and
 * mutation callbacks, and exposes the SAME status-action interface to every view — the
 * list columns (TaskList), the board (TaskBoard), the grouped list (MilestoneGroupedList)
 * and the form (TaskFormModal). Shared view vocabulary lives in taskViewModel; the
 * toolbar (TasksToolbar) and the record drawer (TaskRecordDrawer) sit beside this file.
 */
const TasksWorkspace: React.FC<TasksTabProps> = ({ projectId, projectName = '', workOrderId, onCountChange }) => {
  const { t } = useTranslation('project');
  // Load the refusal catalogue before a task write can need it.
  useTranslation('refusals');
  const { t: tStatus } = useTranslation('status');
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const currentUserId = currentUser?.id ?? null;
  const organizationDay = useFxOrgDay(true).day;
  // #2088: the fallback for a missing fx org-day read is still an ORGANIZATION-day read
  // (useOrgToday), never the viewer device's local day.
  const orgToday = useOrgToday();
  const today = organizationDay ?? orgToday;
  const { toast } = useToast();
  const { data, isPending, isError, isFetched, isFetching, refetch, related } = useTasks(projectId, { tab: true });
  const afterFirstData = useAfterFirstData();
  const [formTarget, setFormTarget] = useState<{ task: ProjectTabTask | null; defaultMilestoneId?: string | null; defaultTaskGroupId?: string | null; addSubtask?: boolean } | null>(null);
  useEffect(() => {
    if (isPending || isError || data == null) onCountChange?.(null);
    else onCountChange?.(workOrderId ? data.filter((task) => task.work_order_id === workOrderId).length : data.length);
  }, [data, isError, isPending, onCountChange, workOrderId]);
  const { data: assignableProfiles, isPending: profilesPending, isError: profilesError, refetch: refetchProfiles } =
    useAssignableProfiles({ enabled: afterFirstData || formTarget !== null });
  const { batch, create, createTree, update, moveBranch, setBaseline, clearBaseline, updateStatus, remove, archive, addDependency, removeDependency, pendingPushByTask = EMPTY_PENDING_PUSH } =
    useTaskMutations(projectId);
  // #2104: the mutation objects are re-created every render but `mutateAsync` is not, so the write
  // callbacks below depend on the function and keep their identity.
  const updateStatusAsync = updateStatus.mutateAsync;
  const updateAsync = update.mutateAsync;
  const archiveAsync = archive.mutateAsync;
  const { data: milestones } = useMilestones(projectId);
  const { data: cachedTaskGroups } = useTaskGroups(projectId, false);
  const taskGroupRows = related?.groups ?? cachedTaskGroups;
  // #2679: the group manager stays out of the tab until the project has a group or a manager asks for it from the menu.
  const [groupsRequested, setGroupsRequested] = useState(false);
  const activeTaskGroups = useMemo(() => (taskGroupRows ?? []).filter((g) => !g.archived_at), [taskGroupRows]);
  const { data: cachedWorkOrders } = useProjectWorkOrders(projectId, false);
  const workOrders = related?.orders ?? cachedWorkOrders;
  // One label per work order, shared by the filter and the group-by-work-order sections (#3192).
  const workOrderLabels = useMemo(() => new Map((workOrders ?? []).map((w) => [w.id, w.wo_number ? `${w.wo_number} · ${w.title}` : w.title])), [workOrders]);
  // #2531: the work-order link and proof flag are structure edits (migration 0991 refuses any other writer).
  const canStructure = realRole === 'Admin' || realRole === 'Executive' || realRole === 'Project Manager';
  const location = useLocation();
  const navigate = useNavigate();

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const view: ViewMode = requestedView === 'board' || requestedView === 'timeline' || requestedView === 'calendar' ? requestedView : 'list';
  const hashTaskId = location.hash.startsWith('#task-') ? location.hash.slice('#task-'.length) : null;
  // #3281: legacy #task-<id> deep links redirect to the dedicated /tasks/<id> record page.
  useEffect(() => {
    if (!hashTaskId) return;
    void navigate(`/tasks/${encodeURIComponent(hashTaskId)}`, { replace: true });
  }, [hashTaskId, navigate]);
  const requestedScope = searchParams.get('scope');
  const scope: TaskScope = requestedScope === 'mine' || requestedScope === 'all'
    ? requestedScope
    : realRole === 'Engineer' ? 'mine' : 'all';
  // #3192: how the list is grouped, kept in the link like the view and scope.
  const groupMode: GroupMode = searchParams.get('group') === 'workOrder' ? 'workOrder' : 'phase';
  const setGroupMode = useCallback((mode: GroupMode) => {
    const next = new URLSearchParams(searchParams);
    if (mode === 'workOrder') next.set('group', mode); else next.delete('group');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set());
  const [bulkAction, setBulkAction] = useState<BulkAction>(null);
  /** #2104: clear the row selection only when there IS one. Re-seating an empty `Set` on every
   *  keystroke gave `taskSelection` (and the grouped table) a new identity with nothing selected. */
  const clearSelection = useCallback(() => {
    setSelectedTaskIds((current) => (current.size === 0 ? current : new Set()));
    setBulkAction(null);
  }, []);
  const setTaskView = useCallback((nextView: ViewMode) => {
    clearSelection();
    const next = new URLSearchParams(searchParams);
    next.set('scope', scope);
    next.set('view', nextView);
    void navigate({ pathname: location.pathname, search: `?${next}`, hash: location.hash }, { replace: true, state: location.state });
  }, [clearSelection, scope, searchParams, navigate, location.pathname, location.hash, location.state]);
  const setTaskScope = useCallback((nextScope: TaskScope) => {
    clearSelection();
    const next = new URLSearchParams(searchParams);
    next.set('scope', nextScope);
    next.set('view', view);
    void navigate({ pathname: location.pathname, search: `?${next}`, hash: location.hash }, { replace: true, state: location.state });
  }, [clearSelection, view, searchParams, navigate, location.pathname, location.hash, location.state]);
  // #2905: opening the drawer writes ?open=, so `searchParams` — and with it react-router's
  // `setSearchParams` — changes identity on every drawer toggle. `onOpenTask` sits among the
  // columns' deps (#2104: stable callbacks so the memoised tables bail out), so the callback
  // reads the router through a latest ref and keeps ONE identity for the page's life; the
  // updater form still sees the fresh params at call time.
  const setSearchParamsRef = useRef(setSearchParams);
  useEffect(() => { setSearchParamsRef.current = setSearchParams; }, [setSearchParams]);
  const openTask = useCallback((task: ProjectTabTask) => {
    setSearchParamsRef.current((current) => {
      const next = new URLSearchParams(current);
      next.set('open', task.id);
      return next;
    });
  }, []);
  const closeTask = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  // defaultMilestoneId / defaultTaskGroupId — pre-populated when clicking "Add task" within a section;
  // addSubtask opens the task's form with one subtask row ready (#2807).
  const [fromTemplate, setFromTemplate] = useState(false);
  const [moveTarget, setMoveTarget] = useState<ProjectTabTask | null>(null);
  const [newGrouping, setNewGrouping] = useState<'group' | 'phase' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectTabTask | null>(null);
  const [bulkStatus, setBulkStatus] = useState<TaskStatus | ''>('');
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [bulkDueDate, setBulkDueDate] = useState('');
  const [bulkClearDueDate, setBulkClearDueDate] = useState(false);
  const [bulkPending, setBulkPending] = useState(false);
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  // #2079: Show archived and the search live in the address like the chips below.
  const setListParam = useCallback((key: 'archived' | 'q', value: string) => {
    setSearchParamsRef.current((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  }, []);
  const showArchived = searchParams.get('archived') === 'true';
  const setShowArchived = useCallback((next: boolean) => setListParam('archived', next ? 'true' : ''), [setListParam]);
  // #3278/#3283: the three chips live in the address (?status= ?wo= ?assignee=), so a reload keeps
  // them and an SPK's task list can arrive filtered by `?wo=`.
  // Keyed by value: opening a task writes `?open=`, which must not look like a filter change (it
  // would rebuild the tasks, the outline and every column, and repaint each row — #2905).
  const parsedFilter = taskListViewFromParams(searchParams);
  const filterState = useMemo(
    () => parsedFilter,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the three primitives are the key
    [parsedFilter.status, parsedFilter.workOrder, parsedFilter.assignee],
  );
  const setFilterState = useCallback((next: TaskListViewState) => {
    clearSelection();
    setSearchParams(taskListViewToParams(next, searchParams), { replace: true });
  }, [clearSelection, searchParams, setSearchParams]);
  const searchText = searchParams.get('q') ?? '';
  const [searchResetKey, resetSearchBox] = useReducer((n: number) => n + 1, 0);
  const onSearchText = useCallback((value: string) => { setListParam('q', value); clearSelection(); }, [clearSelection, setListParam]);
  const integrationsRef = useRef<HTMLDivElement>(null);

  // Structure write = the row's creator or a delivery manager. `canEditTask` is the per-row answer.
  // ⚑ The first wiring called
  // `may('edit','task')` with NO ctx — the record-scoped predicate fails closed on missing
  // identity, so an Engineer could create a task and then not edit it: the exact incoherence the
  // ruling exists to prevent, invisible to every non-rendered test (3-lens review, C1).
  const route = useTaskRouteState(projectId);
  const routeKnown = route !== 'unknown';
  const canCreate = routeKnown && may('create', 'task');
  const externallyOwned = route === 'external';
  const canEditTask = useCallback((task: ProjectTabTask): boolean =>
    routeKnown && may('edit', 'task', {
      currentUserId,
      record: { created_by: task.created_by, assignee_id: task.assignee_id, externallyOwned },
    }), [currentUserId, externallyOwned, may, routeKnown]);
  const canDelete = routeKnown && may('delete', 'task');
  // #2587 FR-RLT-004: clearing a record link follows the same per-row scope the database enforces.
  const canLinkTask = useCallback((task: ProjectTabTask): boolean =>
    routeKnown && may('link', 'task', {
      currentUserId,
      record: { created_by: task.created_by, assignee_id: task.assignee_id, externallyOwned },
    }), [currentUserId, externallyOwned, may, routeKnown]);

  // ADR-0056: the per-task pending-push badge wires in ONLY when task writes route externally
  // (ClickUp-owned). PMO-owned orgs stay byte-for-byte — no badge chrome at all (AC-CUA-061).
  const canArchive = routeKnown && may('archive', 'task');

  // Review fix #5 — one headline for one event: an externally-routed write fails through the SAME
  // vocabulary the badge renders (classifyExternalError), so the toast and the badge never disagree.
  // PMO-owned writes keep the Postgres-code classifier (classifyMutationError).
  const classifyWriteError = useCallback((err: unknown) =>
    externallyOwned ? classifyExternalError(err) : classifyMutationError(err), [externallyOwned]);

  const all = useMemo(() => data ?? [], [data]);
  // #3282: the SPK Tasks tab is the same workspace, scoped to the work order it sits on.
  const baseTasks = useMemo(
    () => (workOrderId ? all.filter((task) => task.work_order_id === workOrderId) : all),
    [all, workOrderId],
  );
  // #2807: a parent's figures come from its leaves, over the whole project (a filter never changes them).
  const rollups = useMemo(() => buildRollups(all), [all]);
  const milestoneList = useMemo(() => milestones ?? [], [milestones]);
  // #1574: the plan of the whole project, read from the same task list. The switch starts on once there is one.
  const baseline = useMemo(() => projectBaseline(all), [all]);
  const [baselineHidden, setBaselineHidden] = useState(false);
  const shownBaseline = baselineHidden ? null : baseline;
  const [baselineAction, setBaselineAction] = useState<BaselineAction | null>(null);
  // The baseline is the plan of the phases, so it follows the phase write rule; like the other project-wide menus it stays off a work order's tab.
  const canSetBaseline = !workOrderId && may('edit', 'milestone');

  // Archived rows stay out of the working list unless the toolbar disclosure is enabled.
  const visibleTasks = useMemo(
    () => (showArchived ? baseTasks : baseTasks.filter((t) => t.archived_at == null)),
    [baseTasks, showArchived],
  );
  const scopedTasks = useMemo(
    () => scope === 'mine' ? visibleTasks.filter((task) => task.assignee_id === currentUserId) : visibleTasks,
    [currentUserId, scope, visibleTasks],
  );
  // #2104: the filter runs on the DEFERRED search text, so a keystroke commits the input at urgent
  // priority and the filtered set, tables and column builder recompute once in the deferred commit.
  const deferredSearchText = useDeferredValue(searchText);
  // #3282: inside a work order the work-order filter is the record's own context, not a choice, so
  // the address cannot widen or narrow it away.
  const effectiveFilterState = useMemo(
    () => (workOrderId ? { ...filterState, workOrder: workOrderId } : filterState),
    [filterState, workOrderId],
  );
  // #3278: what the three chips and the search keep is the list block's configuration
  // (tasksListView), not a private copy of the rule inside this page.
  const filteredTasks = useMemo(
    () => applyTaskListView(
      scopedTasks,
      effectiveFilterState,
      deferredSearchText,
    ),
    [deferredSearchText, effectiveFilterState, scopedTasks],
  );
  // Each piece of work counts once: a parent is a roll-up (countedTasks), so the status mix and the board read leaves.
  const countedIds = useMemo(() => new Set(countedTasks(all).map((x) => x.id)), [all]);
  const countedScoped = useMemo(() => scopedTasks.filter((x) => countedIds.has(x.id) || x.archived_at != null), [countedIds, scopedTasks]);
  const leafTasks = useMemo(() => filteredTasks.filter((x) => !rollups.has(x.id)), [filteredTasks, rollups]);
  const selectedTaskId = searchParams.get('open');
  const selectedTask = selectedTaskId ? all.find((task) => task.id === selectedTaskId) ?? null : null;

  /** May the current viewer set THIS task's status? Managers: any; Engineer: own only. */
  const canSetStatus = useCallback((t: ProjectTabTask): boolean =>
    routeKnown && may('edit', 'taskStatus', { currentUserId, record: { assignee_id: t.assignee_id } }),
  [currentUserId, may, routeKnown]);
  useEffect(() => {
    const taskIds = new Set(all.map((task) => task.id));
    setSelectedTaskIds((current) => {
      const next = new Set([...current].filter((id) => taskIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [all]);
  const selectedTasks = useMemo(() => all.filter((task) => selectedTaskIds.has(task.id)), [all, selectedTaskIds]);
  const canBulkStatus = selectedTasks.length > 0 && selectedTasks.every(canSetStatus);
  const canBulkEdit = selectedTasks.length > 0 && selectedTasks.every(canEditTask);
  const canBulkArchive = canArchive && !externallyOwned && selectedTasks.some((task) => task.archived_at == null);
  const canApplyBulk = bulkAction === 'status' ? canBulkStatus
    : bulkAction === 'archive' ? canBulkArchive
      : canBulkEdit;
  const taskSelection: TaskSelection = useMemo(() => ({
    selectedIds: selectedTaskIds,
    onChange: (ids) => {
      setSelectedTaskIds(ids);
      if (ids.size === 0) setBulkAction(null);
    },
    rowLabel: (task) => t('projectDetail.tasks.selectTask', 'Select task {{name}}', { name: task.name }),
  }), [selectedTaskIds, t]);

  // When milestones exist, show the grouped layout even when there are no tasks yet
  // so users can see the "Add task" affordance within each group (AC-DEL-011).
  // A retry without cached data switches back to pending. Keep its button mounted for keyboard users.
  const retrying = isFetching && (isError || (isPending && isFetched));
  const countsReady = !isPending && !isError && data != null;
  const state: 'loading' | 'empty' | 'error' | undefined = isPending && !retrying
    ? 'loading'
    : isError || !data
      ? 'error'
      : workOrderId
        ? (baseTasks.length === 0 ? 'empty' : undefined)
        : all.length === 0 && milestoneList.length === 0 && activeTaskGroups.length === 0
          ? 'empty'
          : undefined;

  // ── Mutations ───────────────────────────────────────────────────────────
  // Resolves true when the write landed, false when it was skipped or failed (the board drop rolls back on false).
  const onStatusChange = useCallback(async (task: ProjectTabTask, status: TaskStatus): Promise<boolean> => {
    if (status === task.status || !canSetStatus(task)) return false;
    try {
      await updateStatusAsync({ id: task.id, status });
      toast(
        t('projectDetail.tasks.toast.statusUpdated', 'Status updated'),
        t('projectDetail.tasks.toast.statusDetail', '{{task}} is now {{status}}', {
          task: task.name,
          status: statusLabel('task', status, t),
        }),
        'success',
      );
      return true;
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
      return false;
    }
  }, [canSetStatus, classifyWriteError, t, toast, updateStatusAsync]);
  // The columns' write seam (#2104): a stable identity so the memoised tables keep theirs.
  const onRowStatusChange = useCallback(
    (row: ProjectTabTask, status: TaskStatus) => void onStatusChange(row, status),
    [onStatusChange],
  );

  // Timeline drag / edge-resize (#1980): same gate as editing the task, same classifier as every
  // other task write. Resolves false on failure so the bar snaps back.
  const onReschedule = useCallback(async (task: ProjectTabTask, patch: TaskPatch): Promise<boolean> => {
    if (!canEditTask(task)) return false;
    try {
      await updateAsync({ id: task.id, patch });
      return true;
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
      return false;
    }
  }, [canEditTask, classifyWriteError, toast, updateAsync]);

  const onUnlink = useCallback(async (task: ProjectTabTask) => {
    if (!canLinkTask(task)) return;
    try {
      await updateAsync({ id: task.id, patch: { procurement_id: null, expense_claim_id: null, material_request_id: null } });
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    }
  }, [canLinkTask, classifyWriteError, toast, updateAsync]);

  const onArchive = useCallback(async (task: ProjectTabTask) => {
    if (!canArchive || externallyOwned) return;
    try {
      await archiveAsync({ id: task.id, archived: task.archived_at == null });
      toast(
        task.archived_at == null
          ? t('projectDetail.tasks.toast.archived', 'Task archived')
          : t('projectDetail.tasks.toast.restored', 'Task restored'),
        task.name,
        'success',
      );
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    }
  }, [archiveAsync, canArchive, classifyWriteError, externallyOwned, t, toast]);

  const onDeleteConfirm = async () => {
    if (!deleteTarget || !canDelete) return;
    const target = deleteTarget;
    try {
      await remove.mutateAsync(target.id);
      toast(t('projectDetail.tasks.toast.deleted', 'Task deleted'), target.name, 'success');
      setDeleteTarget(null);
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
      setDeleteTarget(null);
    }
  };

  const applyBulkAction = async () => {
    if (!bulkAction || !selectedTasks.length || bulkPending) return;
    if ((bulkAction === 'assignee' || bulkAction === 'due') && !canBulkEdit) return;
    if (bulkAction === 'archive' && !canBulkArchive) return;
    if (bulkAction === 'status' && (!bulkStatus || !canBulkStatus)) return;
    if (bulkAction === 'assignee' && !bulkAssignee) return;
    if (bulkAction === 'due' && !bulkDueDate && !bulkClearDueDate) return;

    const targets = bulkAction === 'archive'
      ? selectedTasks.filter((task) => task.archived_at == null)
      : selectedTasks;
    if (!targets.length) return;

    setBulkPending(true);
    try {
      const results = await batch(() => settleLimited(targets, 4, (task) => {
        if (bulkAction === 'status') return updateStatus.mutateAsync({ id: task.id, status: bulkStatus as TaskStatus });
        if (bulkAction === 'assignee') return update.mutateAsync({ id: task.id, patch: { assignee_id: bulkAssignee === BULK_UNASSIGNED ? null : bulkAssignee } });
        if (bulkAction === 'due') return update.mutateAsync({ id: task.id, patch: { end_date: bulkClearDueDate ? null : bulkDueDate || null } });
        return archive.mutateAsync({ id: task.id, archived: true });
      }));
      const failed = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failed.length) {
        const { headline, detail } = classifyWriteError(failed[0].reason);
        const succeeded = results.length - failed.length;
        toast(headline, `${t('projectDetail.tasks.bulk.toast.partial', '{{succeeded}} updated; {{failed}} failed. Review the selected tasks and retry.', { succeeded, failed: failed.length })}${detail ? ` ${detail}` : ''}`, 'warning');
        return;
      }
      toast(
        t('projectDetail.tasks.bulk.toast.updated', 'Tasks updated'),
        t('projectDetail.tasks.bulk.toast.detail', '{{count}} tasks updated.', { count: targets.length }),
        'success',
      );
      clearSelection();
      setBulkStatus('');
      setBulkAssignee('');
      setBulkDueDate('');
      setBulkClearDueDate(false);
    } finally {
      setBulkPending(false);
    }
  };

  // The task row stays ProjectTabTask end to end; hierarchy is only reflected in the primary cell.
  // #2104: every entry is a stable callback or a primitive, so the column factory keeps its identity
  // across unrelated re-renders and the memoised tables bail out.
  // JOB-F17: the source-issue read is one per page; the Map itself is the read's cached result, so its
  // identity changes only when a refetch lands.
  // The tab read already carries each task's source issue; the by-ids read stays only for a tab read that did not arrive.
  const tabSourceIssues = related?.sourceIssues;
  const sourceIssues = useTaskSourceIssues(tabSourceIssues ? [] : all.map((task) => task.id));
  const sourceIssueMap = useMemo(() => tabSourceIssues ?? sourceIssues.data ?? new Map<string, string>(), [tabSourceIssues, sourceIssues.data]);
  const taskColumnDeps = useMemo(() => ({
    today,
    highlightedTaskId: null,
    sourceIssues: sourceIssueMap,
    onOpenTask: openTask,
    canSetStatus,
    statusBusy: updateStatus.isPending,
    onStatusChange: onRowStatusChange,
    pendingPushByTask,
  }), [sourceIssueMap, openTask, canSetStatus, onRowStatusChange, pendingPushByTask, today, updateStatus.isPending]);
  const buildColumns = useProjectTaskColumns(taskColumnDeps);

  // QA PMO-009: the manual order. A column sort or a time view has its own order, so no move is offered there.
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const { mutateAsync: reorderAsync, isPending: reordering } = useReorderTasks(projectId);
  // Only the List has a column sort. The Board keeps its manual order, whatever the List was sorted by.
  const sorted = view === 'list' && !!sort;
  const canReorder = canStructure && routeKnown && !externallyOwned && (view === 'board' || view === 'list');
  const boardTasks = useMemo(() => boardOrder(leafTasks), [leafTasks]);
  // The same places the list draws: under a parent, else the group or phase (or the work order), finished apart.
  const listPlaces = useMemo(() => {
    const live = all.filter((task) => task.archived_at == null);
    const ids = new Set(live.map((task) => task.id));
    const groupIds = new Set(activeTaskGroups.map((group) => group.id));
    const shown = live.map((task) => {
      const rollup = rollups.get(task.id);
      return rollup ? { ...task, status: rollup.status, end_date: rollup.end } : task;
    });
    const keyOf = (task: ProjectTabTask) => [
      task.status === 'Done',
      task.parent_task_id && ids.has(task.parent_task_id) ? task.parent_task_id
        : groupMode === 'workOrder' ? task.work_order_id
          : task.task_group_id && groupIds.has(task.task_group_id) ? task.task_group_id : task.milestone_id,
    ].join(':');
    return { shown, keyOf, byId: new Map(shown.map((task) => [task.id, keyOf(task)])) };
  }, [activeTaskGroups, all, groupMode, rollups]);
  const moves = useMemo(() => {
    if (!canReorder) return null;
    const visible = new Set((view === 'board' ? leafTasks : filteredTasks).map((task) => task.id));
    if (view === 'board') return taskMoves(boardOrder(all.filter((task) => task.archived_at == null && !rollups.has(task.id))), visible, (task) => task.status, () => 0);
    return taskMoves(listPlaces.shown, visible, listPlaces.keyOf, compareTaskOrder);
  }, [all, canReorder, filteredTasks, leafTasks, listPlaces, rollups, view]);
  // #3707: drag to a place. The save is the one all-or-nothing write Move up and Move down use. A refused write changes
  // nothing on screen: the order only moves once the saved one is read back, so the task is still where it was.
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const onDropTask = useCallback(async (id: string, anchor: string, edge: 'before' | 'after') => {
    const ids = sorted ? [] : moves?.drop(id, anchor, edge);
    if (!ids?.length) return;
    setReorderingId(id);
    setFailedId(null);
    try {
      await reorderAsync(ids);
      // For screen readers: where the task now stands among the tasks of its place.
      const placeOf = (taskId: string) => view === 'board' ? all.find((x) => x.id === taskId)?.status : listPlaces.byId.get(taskId);
      const mates = ids.filter((x) => placeOf(x) === placeOf(id));
      setAnnouncement(t('projectDetail.tasks.reorder.dropped', '{{name}} moved to position {{position}} of {{total}}.', {
        name: all.find((x) => x.id === id)?.name ?? '', position: mates.indexOf(id) + 1, total: mates.length,
      }));
    } catch (err) {
      setFailedId(id);
      const { headline, detail } = classifyWriteError(err);
      toast(
        t('projectDetail.tasks.reorder.failedTitle', 'The order was not saved'),
        t('projectDetail.tasks.reorder.failedDetail', '{{reason}} The task is back where it was.', { reason: (detail || headline).replace(/([^.!?])$/, '$1.') }),
        'warning',
      );
    } finally {
      setReorderingId(null);
    }
  }, [all, classifyWriteError, listPlaces, moves, reorderAsync, sorted, t, toast, view]);
  const onReorder = useCallback(async (task: ProjectTabTask, step: -1 | 1) => {
    const ids = moves?.order(task.id, step);
    if (!ids?.length) return;
    setReorderingId(task.id);
    setFailedId(null);
    try {
      await reorderAsync(ids);
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    } finally {
      setReorderingId(null);
    }
  }, [classifyWriteError, moves, reorderAsync, toast]);

  const rowMenu = useCallback((task: ProjectTabTask): TaskRowMenuItem[] => {
    const items: TaskRowMenuItem[] = [{
      label: t('comments.open', 'Comments'),
      onClick: () => openTask(task),
    }];
    // Merge of #568 (per-row creator gate) and #547 (extraction): the gate decides, the label is
    // translated, and the row param is `task` — `t` belongs to i18next in this scope.
    if (canEditTask(task))
      items.push({
        label: t('projectDetail.tasks.action.edit', 'Edit'),
        onClick: () => setFormTarget({ task }),
      });
    if (canCreate && canEditTask(task) && task.archived_at == null)
      items.push({
        label: t('projectDetail.tasks.action.addSubtask', 'Add subtask'),
        onClick: () => setFormTarget({ task, addSubtask: true }),
      });
    if (canEditTask(task) && task.archived_at == null)
      items.push({
        label: t('projectDetail.tasks.action.move', 'Move…'),
        onClick: () => setMoveTarget(task),
      });
    if (moves && task.archived_at == null)
      items.push(
        { label: t('projectDetail.tasks.action.moveUp', 'Move up'), onClick: () => void onReorder(task, -1), disabled: reordering || sorted || !moves.neighbour(task.id, -1) },
        { label: t('projectDetail.tasks.action.moveDown', 'Move down'), onClick: () => void onReorder(task, 1), disabled: reordering || sorted || !moves.neighbour(task.id, 1) },
      );
    if (canArchive && !externallyOwned) {
      items.push({
        label:
          task.archived_at == null
            ? t('projectDetail.tasks.action.archive', 'Archive')
            : t('projectDetail.tasks.action.unarchive', 'Unarchive'),
        onClick: () => void onArchive(task),
      });
    }
    if (canDelete)
      items.push({
        label: t('projectDetail.tasks.action.delete', 'Delete'),
        onClick: () => setDeleteTarget(task),
        danger: true,
      });
    return items;
  }, [canArchive, canCreate, canDelete, canEditTask, externallyOwned, moves, onArchive, onReorder, openTask, reordering, sorted, t]);

  /** #3845: why this task's menu holds fewer actions than a delivery role gets. Nothing while the tasks' owner is not known. */
  const rowMenuReason = useCallback((task: ProjectTabTask): string | undefined => {
    if (!routeKnown || canEditTask(task)) return undefined;
    if (externallyOwned) return t('projectDetail.tasks.menu.reasonExternal', 'This task is owned by ClickUp. Change it there.');
    return task.created_by == null
      ? t('projectDetail.tasks.menu.reasonApp', 'This task was created by the app.')
      : t('projectDetail.tasks.menu.reasonOthers', 'Edit is for tasks you created.');
  }, [canEditTask, externallyOwned, routeKnown, t]);

  // Stable per-group "Add task" seam (#2104): the grouped table's memo compares this prop.
  const onAddTaskInGroup = useCallback(
    ({ milestoneId, taskGroupId }: { milestoneId: string | null; taskGroupId: string | null }) =>
      setFormTarget({ task: null, defaultMilestoneId: milestoneId, defaultTaskGroupId: taskGroupId }),
    [],
  );

  /** Saves the subtask rows typed in the form under `parent` (a new or an existing task), in one request. */
  const saveSubtasks = useCallback(async (root: TaskInput | null, parent: ProjectTabTask | null, drafts: SubtaskDraft[]) => {
    const place = parent
      ? { project_id: projectId, milestone_id: parent.milestone_id ?? null, task_group_id: canStructure ? parent.task_group_id ?? null : null }
      : { project_id: projectId, milestone_id: root?.milestone_id ?? null, task_group_id: canStructure ? root?.task_group_id ?? null : null };
    await createTree.mutateAsync([root, parent?.id ?? null, drafts, place]);
  }, [canStructure, createTree, projectId]);

  const [moveRecovery, setMoveRecovery] = useState<{ taskId: string; parent: string | null; place: string | null; patch: Partial<TaskInput>; failed: string[]; moved: number } | null>(null);
  /** Retain acknowledged writes so retry never repeats an already moved row. */
  const onMove = useCallback(async (task: ProjectTabTask, parentTaskId: string | null, place: string | null) => {
    const placed = place === null ? null : placePatch(place);
    if (placed && !canStructure) delete placed.task_group_id; // a group write is a structure edit (database-enforced)
    let recovery = moveRecovery;
    if (recovery && (recovery.taskId !== task.id || recovery.parent !== parentTaskId || recovery.place !== place)) {
      throw new Error(t('projectDetail.tasks.move.finishRetry', 'Retry the unfinished move with its original destination first.'));
    }
    if (!recovery && !externallyOwned) {
      // #2996: one all-or-nothing write. The partial-result path below stays for externally owned projects.
      await moveBranch.mutateAsync({ id: task.id, patch: { ...(parentTaskId !== (task.parent_task_id ?? null) ? { parent_task_id: parentTaskId } : {}), ...(placed ?? {}) } });
      toast(t('projectDetail.tasks.toast.moved', 'Task moved'), task.name, 'success');
      setMoveTarget(null);
      return;
    }
    if (!recovery) {
      await update.mutateAsync({ id: task.id, patch: { ...(parentTaskId !== (task.parent_task_id ?? null) ? { parent_task_id: parentTaskId } : {}), ...(placed ?? {}) } });
      recovery = { taskId: task.id, parent: parentTaskId, place, patch: placed ?? {}, failed: placed ? [...collectDescendants(task.id, all)] : [], moved: 1 };
    }
    if (recovery.failed.length) {
      const ids = recovery.failed;
      const patch = recovery.patch;
      const results = await batch(() => settleLimited(ids, 4, (id) => update.mutateAsync({ id, patch })));
      recovery.failed = ids.filter((_, index) => results[index].status === 'rejected');
      recovery.moved += ids.length - recovery.failed.length;
      setMoveRecovery({ ...recovery });
      if (recovery.failed.length) throw new Error(t('projectDetail.tasks.move.partial', '{{moved}} moved. Still in the original group: {{names}}. Choose Move again to retry only these tasks.', {
        moved: recovery.moved, names: recovery.failed.map((id) => all.find((row) => row.id === id)?.name ?? id).join(', '),
      }));
    }
    setMoveRecovery(null);
    toast(t('projectDetail.tasks.toast.moved', 'Task moved'), task.name, 'success');
    setMoveTarget(null);
  }, [all, batch, canStructure, externallyOwned, moveBranch, moveRecovery, t, toast, update]);

  // #3278: the list block's configuration. Everything below is data the block renders; the page
  // keeps its reads, its permissions and its dialogs.
  const summaryConfig = taskSummaryConfig(countedScoped, tStatus, {
    activeStatus: filterState.status,
    onStatus: (status) => setFilterState({ ...filterState, status }),
  });
  const filterDefs = useMemo(() => {
    const defs = taskFilterDefs(t, { assignees: assignableProfiles ?? [], workOrders: workOrderLabels });
    return workOrderId ? defs.filter((def) => def.key !== 'wo') : defs;
  }, [assignableProfiles, t, workOrderId, workOrderLabels]);
  const clearFilters = useCallback(() => {
    clearSelection();
    resetSearchBox();
    const next = taskListViewToParams(EMPTY_TASK_LIST_VIEW, searchParams);
    next.delete('q');
    setSearchParams(next, { replace: true });
  }, [clearSelection, searchParams, setSearchParams]);
  // The column chooser needs one stable column list; the tree changes the cells, never the four columns.
  const chooserColumns = useMemo(() => buildColumns(EMPTY_TREE), [buildColumns]);
  const columnVisibility = useColumnVisibility(TASKS_LIST_ID, chooserColumns, currentUserId ?? undefined);
  const timelineColumns = useMemo(() => [
    { key: 'name', kind: 'primary' as const, header: t('projectDetail.gantt.taskColumn', 'Task') },
    { key: 'status', header: t('projectDetail.gantt.statusColumn', 'Status') },
    { key: 'dates', header: t('projectDetail.gantt.datesColumn', 'Dates') },
    { key: 'complete', header: t('projectDetail.baseline.complete', 'Complete') },
    { key: 'variance', header: t('projectDetail.baseline.versus', 'Vs baseline') },
    { key: 'baselineStart', header: t('projectDetail.baseline.startColumn', 'Baseline start'), defaultHidden: true },
    { key: 'baselineEnd', header: t('projectDetail.baseline.endColumn', 'Baseline end'), defaultHidden: true },
  ].map((c) => ({ ...c, cell: () => null })), [t]);
  const timelineVisibility = useColumnVisibility(`${TASKS_LIST_ID}.timeline`, timelineColumns, currentUserId ?? undefined);
  const timelineColumnsConfig = useMemo(() => shownBaseline ? timelineVisibility.columnsConfig : {
    ...timelineVisibility.columnsConfig,
    columns: timelineVisibility.columnsConfig.columns.filter((c) => !['variance', 'baselineStart', 'baselineEnd'].includes(c.key)),
  }, [shownBaseline, timelineVisibility.columnsConfig]);
  const onSort = useCallback((key: string) => setSort((current) => cycleSort(current, key)), []);
  const toolbar = useMemo(() => {
    const config = tasksToolbar({
      t,
      view,
      onView: setTaskView,
      scope,
      onScope: setTaskScope,
      filter: effectiveFilterState,
      onFilter: setFilterState,
      filterDefs,
      searchText,
      onSearchText,
      searchResetKey,
      groupMode,
      onGroupMode: setGroupMode,
      columnsConfig: view === 'list' ? columnVisibility.columnsConfig : view === 'timeline' ? timelineColumnsConfig : undefined,
      shown: filteredTasks.length,
      total: scopedTasks.length,
    });
    // One work order on screen: grouping by work order would produce a single section.
    return workOrderId
      ? { ...config, groupConfig: { ...config.groupConfig, options: config.groupConfig.options.filter((option) => option.value !== 'workOrder') } }
      : config;
  }, [onSearchText, searchResetKey, columnVisibility.columnsConfig, timelineColumnsConfig, effectiveFilterState, filterDefs, filteredTasks.length, groupMode, scopedTasks.length, scope, searchText, setFilterState, setGroupMode, setTaskScope, setTaskView, t, view, workOrderId]);
  // #3194: the primary action is the split Create — the main part opens the task form, the menu
  // offers Create task and (with the apply right) Create from template; hidden when neither right.
  const canApplyTemplate = routeKnown && may('apply', 'taskTemplate');
  const newTaskAction = (canCreate || canApplyTemplate) ? (
    <TasksCreateAction
      canCreate={canCreate}
      onNewTask={() => setFormTarget({ task: null })}
      onCreateFromTemplate={canApplyTemplate ? () => setFromTemplate(true) : undefined}
    />
  ) : undefined;

  const headerMenus = <TasksHeaderMenus
          toolbarMenuOpen={toolbarMenuOpen}
          setToolbarMenuOpen={setToolbarMenuOpen}
          showArchived={showArchived}
          setShowArchived={setShowArchived}
          onClearSelection={clearSelection}
          integrationsRef={workOrderId ? undefined : integrationsRef}
          onManageTaskGroups={!workOrderId && may('edit', 'milestone') ? () => setGroupsRequested(true) : undefined}
          onNewGroup={!workOrderId && may('edit', 'milestone') ? () => setNewGrouping('group') : undefined}
          onNewPhase={!workOrderId && may('create', 'milestone') ? () => setNewGrouping('phase') : undefined}
        />;
  // The list keeps one frame (and its view switcher) through loading, error and empty.
  const libraryList = view === 'list';
  const stateBlock = <>
        {state === 'loading' && (
          <ListState variant="loading" rows={5} className="px-3" />
        )}

        {state === 'error' && (
          <ListState
            variant="error"
            title={t('projectDetail.tasks.errorTitle', 'Tasks could not be loaded.')}
            sub={t('projectDetail.tasks.errorSub', 'The request failed. Check your connection and try again.')}
            retrying={retrying}
            onRetry={() => refetch()}
          />
        )}

        {state === 'empty' && (
          <ListState
            variant="empty"
            icon="check"
            title={t('projectDetail.tasks.emptyTitle', 'No tasks yet')}
            sub={t(
              'projectDetail.tasks.emptySub',
              'Break the project into tasks, assign them to the team, and track each through to Done.',
            )}
          />
        )}
  </>;
  const statusCounts = useMemo(
    () => Object.fromEntries(TASK_SUMMARY_STATUSES.map((s) => [s, countedScoped.filter((task) => task.status === s).length])) as Record<TaskStatus, number>,
    [countedScoped],
  );
  const bulkBar = <TasksBulkBar
    selectedCount={selectedTasks.length}
    canBulkStatus={canBulkStatus}
    canBulkEdit={canBulkEdit}
    canBulkArchive={canBulkArchive}
    bulkAction={bulkAction}
    setBulkAction={setBulkAction}
    canApplyBulk={canApplyBulk}
    bulkStatus={bulkStatus}
    setBulkStatus={setBulkStatus}
    bulkAssignee={bulkAssignee}
    setBulkAssignee={setBulkAssignee}
    bulkDueDate={bulkDueDate}
    setBulkDueDate={setBulkDueDate}
    bulkClearDueDate={bulkClearDueDate}
    setBulkClearDueDate={setBulkClearDueDate}
    bulkPending={bulkPending}
    onApplyBulk={() => void applyBulkAction()}
    onClearSelection={clearSelection}
    selectedActiveCount={selectedTasks.filter((task) => task.archived_at == null).length}
    assignableProfiles={assignableProfiles ?? []}
    peopleStatus={profilesPending ? 'loading' : profilesError ? 'error' : undefined}
    onRetryPeople={() => void refetchProfiles()}
  />;
  const listReorder = useMemo(() => moves && view === 'list' ? {
    placeOf: (id: string) => listPlaces.byId.get(id),
    onDrop: (id: string, anchor: string, edge: 'before' | 'after') => void onDropTask(id, anchor, edge),
    savingId: reorderingId,
    failedId,
    userId: currentUserId,
    onUseManualOrder: () => setSort(undefined),
  } : undefined, [currentUserId, failedId, listPlaces, moves, onDropTask, reorderingId, view]);
  const groupedList = <MilestoneGroupedList
    milestones={milestoneList}
    taskGroups={activeTaskGroups}
    groupMode={groupMode}
    workOrderLabels={workOrderLabels}
    rollups={rollups}
    tasks={filteredTasks}
    sourceTasks={scopedTasks}
    today={today}
    buildColumns={buildColumns}
    canCreate={canCreate}
    rowMenu={rowMenu}
    rowMenuReason={rowMenuReason}
    hashTaskId={null}
    selection={taskSelection}
    onAddTask={onAddTaskInGroup}
    onActivate={openTask}
    hiddenColumns={columnVisibility.hiddenColumns}
    sort={sort}
    onSort={onSort}
    reorder={listReorder}
  />;

  return (
    <div className="min-w-0 space-y-[var(--space-section)]" data-first-content={firstContentState({ isPending: state === 'loading', isError: state === 'error' })}>
      <div role="status" aria-live="polite" className="sr-only" data-testid="task-drop-announcement">{announcement}</div>
      {libraryList ? <TasksGrid
        title={t('projectDetail.tasks.heading', 'Tasks')}
        loading={state === 'loading'}
        total={countsReady ? scopedTasks.length : undefined}
        shown={filteredTasks.length}
        actions={<>{headerMenus}{newTaskAction}</>}
        statusCounts={statusCounts}
        status={filterState.status}
        onStatus={(status) => setFilterState({ ...filterState, status })}
        search={searchText}
        onSearch={onSearchText}
        searchResetKey={searchResetKey}
        scope={scope}
        onScope={setTaskScope}
        filters={<ListFilterChips
          defs={filterDefs}
          values={taskFilterValues(effectiveFilterState)}
          onChange={(next) => setFilterState(taskFilterStateOfValues(next))}
          testId="tasks-filter-chips"
        />}
        groupMode={groupMode}
        onGroupMode={workOrderId ? undefined : setGroupMode}
        columns={columnVisibility.columnsConfig.columns}
        hiddenColumns={columnVisibility.hiddenColumns}
        onToggleColumn={columnVisibility.toggleColumn}
        view={view}
        onView={setTaskView}
        onClearFilters={clearFilters}
        bulkBar={selectedTasks.length > 0 ? bulkBar : undefined}
      >
        {stateBlock}
        {state === undefined && groupsRequested && <TaskGroupsPanel projectId={projectId} tasks={all} milestones={milestoneList} requested={groupsRequested} />}
        {state === undefined && (filteredTasks.length > 0 || milestoneList.length > 0 || activeTaskGroups.length > 0) && groupedList}
      </TasksGrid> : <ListPage
        embedded
        title={t('projectDetail.tasks.heading', 'Tasks')}
        count={countsReady ? baseTasks.length : undefined}
        primaryAction={newTaskAction}
        headerSecondaryActions={headerMenus}
        countLine={view === 'timeline' && baseline && countsReady ? <>
          {t('projectDetail.baseline.taskCount', { count: baseTasks.length, defaultValue_one: '{{count}} task', defaultValue_other: '{{count}} tasks' })}
          {' · '}
          {baseline.author
            ? t('projectDetail.baseline.setBy', 'Baseline set {{date}} by {{name}}', { date: formatDay(baseline.setAt), name: baseline.author })
            : t('projectDetail.baseline.setOn', 'Baseline set {{date}}', { date: formatDay(baseline.setAt) })}
        </> : undefined}
        layoutControls={view === 'timeline' ? <BaselineControls
          baseline={baseline}
          shown={!!shownBaseline}
          onShow={(next) => setBaselineHidden(!next)}
          onAction={canSetBaseline ? setBaselineAction : undefined}
          ready={countsReady}
        /> : undefined}
        summary={state !== 'loading' && state !== 'error' && countedScoped.length >= TASK_SUMMARY_MIN ? summaryConfig : undefined}
        {...toolbar}
        showing={countsReady ? toolbar.showing : undefined}
        searchConfig={countsReady ? toolbar.searchConfig : { ...toolbar.searchConfig, resultCount: undefined }}
      >
        {stateBlock}

        {state === undefined && all.length > 0 && filteredTasks.length === 0 && <ListState
          variant="empty"
          icon="search"
          title={t('projectDetail.tasks.filteredEmptyTitle', 'No tasks match these filters.')}
          sub={t('projectDetail.tasks.filteredEmptySub', 'Try another status, assignee, or search term.')}
          action={{ label: t('projectDetail.tasks.clearFilters', 'Clear all filters'), onClick: clearFilters }}
        />}

        {state === undefined && groupsRequested && <TaskGroupsPanel projectId={projectId} tasks={all} milestones={milestoneList} requested={groupsRequested} />}

      {state === undefined && view === 'board' && (
        <TaskBoard
          tasks={boardTasks}
          canSetStatus={canSetStatus}
          onStatusChange={onStatusChange}
          onActivate={openTask}
          rowMenu={rowMenu}
          rowMenuReason={rowMenuReason}
          today={today}
          statusBusy={updateStatus.isPending}
          externallyOwned={externallyOwned}
          reorderingId={reorderingId}
          failedId={failedId}
          onReorder={moves && !reorderingId ? (id, anchor, edge) => void onDropTask(id, anchor, edge) : undefined}
          pendingPushByTask={pendingPushByTask}
          orgId={currentUser?.org_id}
          projectId={projectId}
        />
      )}

      {state === undefined && view === 'timeline' && (
        <React.Suspense fallback={<ListState variant="loading" rows={5} loadingRole="status"
          loadingAriaLabel={t('projectDetail.tasks.view.timeline', 'Timeline')} />}>
        <ProjectGantt
          tasks={filteredTasks}
          allTasks={all}
          taskGroups={activeTaskGroups}
          milestones={milestoneList}
          focusPhaseId={selectedTaskId ?? undefined}
          onSwitchView={setTaskView}
          onActivateTask={openTask}
          rowMenu={rowMenu}
          rowMenuReason={rowMenuReason}
          canReschedule={canEditTask}
          onReschedule={onReschedule}
          baseline={shownBaseline}
          hiddenColumns={timelineVisibility.hiddenColumns}
        />
        </React.Suspense>
      )}

      {state === undefined && view === 'calendar' && (
        <React.Suspense fallback={<ListState variant="loading" rows={5} loadingRole="status"
          loadingAriaLabel={t('projectDetail.tasks.view.calendar', 'Calendar')} />}>
        <TaskCalendarView
          projectId={projectId}
          tasks={leafTasks}
          milestones={milestoneList}
          canEditTask={canEditTask}
          onMove={(id, patch) => update.mutateAsync({ id, patch })}
          onMoveError={(err) => {
            const { headline, detail } = classifyWriteError(err);
            toast(headline, detail, 'warning');
          }}
          onOpenTask={openTask}
        />
        </React.Suspense>
      )}
      </ListPage>}

      {/* Setup stays available after the task register so it does not block daily task work; it belongs
          to the project, so a work-order-scoped Tasks tab leaves it off (#3282). */}
      {!workOrderId && (
        <div ref={integrationsRef}>
          <ProjectIntegrationsCard projectId={projectId} projectName={projectName} />
        </div>
      )}

      {selectedTask && <React.Suspense fallback={null}><TaskRecordDrawer
        task={selectedTask}
        allTasks={all}
        projectId={projectId}
        canEdit={selectedTask ? canEditTask(selectedTask) : false}
        canArchive={selectedTask ? canArchive && !externallyOwned : false}
        canDelete={selectedTask ? canDelete : false}
        externallyOwned={externallyOwned}
        pendingPush={selectedTask ? (pendingPushByTask[selectedTask.id] ?? IDLE_PENDING_PUSH) : IDLE_PENDING_PUSH}
        sourceIssueId={selectedTask ? sourceIssueMap.get(selectedTask.id) ?? null : null}
        openEdit={(task) => setFormTarget({ task })}
        onArchive={(task) => void onArchive(task)}
        onDelete={(task) => setDeleteTarget(task)}
        openTask={openTask}
        onClose={closeTask}
        onUnlink={selectedTask && recordLinkOf(selectedTask) && canLinkTask(selectedTask) ? onUnlink : undefined}
        nestedOpen={!!(formTarget && (formTarget.task ? canEditTask(formTarget.task) : canCreate)) || (!!deleteTarget && canDelete)}
        proof={selectedTask ? {
          canAttach: !externallyOwned && (canStructure || (!!currentUserId && selectedTask.assignee_id === currentUserId)),
          canSetStatus: canSetStatus(selectedTask),
          onMarkDone: async (task) => { await onStatusChange(task, 'Done'); },
        } : undefined}
      /></React.Suspense>}

      {/* Create / edit modal */}
      {fromTemplate && <CreateFromTemplateDialog projectId={projectId} onClose={() => setFromTemplate(false)} />}
      {formTarget && (formTarget.task ? canEditTask(formTarget.task) : canCreate) && (
        <React.Suspense fallback={null}>
        <TaskFormModal
          key={formTarget.task?.id ?? 'new'}
          task={formTarget.task}
          projectId={projectId}
          allTasks={all}
          defaultMilestoneId={formTarget.defaultMilestoneId ?? null}
          defaultTaskGroupId={formTarget.defaultTaskGroupId ?? null}
          defaultWorkOrderId={workOrderId ?? null}
          fixedWorkOrderId={workOrderId ?? null}
          startWithSubtask={!!formTarget.addSubtask}
          milestones={milestoneList}
          taskGroups={activeTaskGroups}
          workOrders={workOrders ?? []}
          canStructure={canStructure && !externallyOwned}
          canLinkWorkOrder={may('linkWorkOrder', 'task') && !externallyOwned}
          canRequireProof={may('requireProof', 'task') && !externallyOwned}
          canMarkCheck={!externallyOwned}
          canSetPercent={!!formTarget.task && !externallyOwned && canSetStatus(formTarget.task)}
          canSetDependencies={canStructure || realRole === 'Finance' || currentUser?.built_in_role === 'planner'}
          pendingPushState={
            formTarget.task && externallyOwned
              ? (pendingPushByTask[formTarget.task.id] ?? IDLE_PENDING_PUSH)
              : IDLE_PENDING_PUSH
          }
          onClose={() => setFormTarget(null)}
          onCreate={async (input, subtasks, dependsOn = []) => {
            // #3847: an edge names both tasks, so a task created with dependencies gets its id here.
            const id = crypto.randomUUID();
            const root = dependsOn.length ? { ...input, id } : input;
            if (subtasks.length) await saveSubtasks(root, null, subtasks);
            else await create.mutateAsync(root);
            try {
              await saveDependencyEdges(batch, { add: dependsOn, remove: [] }, (d) => addDependency.mutateAsync({ taskId: id, dependsOnId: d }), (d) => removeDependency.mutateAsync({ taskId: id, dependsOnId: d }));
              toast(t('projectDetail.tasks.toast.created', 'Task created'), input.name, 'success');
            } catch (err) {
              // The task is saved: close the form, because a second Create would make it twice.
              classifyWriteError(err); // records the failed save
              toast(t('projectDetail.tasks.toast.createdWithoutDependencies', 'Task created, but not every dependency was saved'), t('projectDetail.tasks.toast.addDependenciesAgain', 'Open "{{task}}", choose Edit and add them again.', { task: input.name }), 'warning');
            }
            setFormTarget(null);
          }}
          onUpdate={async (id, patch, deps, subtasks) => {
            await update.mutateAsync({ id, patch });
            if (subtasks.length && formTarget.task) await saveSubtasks(null, formTarget.task, subtasks);
            // Reconcile dependency edges (add new, remove dropped).
            await saveDependencyEdges(batch, deps, (d) => addDependency.mutateAsync({ taskId: id, dependsOnId: d }), (d) => removeDependency.mutateAsync({ taskId: id, dependsOnId: d }));
            toast(
              t('projectDetail.tasks.toast.updated', 'Task updated'),
              patch.name ?? t('projectDetail.tasks.fallbackName', 'Task'),
              'success',
            );
            setFormTarget(null);
          }}
          onError={(err) => {
            const { headline, detail } = classifyWriteError(err);
            toast(headline, detail, 'warning');
          }}
        />
        </React.Suspense>
      )}

      {moveTarget && canEditTask(moveTarget) && (
        <MoveTaskDialog
          recovery={moveRecovery?.taskId === moveTarget.id ? moveRecovery : undefined}
          task={moveTarget}
          allTasks={all}
          milestones={milestoneList}
          taskGroups={activeTaskGroups}
          canGroup={canStructure && !externallyOwned}
          onClose={() => setMoveTarget(null)}
          onMove={(parentTaskId, place) => onMove(moveTarget, parentTaskId, place)}
          onError={(err) => {
            const { headline, detail } = classifyWriteError(err);
            toast(headline, detail, 'warning');
          }}
        />
      )}

      {newGrouping && (
        <NewGroupingDialog
          kind={newGrouping}
          projectId={projectId}
          milestones={milestoneList}
          onDone={() => setNewGrouping(null)}
        />
      )}

      {baselineAction && canSetBaseline && (
        <BaselineDialog
          action={baselineAction}
          projectName={projectName}
          baseline={baseline}
          counts={baselineCounts(all)}
          onConfirm={() => (baselineAction === 'set' ? setBaseline : clearBaseline).mutateAsync()}
          onDone={() => { setBaselineAction(null); setBaselineHidden(false); }}
          onCancel={() => setBaselineAction(null)}
        />
      )}

      {/* Delete confirm (destructive tone) */}
      <ConfirmDialog
        open={!!deleteTarget && canDelete}
        tone="destructive"
        title={
          deleteTarget
            ? `${t('projectDetail.tasks.action.delete', 'Delete')} ${deleteTarget.name}?`
            : t('projectDetail.tasks.deleteConfirm.titleFallback', 'Delete task?')
        }
        description={t(
          'projectDetail.tasks.deleteConfirm.body',
          "This permanently removes the task and any dependency links to it. This can't be undone.",
        )}
        confirmLabel={t('projectDetail.tasks.deleteConfirm.confirm', 'Delete task')}
        loading={remove.isPending}
        onConfirm={onDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default TasksTab;
