/**
 * Grouped task list (XG03-005 / T-44, #2807): one ReUI data grid, one heading row per section, the task outline
 * under it. Sections: each phase (sorted), each task group linked to it right after it (indented), the groups linked
 * to no phase, then Ungrouped; finished sections last. A task sits in the section of its top task, so a subtask
 * always follows its parent; subtasks indent to any depth and a parent folds its subtasks. A parent row shows its
 * roll-up (TaskList). Each section folds its finished top tasks behind "N done". Columns and the permission/mutation
 * seam arrive from TasksTab via `buildColumns` / `rowMenu` / `selection`: this module owns grouping and presentation.
 * Group by work order (#3192): one section per work order that has tasks (in the work-order list's order), then
 * "No work order"; each heading shows the same done/open roll-up a task group does.
 *
 * Built from library parts only: the ReUI DataGrid (a section heading is a full-width `th` row), shadcn Checkbox,
 * Button and DropdownMenu, and the shared progress mark.
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTable, type CellContext, type ColumnDef, type SortingState, type Updater } from '@tanstack/react-table';
import { ChevronRightIcon, EllipsisIcon, FolderIcon, PlusIcon, XIcon, HandIcon, LockIcon } from 'lucide-react';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { MenuReason } from '@/src/components/templates/table/MenuReason';
import { DataGridTable } from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { Checkbox } from '@/src/components/shadcn/checkbox';
import { Button } from '@/src/components/shadcn/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import type { TaskGroupRow } from '@/src/lib/db/taskGroups';
import { completionPct, formatDay, formatDayRange } from '@/src/lib/format';
import { countedTasks, type TaskRollup } from '@/src/lib/tasks/taskTree';
import { daysLate, outlineRows, shownStatus } from './taskViewModel';
import type { TaskColumn, TaskTreeView } from './TaskList';
import { PhoneSchedule, ProgressMark } from './TaskRollupCells';
import { TaskRowStack } from '@/src/components/tasks/TaskRowStack';
import { planOfRow } from '@/src/lib/tasks/taskBaseline';
import { VarianceLabel } from '@/src/components/tasks/VarianceLabel';
import { BlockedHeading, DragGrip, RowPressHandle, TaskListDnd } from './TaskListDnd';

/** One entry of a row's ⋯ menu. */
export interface TaskRowMenuItem { label: string; onClick: () => void; danger?: boolean; disabled?: boolean }
/** The selection the grid shares with the bulk bar (ids survive across sections). */
export interface TaskSelection {
  selectedIds: ReadonlySet<string>;
  onChange: (ids: Set<string>) => void;
  rowLabel?: (task: ProjectTabTask) => string;
}
export interface TaskSort { key: string; dir: 'asc' | 'desc' }
/** #3707: present only for a person who may reorder. The drop and its save belong to the caller. */
export interface TaskReorder {
  placeOf: (id: string) => string | undefined;
  onDrop: (id: string, anchorId: string, edge: 'before' | 'after') => void;
  savingId: string | null;
  /** The task whose last save was refused: its row shows the soft danger surface. */
  failedId?: string | null;
  /** Who the phone hint is remembered for. */
  userId: string | null;
  onUseManualOrder: () => void;
}

interface MilestoneGroupedListProps {
  milestones: MilestoneWithProgress[];
  /** Active task groups of the project (#2679). */
  taskGroups?: TaskGroupRow[];
  /** #3192: 'workOrder' regroups the list by work order; default is phases and task groups. */
  groupMode?: 'phase' | 'workOrder';
  /** Work order id -> label, in display order (the section order of the work-order grouping). */
  workOrderLabels?: ReadonlyMap<string, string>;
  tasks: ProjectTabTask[];
  sourceTasks: ProjectTabTask[];
  /** Roll-up of every task with a live child, over the whole project. */
  rollups?: Map<string, TaskRollup>;
  today: string;
  buildColumns: (tree: TaskTreeView) => TaskColumn[];
  canCreate: boolean;
  rowMenu: (task: ProjectTabTask) => TaskRowMenuItem[];
  /** Why a task's menu holds fewer actions (#3845). */
  rowMenuReason?: (task: ProjectTabTask) => string | undefined;
  hashTaskId: string | null;
  selection: TaskSelection;
  onAddTask: (target: { milestoneId: string | null; taskGroupId: string | null }) => void;
  onActivate: (task: ProjectTabTask) => void;
  /** #3278: the column chooser and the sort, applied to this list's one grid. */
  hiddenColumns?: ReadonlySet<string>;
  sort?: TaskSort;
  onSort?: (key: string) => void;
  reorder?: TaskReorder;
}

const ROW_STATE_CLASSES = [
  'data-[row-status=new]:bg-transparent data-[row-status=new]:ring-2 data-[row-status=new]:ring-inset data-[row-status=new]:ring-primary/40',
  'data-[row-status=dirty]:bg-destructive/10',
  'data-[drag-origin]:outline-dashed data-[drag-origin]:outline-2 data-[drag-origin]:-outline-offset-2 data-[drag-origin]:outline-border data-[drag-origin]:[&>td>*]:invisible',
].join(' ');
const EMPTY_ROLLUPS = new Map<string, TaskRollup>();
const EMPTY_GROUPS: TaskGroupRow[] = [];
const EMPTY_LABELS: ReadonlyMap<string, string> = new Map();
const EMPTY_HIDDEN: ReadonlySet<string> = new Set();
const groupOf = (task: ProjectTabTask) => task.task_group_id ?? null;

interface Section {
  id: string;
  label: string;
  milestone: MilestoneWithProgress | null;
  group: TaskGroupRow | null;
  /** The work order this section groups (work-order mode). */
  workOrderId?: string;
  /** A group listed under its phase. */
  nested: boolean;
  roots: ProjectTabTask[];
  openRoots: ProjectTabTask[];
  doneRoots: ProjectTabTask[];
  completed: boolean;
}

type GridRow = { kind: 'section'; id: string; section: Section } | { kind: 'task'; id: string; task: ProjectTabTask };
type ListRow = Extract<GridRow, { kind: 'section' }> | ProjectTabTask;
const isSectionRow = (row: ListRow): row is Extract<GridRow, { kind: 'section' }> => 'section' in row;

/** Keep the table model as well as the DOM bounded to the scroll window. */
function useRowWindow(rows: ListRow[]) {
  const viewport = useRef<HTMLDivElement>(null);
  const sizes = useRef(new Map<string, number>());
  const atBottom = useRef(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [revision, setRevision] = useState(0);
  const enabled = rows.length > 60;
  const offsets = useMemo(() => {
    const result = [0];
    for (const row of rows) result.push(result[result.length - 1] + (sizes.current.get(row.id) ?? 48));
    return result;
    // Measurements are stored in the ref; revision invalidates the offsets after they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revision is the deliberate re-measure trigger
  }, [rows, revision]);
  const height = viewport.current?.clientHeight || 640;
  let start = 0;
  let end = rows.length;
  if (enabled) {
    const top = Math.min(scrollTop, Math.max(0, offsets[rows.length] - height));
    while (start < rows.length && offsets[start + 1] < top) start++;
    end = start;
    while (end < rows.length && offsets[end] < top + height) end++;
    start = Math.max(0, start - 5);
    end = Math.min(rows.length, end + 5);
  }
  const windowRows = useMemo(() => enabled ? rows.slice(start, end) : rows, [enabled, end, rows, start]);
  // When measured phone rows are taller than estimated, keep a person who reached the end at the end.
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!enabled || !node || !atBottom.current) return;
    node.scrollTop = node.scrollHeight;
    setScrollTop(node.scrollTop);
  }, [enabled, offsets]);
  useEffect(() => {
    const node = viewport.current;
    if (!enabled || !node || typeof ResizeObserver === 'undefined') return;
    let viewportHeight = node.clientHeight;
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        if (entry.target === node) {
          if (node.clientHeight !== viewportHeight) {
            viewportHeight = node.clientHeight;
            changed = true;
          }
          continue;
        }
        const id = (entry.target as HTMLElement).dataset.rowId;
        const size = entry.target.getBoundingClientRect().height;
        if (id && size > 0 && Math.abs((sizes.current.get(id) ?? 48) - size) > 0.5) {
          sizes.current.set(id, size);
          changed = true;
        }
      }
      if (changed) setRevision((n) => n + 1);
    });
    observer.observe(node);
    node.querySelectorAll('tbody tr[data-row-id]').forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [enabled, windowRows]);
  return {
    viewport, enabled, rows: windowRows,
    top: enabled ? offsets[start] : 0,
    bottom: enabled ? offsets[rows.length] - offsets[end] : 0,
    onScroll: (event: React.UIEvent<HTMLDivElement>) => {
      const node = event.currentTarget;
      atBottom.current = node.scrollHeight > node.clientHeight && node.scrollHeight - node.clientHeight - node.scrollTop <= 2;
      setScrollTop(node.scrollTop);
    },
  };
}

/** Phones get the name, the status and the actions; the rest of the row lives in the drawer. */
function useIsPhone(): boolean {
  const query = '(max-width: 767px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const onChange = () => setPhone(list.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return phone;
}

/** Blank values sort last in both directions; otherwise numbers numerically and text naturally. */
function sortRoots(roots: ProjectTabTask[], column: TaskColumn | undefined, dir: 'asc' | 'desc'): ProjectTabTask[] {
  if (!column?.sortValue) return roots;
  const sign = dir === 'desc' ? -1 : 1;
  const blank = (v: unknown) => v == null || v === '';
  return roots.map((task, index) => ({ task, index, value: column.sortValue!(task) })).sort((a, b) => {
    if (blank(a.value) || blank(b.value)) return blank(a.value) === blank(b.value) ? a.index - b.index : blank(a.value) ? 1 : -1;
    const cmp = typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value
      : String(a.value).localeCompare(String(b.value), undefined, { numeric: true, sensitivity: 'base' });
    return cmp * sign || a.index - b.index;
  }).map(({ task }) => task);
}

const RowActions: React.FC<{ items: TaskRowMenuItem[]; label: string; reason?: string }> = ({ items, label, reason }) => {
  const reasonId = useId();
  return <span onClick={(event) => event.stopPropagation()}>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} className="max-md:size-11" />}>
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-describedby={reason ? reasonId : undefined} className="w-auto min-w-40">
        {items.map((item) => <DropdownMenuItem key={item.label} disabled={item.disabled} variant={item.danger ? 'destructive' : 'default'} onClick={item.onClick}>{item.label}</DropdownMenuItem>)}
        {reason && <MenuReason id={reasonId}>{reason}</MenuReason>}
      </DropdownMenuContent>
    </DropdownMenu>
  </span>;
};

/**
 * What the cells read live. The data grid draws a cell renderer as a component, so a renderer that closed
 * over this state would be a new component type on every change and remount its row (an open row menu
 * closed under the pointer). The renderers below are module-level and read the state from here instead.
 */
interface GridLive {
  taskIds: string[];
  selectedIds: ReadonlySet<string>;
  onSelect: (ids: Set<string>) => void;
  rowLabel?: (task: ProjectTabTask) => string;
  rowMenu: (task: ProjectTabTask) => TaskRowMenuItem[];
  rowMenuReason?: (task: ProjectTabTask) => string | undefined;
  cellsByKey: ReadonlyMap<string, TaskColumn['cell']>;
  /** On a phone: the cells of the other columns, drawn on a second line under the name. */
  phoneDetail: TaskColumn['cell'][];
  /** Where a task's name starts inside its cell on a phone (its tree level), so the second line lines up under it. */
  phoneIndent: (task: ProjectTabTask) => number;
  rollups: Map<string, TaskRollup>;
  selectAllLabel: string;
  rowActionsLabel: string;
  /** A phone drags from a long press on the name cell, so that cell carries the drag handle. */
  pressToDrag: boolean;
}
const GridLiveContext = createContext<GridLive | null>(null);
const useGridLive = () => useContext(GridLiveContext)!;

const SelectAllHeader: React.FC = () => {
  const { taskIds, selectedIds, onSelect, selectAllLabel } = useGridLive();
  const all = taskIds.length > 0 && taskIds.every((id) => selectedIds.has(id));
  return <Checkbox
    aria-label={selectAllLabel}
    checked={all}
    indeterminate={!all && taskIds.some((id) => selectedIds.has(id))}
    disabled={taskIds.length === 0}
    onCheckedChange={(on) => onSelect(on ? new Set([...selectedIds, ...taskIds]) : new Set([...selectedIds].filter((id) => !taskIds.includes(id))))}
  />;
};

const SelectCell: React.FC<CellContext<DataGridFeatures, GridRow, unknown>> = ({ row }) => {
  const { selectedIds, onSelect, rowLabel } = useGridLive();
  if (row.original.kind !== 'task') return null;
  const { task } = row.original;
  return <Checkbox
    aria-label={rowLabel?.(task) ?? task.name}
    checked={selectedIds.has(task.id)}
    onClick={(e) => e.stopPropagation()}
    className="max-md:after:-inset-3.5"
    onCheckedChange={(on) => {
      const next = new Set(selectedIds);
      if (on) next.add(task.id); else next.delete(task.id);
      onSelect(next);
    }}
  />;
};

const TaskCell: React.FC<CellContext<DataGridFeatures, GridRow, unknown>> = ({ row, column }) => {
  const { cellsByKey, phoneDetail, phoneIndent, rollups, pressToDrag } = useGridLive();
  if (row.original.kind !== 'task') return null;
  const { task } = row.original;
  const own = cellsByKey.get(column.id)?.(task);
  if (!phoneDetail.length || column.id !== 'name') return <>{own}</>;
  const days = planOfRow(task, rollups.get(task.id))?.varianceDays;
  const stack = <TaskRowStack name={own} note={days != null && <VarianceLabel days={days} />} indent={phoneIndent(task)}>
    {phoneDetail.map((cell, i) => <React.Fragment key={i}>{cell(task)}</React.Fragment>)}
    <PhoneSchedule task={task} rollup={rollups.get(task.id)} />
  </TaskRowStack>;
  return pressToDrag ? <RowPressHandle taskId={task.id}>{stack}</RowPressHandle> : stack;
};

const GripCell: React.FC<CellContext<DataGridFeatures, GridRow, unknown>> = ({ row }) =>
  row.original.kind === 'task' ? <DragGrip taskId={row.original.task.id} /> : null;

const ActionsCell: React.FC<CellContext<DataGridFeatures, GridRow, unknown>> = ({ row }) => {
  const { rowMenu, rowMenuReason, rowActionsLabel } = useGridLive();
  if (row.original.kind !== 'task') return null;
  const items = rowMenu(row.original.task);
  return items.length ? <RowActions items={items} label={rowActionsLabel} reason={rowMenuReason?.(row.original.task)} /> : null;
};

const MilestoneGroupedList: React.FC<MilestoneGroupedListProps> = ({
  milestones,
  taskGroups = EMPTY_GROUPS,
  groupMode = 'phase',
  workOrderLabels = EMPTY_LABELS,
  tasks,
  sourceTasks,
  rollups = EMPTY_ROLLUPS,
  today,
  buildColumns,
  canCreate,
  rowMenu,
  rowMenuReason,
  hashTaskId,
  selection,
  onAddTask,
  onActivate,
  hiddenColumns = EMPTY_HIDDEN,
  sort,
  onSort,
  reorder,
}) => {
  const { t } = useTranslation('project');
  const phone = useIsPhone();
  const [expandedDoneGroups, setExpandedDoneGroups] = useState<Set<string>>(() => new Set());
  // A phase, group or work order folds from its own name, as it did on the shared table: the set holds the folded ones.
  const [foldedSections, setFoldedSections] = useState<Set<string>>(() => new Set());
  const toggleSection = useCallback((id: string) => setFoldedSections((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);
  // #2807: every parent starts open; the set holds the ones the person folded.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const onToggle = useCallback((id: string) => setCollapsed((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);

  const sortedMilestones = useMemo(
    () => [...milestones].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
    [milestones],
  );
  const groupsById = useMemo(() => new Map(taskGroups.map((g) => [g.id, g])), [taskGroups]);
  const milestoneIds = useMemo(() => new Set(milestones.map((m) => m.id)), [milestones]);

  const byWorkOrder = groupMode === 'workOrder';
  /** The section a task belongs to: its top task's group, else its top task's phase, else Ungrouped. */
  const sectionKeyIn = useCallback((list: ProjectTabTask[]) => {
    const byId = new Map(list.map((x) => [x.id, x]));
    return (task: ProjectTabTask): string => {
      let root = task;
      const seen = new Set<string>();
      while (root.parent_task_id && byId.has(root.parent_task_id) && !seen.has(root.id)) {
        seen.add(root.id);
        root = byId.get(root.parent_task_id)!;
      }
      if (byWorkOrder) return root.work_order_id && workOrderLabels.has(root.work_order_id) ? `w:${root.work_order_id}` : 'ungrouped';
      const g = groupOf(root);
      if (g && groupsById.has(g)) return `g:${g}`;
      if (root.milestone_id && milestoneIds.has(root.milestone_id)) return `m:${root.milestone_id}`;
      return 'ungrouped';
    };
  }, [byWorkOrder, groupsById, milestoneIds, workOrderLabels]);

  const outline = useMemo(() => outlineRows(tasks, rollups, collapsed), [collapsed, rollups, tasks]);
  const keyOf = useMemo(() => sectionKeyIn(tasks), [sectionKeyIn, tasks]);
  const sourceKeyOf = useMemo(() => sectionKeyIn(sourceTasks), [sectionKeyIn, sourceTasks]);
  const sourceBySection = useMemo(() => {
    const map = new Map<string, ProjectTabTask[]>();
    for (const task of sourceTasks) {
      const key = sourceKeyOf(task);
      const group = map.get(key);
      if (group) group.push(task); else map.set(key, [task]);
    }
    return map;
  }, [sourceKeyOf, sourceTasks]);
  const progressByGroup = useMemo(() => {
    const progress = new Map<string, { taskCount: number; doneCount: number }>();
    if (!byWorkOrder && taskGroups.length === 0) return progress;
    for (const task of countedTasks(sourceTasks)) {
      const id = byWorkOrder ? task.work_order_id : groupOf(task);
      if (!id) continue;
      const counts = progress.get(id) ?? { taskCount: 0, doneCount: 0 };
      counts.taskCount++;
      if (task.status === 'Done') counts.doneCount++;
      progress.set(id, counts);
    }
    return progress;
  }, [byWorkOrder, sourceTasks, taskGroups.length]);

  const sections = useMemo(() => {
    const rootsBy = new Map<string, ProjectTabTask[]>();
    for (const root of outline.roots) {
      const key = keyOf(root);
      const group = rootsBy.get(key);
      if (group) group.push(root); else rootsBy.set(key, [root]);
    }
    const make = (id: string, label: string, milestone: MilestoneWithProgress | null, group: TaskGroupRow | null, nested: boolean, workOrderId?: string): Section => {
      const roots = rootsBy.get(id) ?? [];
      const source = sourceBySection.get(id) ?? [];
      const completed = milestone
        ? milestone.effective_pct >= 100
        : source.length > 0 && source.every((x) => shownStatus(x, rollups) === 'Done');
      return {
        id, label, milestone, group, nested, roots, completed, workOrderId,
        openRoots: roots.filter((r) => shownStatus(r, rollups) !== 'Done'),
        doneRoots: roots.filter((r) => shownStatus(r, rollups) === 'Done'),
      };
    };
    const linked = (m: string) => taskGroups.filter((g) => g.milestone_id === m);
    const all: Section[] = [];
    if (byWorkOrder) {
      for (const [id, label] of workOrderLabels) if ((sourceBySection.get(`w:${id}`) ?? []).length > 0) all.push(make(`w:${id}`, label, null, null, false, id));
    } else for (const m of sortedMilestones) {
      all.push(make(`m:${m.id}`, m.name, m, null, false));
      for (const g of linked(m.id)) all.push(make(`g:${g.id}`, g.name, null, g, true));
    }
    if (!byWorkOrder) for (const g of taskGroups) if (!g.milestone_id || !milestoneIds.has(g.milestone_id)) all.push(make(`g:${g.id}`, g.name, null, g, false));
    if ((rootsBy.get('ungrouped') ?? []).length > 0) all.push(make('ungrouped', byWorkOrder ? t('projectDetail.tasks.noWorkOrder', 'No work order') : t('projectDetail.tasks.ungrouped', 'Ungrouped'), null, null, false));
    // A finished phase moves to the end with the groups listed under it.
    const done = new Set(all.filter((s) => s.completed && !s.nested).map((s) => s.id));
    const parentDone = (s: Section) => s.nested && s.group?.milestone_id ? done.has(`m:${s.group.milestone_id}`) : s.completed;
    return [...all.filter((s) => !parentDone(s)), ...all.filter((s) => parentDone(s))];
  }, [byWorkOrder, keyOf, milestoneIds, outline.roots, rollups, sortedMilestones, sourceBySection, t, taskGroups, workOrderLabels]);

  // A completion row is folded by default, but a direct link to a task is an explicit
  // request to locate it: expand only the target task's section.
  useEffect(() => {
    if (!hashTaskId) return;
    const target = tasks.find((task) => task.id === hashTaskId);
    if (!target) return;
    const section = sections.find((s) => s.doneRoots.some((r) => outline.rowsUnder(r).some((x) => x.id === target.id)));
    if (!section) return;
    setExpandedDoneGroups((current) => current.has(section.id) ? current : new Set(current).add(section.id));
  }, [hashTaskId, outline, sections, tasks]);

  const taskColumns = useMemo(
    () => buildColumns({ depths: outline.depths, rollups, collapsed, onToggle }),
    [buildColumns, collapsed, onToggle, outline.depths, rollups],
  );

  // #3278: a chosen column sort orders each section's top-level tasks; a subtask always follows its parent.
  const rows = useMemo<ListRow[]>(() => {
    const sortColumn = sort ? taskColumns.find((c) => (c.sortKey ?? c.key) === sort.key) : undefined;
    return sections.flatMap((s) => {
      const roots = foldedSections.has(s.id) ? [] : [...s.openRoots, ...(expandedDoneGroups.has(s.id) ? s.doneRoots : [])];
      const ordered = sort ? sortRoots(roots, sortColumn, sort.dir) : roots;
      return [
        { kind: 'section' as const, id: `section:${s.id}`, section: s },
        ...ordered.flatMap((root) => outline.rowsUnder(root)),
      ];
    });
  }, [expandedDoneGroups, foldedSections, outline, sections, sort, taskColumns]);
  const taskCount = useMemo(() => rows.filter((r) => !isSectionRow(r)).length, [rows]);
  const rowWindow = useRowWindow(rows);
  const gridRows = useMemo<GridRow[]>(() => rowWindow.rows.map((row) =>
    isSectionRow(row) ? row : { kind: 'task', id: row.id, task: row }), [rowWindow.rows]);

  const toggleDone = (id: string) => setExpandedDoneGroups((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const sectionHeading = (group: Section) => {
    const expanded = expandedDoneGroups.has(group.id);
    const sectionTasks = sourceBySection.get(group.id) ?? [];
    const hasTasksOutsideFilters = group.roots.length === 0 && sectionTasks.length > 0;
    // Dates are the span of the work itself: a parent's own dates are a roll-up, so only leaves are read.
    const leaves = sectionTasks.filter((x) => !rollups.has(x.id));
    const starts = leaves.map((task) => task.start_date).filter((date): date is string => Boolean(date)).sort();
    const ends = leaves.map((task) => task.end_date).filter((date): date is string => Boolean(date)).sort();
    // Both dates: the range. One date: say which it is. None: nothing (the em dash is for an empty cell only).
    const dateRange = starts.length && ends.length ? formatDayRange(starts[0], ends[ends.length - 1])
      : ends.length ? t('projectDetail.tasks.groupDue', 'Due {{date}}', { date: formatDay(ends[ends.length - 1]) })
        : starts.length ? t('projectDetail.tasks.groupStarts', 'Starts {{date}}', { date: formatDay(starts[0]) })
          : null;
    const lateDays = group.milestone?.target_date && group.milestone.target_date < today && group.milestone.effective_pct < 100
      ? daysLate(group.milestone.target_date, today)
      : null;
    // A work order rolls up exactly as a task group does: its counted tasks, Done over all (keyed by work order).
    const progressId = group.group?.id ?? group.workOrderId;
    const gp = progressId ? progressByGroup.get(progressId) : undefined;
    const note = hasTasksOutsideFilters
      ? group.workOrderId
        ? t('projectDetail.tasks.noFilteredTasksInWorkOrder', 'No tasks in this work order match the current filters.')
        : t('projectDetail.tasks.noFilteredTasksInGroup', 'No tasks in this phase match the current filters.')
      : group.workOrderId ? null : !group.completed && group.roots.length === 0 ? t('projectDetail.tasks.noTasksInGroup', 'No tasks in this phase yet.') : null;
    const addTask = canCreate && !group.workOrderId && <Button variant="ghost" size="xs" className="ms-auto md:order-last" onClick={(e) => {
      e.stopPropagation();
      onAddTask({ milestoneId: group.milestone?.id ?? null, taskGroupId: group.group?.id ?? null });
    }}>
      <PlusIcon aria-hidden />{t('projectDetail.tasks.addTask', 'Add task')}
    </Button>;
    return <div className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 ${group.nested ? 'ps-6' : ''}`}>
      <button
        type="button"
        aria-expanded={!foldedSections.has(group.id)}
        onClick={(e) => { e.stopPropagation(); toggleSection(group.id); }}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-sm text-start text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {group.group && <FolderIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
        {group.label}
      </button>
      {addTask}
      {/* On a phone the rest of the heading starts a second line; on a desktop it is one line with Add task last. */}
      <span aria-hidden className="hidden max-md:block max-md:basis-full" />
      {group.milestone && <ProgressMark
        value={completionPct(group.milestone.effective_pct)}
        label={t('projectDetail.tasks.phaseProgress', 'Phase progress')}
        title={t('projectDetail.tasks.phaseProgressTooltip', 'Manual progress, or calculated from the phase\'s tasks.')}
      />}
      {gp && <ProgressMark
        value={Math.round(100 * gp.doneCount / gp.taskCount)}
        label={t('projectDetail.tasks.groupProgress', 'Group progress')}
        title={t('projectDetail.tasks.groupProgressTooltip', '{{done}} of {{total}} tasks in this group done.', { done: gp.doneCount, total: gp.taskCount })}
      />}
      {dateRange && <span title={t('projectDetail.tasks.phaseDatesTooltip', 'Range from the earliest task start date to the latest task due date in the current task scope. Source: phase task records.')} className="text-xs max-md:hidden tabular-nums text-muted-foreground">{dateRange}</span>}
      {group.milestone?.target_date && <span title={t('projectDetail.tasks.phaseTargetTooltip', 'Target date from the project phase record.')} className="text-xs max-md:hidden tabular-nums text-muted-foreground">
        {t('projectDetail.tasks.phaseTargetDate', 'Target {{date}}', { date: formatDay(group.milestone.target_date) })}
      </span>}
      {lateDays !== null && <span title={t('projectDetail.tasks.phaseLateTooltip', 'Days past the phase target date, compared with today in the organization timezone. Source: milestone target date and organization day.')} className="text-xs font-medium text-destructive-text">
        {t('projectDetail.tasks.daysLateCount', '{{count}}d late', { count: lateDays })}
      </span>}
      <span title={t('projectDetail.tasks.openCountTooltip', 'Count of visible tasks in this phase whose status is not Done. Source: current project task list and filters.')} className="text-xs text-muted-foreground">
        {t('projectDetail.tasks.openCount', '{{count}} open', { count: group.openRoots.length })}
      </span>
      {group.doneRoots.length > 0 && <Button
        variant="ghost"
        size="xs"
        aria-expanded={expanded}
        onClick={(e) => { e.stopPropagation(); toggleDone(group.id); }}
        className="font-normal text-muted-foreground"
      >
        <ChevronRightIcon aria-hidden className={expanded ? 'rotate-90 transition-transform' : 'transition-transform'} />
        {t('projectDetail.tasks.doneCount', '{{count}} done', { count: group.doneRoots.length })}
      </Button>}
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>;
  };

  const { selectedIds, onChange: onSelect, rowLabel } = selection;
  const shownColumns = useMemo(
    // A phone keeps one column, the name, and draws the rest on a second line under it.
    () => taskColumns.filter((c) => !hiddenColumns.has(c.key) && (!phone || c.kind === 'primary')),
    [hiddenColumns, phone, taskColumns],
  );
  const phoneDetail = useMemo(
    () => (phone ? taskColumns.filter((c) => !hiddenColumns.has(c.key) && c.kind !== 'primary').map((c) => c.cell) : []),
    [hiddenColumns, phone, taskColumns],
  );
  const live = useMemo<GridLive>(() => ({
    taskIds: rows.flatMap((r) => (isSectionRow(r) ? [] : [r.id])),
    selectedIds,
    onSelect,
    rowLabel,
    rowMenu,
    rowMenuReason,
    cellsByKey: new Map(shownColumns.map((c) => [c.sortKey ?? c.key, c.cell])),
    phoneDetail,
    // Mirrors the name cell (TaskList): 20px a level, plus the fold toggle or its spacer (24px - 4px + 6px gap).
    phoneIndent: (task) => {
      const depth = outline.depths.get(task.id) ?? 0;
      return depth * 20 + (rollups.has(task.id) || depth > 0 ? 26 : 0);
    },
    rollups,
    selectAllLabel: t('projectDetail.tasks.selectAll', 'Select all tasks'),
    rowActionsLabel: t('table.rowActions', 'Row actions'),
    pressToDrag: !!reorder && phone,
  }), [onSelect, outline.depths, phone, phoneDetail, reorder, rollups, rowLabel, rowMenu, rowMenuReason, rows, selectedIds, shownColumns, t]);
  // The column structure only: headers and sizes. Every cell reads its live state from GridLiveContext.
  const columnShape = shownColumns.map((c) => `${c.sortKey ?? c.key}:${c.header}:${c.size ?? ''}:${c.kind ?? ''}:${c.sortValue ? 1 : 0}`).join('|');
  const showGrip = !!reorder && !phone;
  const columns = useMemo<ColumnDef<DataGridFeatures, GridRow>[]>(() => {
    const orderLabel = t('projectDetail.tasks.reorder.columnHeader', 'Order');
    const grip: ColumnDef<DataGridFeatures, GridRow> = {
      id: 'drag', size: 48, enableSorting: false, enableResizing: false,
      meta: { headerTitle: orderLabel },
      header: () => <span className="sr-only">{orderLabel}</span>,
      cell: GripCell,
    };
    return [
    ...(showGrip ? [grip] : []),
    {
      id: 'select', size: phone ? 44 : 40, enableSorting: false, enableResizing: false,
      meta: { headerTitle: t('projectDetail.tasks.selectAll', 'Select all tasks') },
      header: SelectAllHeader,
      cell: SelectCell,
    },
    ...shownColumns.map((c): ColumnDef<DataGridFeatures, GridRow> => ({
      id: c.sortKey ?? c.key,
      // A fixed-width grid shares its width in proportion to these sizes, so on a phone the name's size is
      // the narrowest card's inner width (on a project: 48 less than the screen) less the select and actions columns
      // (96). A wider size pushes the row actions past the card's edge.
      size: phone ? Math.max(160, window.innerWidth - 144) : c.size ?? 240,
      // A column the table cannot read a value from cannot sort, so the sort value is its accessor.
      accessorFn: (r: GridRow) => (r.kind === 'task' ? c.sortValue?.(r.task) ?? null : null),
      enableSorting: !!onSort && !!c.sortValue,
      enableResizing: false,
      meta: { headerTitle: c.header, headerMenu: false, ...(c.kind === 'primary' ? { fillWidth: true } : {}) },
      header: ({ column }) => <DataGridColumnHeader column={column} title={c.header} />,
      cell: TaskCell,
    })),
    {
      id: 'actions', size: phone ? 52 : 48, enableSorting: false, enableResizing: false,
      meta: { headerTitle: t('table.rowActions', 'Row actions') },
      header: () => <span className="sr-only">{t('table.rowActions', 'Row actions')}</span>,
      cell: ActionsCell,
    },
    ];
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cells read live state from GridLiveContext, and columnShape stands for the column list, so a data change does not rebuild the cells
  }, [columnShape, onSort, phone, showGrip, t]);

  const sorting = useMemo<SortingState>(() => (sort ? [{ id: sort.key, desc: sort.dir === 'desc' }] : []), [sort]);
  const onSortingChange = useCallback((updater: Updater<SortingState>) => {
    const next = typeof updater === 'function' ? updater(sorting) : updater;
    const id = next[0]?.id ?? sorting[0]?.id;
    if (id) onSort?.(id);
  }, [onSort, sorting]);

  const table = useTable<DataGridFeatures, GridRow>({
    features: dataGridFeatures,
    data: gridRows,
    columns,
    getRowId: (r) => r.id,
    manualSorting: true,
    manualPagination: true,
    state: { sorting, pagination: { pageIndex: 0, pageSize: Math.max(gridRows.length, 1) } },
    onSortingChange,
  });

  // A saving row takes the ring a saving card has; a refused one takes the soft danger surface. The origin of a held row is a dashed slot.
  const rowStatus = useCallback((r: GridRow) => r.kind !== 'task' ? undefined : r.id === reorder?.savingId ? 'new' as const : r.id === reorder?.failedId ? 'dirty' as const : undefined, [reorder?.failedId, reorder?.savingId]);
  const grid = <DataGrid
    table={table}
    recordCount={taskCount}
    tableLabel={t('projectDetail.tasks.listAriaLabel', 'Project tasks')}
    emptyMessage={t('projectDetail.tasks.filteredEmptyTitle', 'No tasks match these filters')}
    onRowClick={(r: GridRow) => { if (r.kind === 'task') onActivate(r.task); }}
    renderFullWidthRow={(r: GridRow) => (r.kind === 'section' ? (reorder ? <BlockedHeading id={r.id}>{sectionHeading(r.section)}</BlockedHeading> : sectionHeading(r.section)) : undefined)}
    tableLayout={{ dense: true, headerBackground: true, headerBorder: true, headerSticky: rowWindow.enabled, rowBorder: true, width: 'fixed' }}
    getRowStatus={reorder ? rowStatus : undefined}
    tableClassNames={{ fullWidthCell: 'bg-muted/40', bodyRow: ROW_STATE_CLASSES }}
  >
    <div ref={rowWindow.viewport} data-testid="task-grid-viewport" onScroll={rowWindow.onScroll}
      role={rowWindow.enabled ? 'region' : undefined} tabIndex={rowWindow.enabled ? 0 : undefined}
      aria-label={rowWindow.enabled ? t('projectDetail.tasks.listAriaLabel', 'Project tasks') : undefined}
      className="w-full overflow-x-auto" style={rowWindow.enabled ? { maxHeight: 'max(20rem, calc(100dvh - 14rem))', overflowY: 'auto' } : undefined}>
      <DataGridTable topSpacerHeight={rowWindow.top} bottomSpacerHeight={rowWindow.bottom} />
    </div>
  </DataGrid>;

  const hintKey = `pmo.taskDragHint.${reorder?.userId ?? ''}`;
  // The person is known only after the first draw, so the stored answer is read again when the key changes.
  const [closedKey, setClosedKey] = useState<string | null>(null);
  const hintGone = useMemo(() => { if (closedKey === hintKey) return true; try { return localStorage.getItem(hintKey) === '1'; } catch { return false; } }, [closedKey, hintKey]);
  const closeHint = useCallback(() => { setClosedKey(hintKey); try { localStorage.setItem(hintKey, '1'); } catch { /* the hint then shows again next visit */ } }, [hintKey]);
  const sortHeader = sort ? taskColumns.find((c) => (c.sortKey ?? c.key) === sort.key)?.header ?? sort.key : '';
  const byId = useMemo(() => new Map(tasks.map((x) => [x.id, x])), [tasks]);
  const dragged = useCallback((id: string, anchor: string, edge: 'before' | 'after') => { closeHint(); reorder?.onDrop(id, anchor, edge); }, [closeHint, reorder]);
  return <GridLiveContext.Provider value={live}>
    {reorder && sort && <div role="status" data-testid="task-drag-sort-notice" className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-3 py-2 text-sm">
      <LockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span>{t('projectDetail.tasks.reorder.sortNotice', 'Dragging is off because the list is sorted by {{column}}.', { column: sortHeader })}</span>
      <Button variant="outline" size="sm" onClick={reorder.onUseManualOrder}>{t('projectDetail.tasks.reorder.useManual', 'Use manual order')}</Button>
    </div>}
    {reorder && phone && !sort && !hintGone && <div data-testid="task-drag-hint" className="flex items-center gap-2 border-b bg-muted/40 ps-3 text-sm text-muted-foreground">
      <HandIcon aria-hidden className="size-4 shrink-0" />
      <span className="flex-1">{t('projectDetail.tasks.reorder.hint', 'Press and hold a task, then drag.')}</span>
      <Button variant="ghost" size="icon-sm" className="size-11" aria-label={t('projectDetail.tasks.reorder.hintClose', 'Close hint')} onClick={closeHint}><XIcon aria-hidden /></Button>
    </div>}
    {reorder ? <TaskListDnd placeOf={reorder.placeOf} taskOf={(id) => byId.get(id)} onDrop={dragged} savingId={reorder.savingId} dragOn={!sort}>{grid}</TaskListDnd> : grid}
  </GridLiveContext.Provider>;
};

/**
 * #2104 — memoised on its props. TasksTab hands it stable references (memoised task list, column factory, row
 * menu, selection and callbacks), so an unrelated re-render does not re-render the whole task grid.
 */
export default React.memo(MilestoneGroupedList);
