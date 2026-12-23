/**
 * Shared task-view vocabulary and view-model helpers (XG03-005 / T-44): the status
 * vocabulary every task view renders and the small ordering/lateness helpers the list,
 * board and grouped list all consume. TasksTab stays the owner of permissions, task
 * selection and mutation callbacks (ADR-0016/0056); this module only localizes what those
 * views share so their behavior tests have one home. Pure module — no React.
 */
import type { ProjectTabTask, TaskStatus, TaskPatch } from '@/src/lib/db/tasks';
import { compareTaskUrgency, type TaskRollup } from '@/src/lib/tasks/taskTree';

// ── Status vocabulary ───────────────────────────────────────────────────────
// The four task_status enum values. The pill variant comes from the single status
// registry (`workflowVariant`): To Do = quiet neutral, In Progress = neutral grey
// `progress` (NOT the action-blue, per the Freed-Blue Status Rule), Done = green
// `won`, Blocked = red `lost`. The distinct LABEL always rides alongside (never
// colour-only — DESIGN.md Tinted-Status / color-not-only).
// ⛔ NOT TRANSLATED, deliberately: these ARE the task_status enum values, and they are used
// as both the option value and its label. They also render raw next to this control via
// <StatusPill>{task.status}</StatusPill>, so translating one side alone would show the same
// status in two languages side by side. Status vocabulary is one cross-cutting decision
// (it also covers doc status, procurement stages and pipeline stages) -- not this file's.
export type ViewMode = 'list' | 'board' | 'timeline' | 'calendar';
export type TaskScope = 'mine' | 'all';
export type TaskStatusFilter = TaskStatus | 'all' | 'open';
/** How the project's task list is grouped (#3192). */
export type GroupMode = 'phase' | 'workOrder';
export type BulkAction = 'status' | 'assignee' | 'due' | 'archive' | null;

export const STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
export const BOARD_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Blocked', 'Done'];
export const STATUS_OPTIONS = STATUSES.map((s) => ({ value: s, label: s }));

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysLate(dueDate: string, today: string): number {
  return Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / DAY_MS);
}

/** The one late mark: an open task due before today (org-timezone `today`). */
export function isOverdue(task: Pick<ProjectTabTask, 'status' | 'end_date'>, today: string): boolean {
  return task.status !== 'Done' && !!task.end_date && task.end_date < today;
}

export { orderedTasks } from '@/src/lib/tasks/taskTree';

type Ordered = Pick<ProjectTabTask, 'sort_order'>;
/** Tasks placed by hand come first, in their order. 0 = neither, or both in the same place. */
const compareManual = (a: Ordered, b: Ordered): number =>
  a.sort_order == null || b.sort_order == null
    ? Number(a.sort_order == null) - Number(b.sort_order == null)
    : a.sort_order - b.sort_order;

/** Order of siblings in the list: finished last, then the manual order, then the due date. */
export function compareTaskOrder(a: ProjectTabTask, b: ProjectTabTask): number {
  return Number(a.status === 'Done') - Number(b.status === 'Done') || compareManual(a, b) || compareTaskUrgency(a, b);
}

/** Order of the cards in a board column: the manual order, then as read. */
export const boardOrder = (tasks: ProjectTabTask[]): ProjectTabTask[] => [...tasks].sort(compareManual);

export interface TaskMoves {
  /** The task shown directly above (-1) or below (1) in the same place, if there is one. */
  neighbour: (id: string, step: -1 | 1) => string | undefined;
  /** Every id to renumber, in the new order, when `id` moves one step. */
  order: (id: string, step: -1 | 1) => string[];
  /**
   * #3707: every id to renumber when `id` is dropped before or after the visible task `anchor`. Empty when the anchor is
   * in another place or the task would not move. A drop above a visible task lands directly after the visible task above
   * it (before the first one at the top), so the hidden tasks keep their order.
   */
  drop: (id: string, anchor: string, edge: 'before' | 'after') => string[];
}

/**
 * QA PMO-009: Move up / Move down. `placeOf` names the place a task may move inside (same parent and section, or same
 * board column). A move steps over the next VISIBLE task, but it numbers every task of the place: a task hidden by a
 * filter would otherwise lose its turn. Tasks placed elsewhere keep their order among themselves.
 */
export function taskMoves(
  all: ProjectTabTask[],
  visible: ReadonlySet<string>,
  placeOf: (task: ProjectTabTask) => string,
  compare: (a: ProjectTabTask, b: ProjectTabTask) => number,
): TaskMoves {
  const places = new Map<string, ProjectTabTask[]>();
  const placeById = new Map<string, ProjectTabTask[]>();
  for (const task of all) {
    const key = placeOf(task);
    const rows = places.get(key) ?? [];
    if (!rows.length) places.set(key, rows);
    rows.push(task);
    placeById.set(task.id, rows);
  }
  const next = new Map<string, string>();
  const previous = new Map<string, string>();
  for (const rows of places.values()) {
    rows.sort(compare);
    const shown = rows.filter((task) => visible.has(task.id));
    shown.forEach((task, i) => {
      if (i > 0) { previous.set(task.id, shown[i - 1].id); next.set(shown[i - 1].id, task.id); }
    });
  }
  const neighbour = (id: string, step: -1 | 1) => (step === -1 ? previous : next).get(id);
  /** Every task that has a number, then the unnumbered tasks of `id`'s place, without `id`. */
  const numbered = (id: string) => [
    ...all.filter((task) => task.sort_order != null).sort(compareManual),
    ...(placeById.get(id) ?? []).filter((task) => task.sort_order == null),
  ].map((task) => task.id).filter((x) => x !== id);
  return {
    neighbour,
    order: (id, step) => {
      const target = neighbour(id, step);
      const ids = numbered(id);
      if (!target) return [];
      ids.splice(ids.indexOf(target) + (step === 1 ? 1 : 0), 0, id);
      return ids;
    },
    drop: (id, anchor, edge) => {
      const place = placeById.get(id);
      if (id === anchor || !place || placeById.get(anchor) !== place) return [];
      const above = edge === 'before' ? previous.get(anchor) : undefined;
      // After this task, or (above the first visible task) before it.
      const after = edge === 'after' ? anchor : above;
      if (after === id) return [];
      const at = place.findIndex((task) => task.id === (after ?? anchor));
      const from = place.findIndex((task) => task.id === id);
      if (from === at + (after ? 1 : -1)) return [];
      const ids = numbered(id);
      ids.splice(ids.indexOf(after ?? anchor) + (after ? 1 : 0), 0, id);
      return ids;
    },
  };
}

/**
 * #2807 outline: the visible rows of one list section in tree order. Roots (a task whose parent is not in `tasks`)
 * and each parent's children are ordered by urgency; a parent ranks by its roll-up (status and latest due date).
 * A collapsed parent hides its descendants. `depths` covers every task in `tasks`, shown or hidden.
 */
export function outlineRows(
  tasks: ProjectTabTask[],
  rollups: Map<string, TaskRollup>,
  collapsed: ReadonlySet<string>,
): { roots: ProjectTabTask[]; rowsUnder: (root: ProjectTabTask) => ProjectTabTask[]; depths: Map<string, number> } {
  const present = new Set(tasks.map((t) => t.id));
  const kids = new Map<string, ProjectTabTask[]>();
  const roots: ProjectTabTask[] = [];
  for (const t of tasks) {
    if (t.parent_task_id && present.has(t.parent_task_id)) kids.set(t.parent_task_id, [...(kids.get(t.parent_task_id) ?? []), t]);
    else roots.push(t);
  }
  const shown = (t: ProjectTabTask): ProjectTabTask => {
    const r = rollups.get(t.id);
    return r ? { ...t, status: r.status, end_date: r.end } : t;
  };
  const sort = (rows: ProjectTabTask[]) => rows
    .map((task, index) => ({ task, index, key: shown(task) }))
    .sort((a, b) => compareTaskOrder(a.key, b.key) || a.index - b.index)
    .map(({ task }) => task);
  const depths = new Map<string, number>();
  const walk = (t: ProjectTabTask, depth: number, out: ProjectTabTask[] | null, seen: Set<string>) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    depths.set(t.id, depth);
    out?.push(t);
    const open = out && !collapsed.has(t.id);
    for (const k of sort(kids.get(t.id) ?? [])) walk(k, depth + 1, open ? out : null, seen);
  };
  const sortedRoots = sort(roots);
  const cache = new Map<string, ProjectTabTask[]>();
  for (const r of sortedRoots) {
    // Most large project lists are flat. A leaf needs no cached one-item tree.
    if (!kids.has(r.id)) {
      depths.set(r.id, 0);
      continue;
    }
    const out: ProjectTabTask[] = [];
    walk(r, 0, out, new Set());
    cache.set(r.id, out);
  }
  return { roots: sortedRoots, rowsUnder: (root) => cache.get(root.id) ?? [root], depths };
}

/** The status a row shows: a parent's roll-up, else its own. */
export const shownStatus = (task: ProjectTabTask, rollups: Map<string, TaskRollup>): string =>
  rollups.get(task.id)?.status ?? task.status;

/**
 * The patch that puts a task in a place. A group carries its own phase link (#2679), so a task in a group has no
 * phase of its own (it would otherwise count toward two phases); a task in a phase leaves its group.
 */
export function placePatch(place: string): TaskPatch {
  if (place.startsWith('g:')) return { task_group_id: place.slice(2), milestone_id: null };
  if (place.startsWith('m:')) return { task_group_id: null, milestone_id: place.slice(2) };
  return { task_group_id: null, milestone_id: null };
}
