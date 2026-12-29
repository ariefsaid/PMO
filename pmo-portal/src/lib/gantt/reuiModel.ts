/**
 * Pure mapping between PMO tasks/milestones and the ReUI gantt's resources + events (#1980).
 *
 * Dates are DATE columns, so the gantt runs in UTC and every task date is a UTC midnight: no
 * local-zone or DST drift between what is stored and what is dragged. The gantt's `end` is
 * exclusive, a task's `end_date` is inclusive, hence the one-day shift in each direction.
 */
import type { TaskPatch, ProjectTabTask } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import type { GanttEvent, GanttResource } from '@/src/components/reui/gantt/gantt-types';
import { buildRollups, type TaskRollup } from '@/src/lib/tasks/taskTree';
import { planOf, taskVariance } from '@/src/lib/tasks/taskBaseline';

export const DAY_MS = 86_400_000;

export interface GanttTaskData {
  task: ProjectTabTask | null;
}

export interface ReuiGanttModel {
  resources: GanttResource[];
  events: GanttEvent<GanttTaskData>[];
  /** Tasks with neither date: listed in a footer, never plotted. */
  undated: { id: string; name: string }[];
  /** Roll-up of every task with a live child (#2807): the tree columns show it for parent rows. */
  rollups: Map<string, TaskRollup>;
  /** Summary-bar progress per parent row (a phase's own %, else done subtasks over subtasks). */
  summaryPct: Map<string, number>;
  /** #1574: whole days between the current end and the baseline end, per row (task, parent, group, phase). Empty while the baseline is off. */
  variance: Map<string, number>;
  /** Bars drawn (tasks only, not milestone diamonds). */
  barCount: number;
  edgeCount: number;
  hiddenEdgeCount: number;
  /** #3156: tasks that start before a task they depend on ends (not Done), with those predecessors' names. */
  clashes: { id: string; name: string; predecessors: string[] }[];
  isEmpty: boolean;
}

const STATUS_COLOR: Record<string, string> = {
  'To Do': 'var(--color-mark-neutral)',
  'In Progress': 'var(--color-primary)',
  Done: 'var(--color-success)',
  Blocked: 'var(--color-destructive)',
};

const parseDay = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const toDay = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * #2807: tasks nest to any depth. A task with subtasks is a parent row with no bar of its own: the gantt draws its
 * summary bar over its subtasks' bars (parentScheduling off), and its progress is done subtasks over subtasks.
 * Leaves carry the bars. Rows sit under their top task's place: a task group linked to a phase nests under that
 * phase, an unlinked group and each phase are top rows, then Ungrouped. Undated leaves (and parents with no dated
 * leaf) are listed in the footer, never plotted.
 */
export function buildReuiGanttModel(
  tasks: ProjectTabTask[],
  milestones: MilestoneWithProgress[],
  labels: { ungrouped: string; milestoneTarget: string; dependsOn: (names: string[]) => string },
  canReschedule: (task: ProjectTabTask) => boolean = () => false,
  opts: { allTasks?: ProjectTabTask[]; taskGroups?: { id: string; name: string; milestone_id: string | null }[]; showBaseline?: boolean } = {},
): ReuiGanttModel {
  const visible = tasks.filter((t) => t.archived_at == null);
  const rollups = buildRollups(opts.allTasks ?? tasks);
  const present = new Set(visible.map((t) => t.id));
  const kids = new Map<string, ProjectTabTask[]>();
  const roots: ProjectTabTask[] = [];
  for (const t of visible) {
    if (t.parent_task_id && present.has(t.parent_task_id)) kids.set(t.parent_task_id, [...(kids.get(t.parent_task_id) ?? []), t]);
    else roots.push(t);
  }
  const isLeaf = (t: ProjectTabTask) => !kids.has(t.id) && !rollups.has(t.id);
  const dated = visible.filter((t) => isLeaf(t) && (t.start_date || t.end_date));
  const drawn = new Map(dated.map((t) => [t.id, t.name]));
  const undated: { id: string; name: string }[] = [];
  const summaryPct = new Map<string, number>();
  const variance = new Map<string, number>();
  /** The band of a summary row, from the plans of the leaves under it; also records the row's variance. */
  const summaryBand = (rowId: string, plan: TaskRollup['plan']): Pick<GanttResource, 'baselineStart' | 'baselineEnd'> => {
    if (!opts.showBaseline || !plan) return {};
    if (plan.varianceDays !== null) variance.set(rowId, plan.varianceDays);
    return { baselineStart: parseDay(plan.start), baselineEnd: new Date(parseDay(plan.end).getTime() + DAY_MS) };
  };

  let edgeCount = 0;
  let hiddenEdgeCount = 0;
  const clashes: ReuiGanttModel['clashes'] = [];
  const byId = new Map(dated.map((t) => [t.id, t]));
  const events: GanttEvent<GanttTaskData>[] = dated.map((t) => {
    const start = parseDay((t.start_date ?? t.end_date)!);
    // A reversed range (end before start) collapses to a zero-length bar, never a negative one.
    const end =
      t.start_date && t.end_date
        ? new Date(Math.max(start.getTime(), parseDay(t.end_date).getTime() + DAY_MS))
        : start;
    const dependencies: string[] = [];
    const names: string[] = [];
    for (const d of t.dependencies) {
      if (drawn.has(d.depends_on_id)) {
        dependencies.push(d.depends_on_id);
        names.push(drawn.get(d.depends_on_id)!);
        edgeCount += 1;
      } else hiddenEdgeCount += 1;
    }
    const late = names.filter((_, i) => {
      const before = byId.get(dependencies[i]!);
      const predEnd = before && (before.end_date ?? before.start_date);
      return t.status !== 'Done' && !!predEnd && toDay(start) < predEnd;
    });
    if (late.length) clashes.push({ id: t.id, name: t.name, predecessors: late });
    const planned = opts.showBaseline && t.baseline_start && t.baseline_end;
    const days = planned ? taskVariance(t) : null;
    if (days !== null) variance.set(t.id, days);
    // A one-date task is a point, and so is its plan.
    const point = end.getTime() === start.getTime() && t.baseline_start === t.baseline_end;
    return {
      id: t.id,
      title: t.name,
      start,
      end,
      allDay: true,
      resourceId: t.id,
      color: STATUS_COLOR[t.status] ?? STATUS_COLOR['To Do'],
      progress: t.status === 'Done' ? 100 : t.percent_complete ?? undefined,
      ...(planned ? { baselineStart: parseDay(t.baseline_start!), baselineEnd: new Date(parseDay(t.baseline_end!).getTime() + (point ? 0 : DAY_MS)) } : {}),
      readOnly: !canReschedule(t),
      dependencies: dependencies.length ? dependencies : undefined,
      // The relationship is never arrow-only: the bar's accessible name says it too (AC-GANTT-008).
      ariaSuffix: names.length ? labels.dependsOn(names) : undefined,
      data: { task: t },
    };
  });

  // One row per task: a dated leaf, or a parent with at least one plotted row under it.
  const node = (t: ProjectTabTask, seen: Set<string>): GanttResource | null => {
    if (seen.has(t.id)) return null; // defensive: a cycle in old data
    seen.add(t.id);
    if (kids.has(t.id)) {
      const children = (kids.get(t.id) ?? []).map((k) => node(k, seen)).filter((x): x is GanttResource => !!x);
      if (!children.length) { undated.push({ id: t.id, name: t.name }); return null; }
      const r = rollups.get(t.id);
      if (r) summaryPct.set(t.id, r.pct);
      return { id: t.id, title: t.name, scheduleMode: 'single', children, ...summaryBand(t.id, r?.plan) };
    }
    if (!drawn.has(t.id)) { undated.push({ id: t.id, name: t.name }); return null; }
    return { id: t.id, title: t.name, scheduleMode: 'single' };
  };

  const groups = opts.taskGroups ?? [];
  const groupIds = new Set(groups.map((g) => g.id));
  const sorted = [...milestones].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const milestoneIds = new Set(sorted.map((m) => m.id));
  const placeOf = (t: ProjectTabTask): string => {
    const g = t.task_group_id;
    if (g && groupIds.has(g)) return `group:${g}`;
    return t.milestone_id && milestoneIds.has(t.milestone_id) ? `milestone:${t.milestone_id}` : 'milestone:none';
  };
  // A phase and a group compare all their leaves, over the whole project, so a filter never changes the figure.
  const all = (opts.allTasks ?? tasks).filter((t) => t.archived_at == null);
  const allById = new Map(all.map((t) => [t.id, t]));
  const leavesByPlace = new Map<string, ProjectTabTask[]>();
  for (const leaf of opts.showBaseline ? all : []) {
    if (rollups.has(leaf.id)) continue;
    let root = leaf;
    for (const seen = new Set([leaf.id]); root.parent_task_id && allById.has(root.parent_task_id) && !seen.has(root.parent_task_id); seen.add(root.id)) root = allById.get(root.parent_task_id)!;
    const place = placeOf(root);
    const linked = groups.find((g) => `group:${g.id}` === place)?.milestone_id;
    for (const key of linked && milestoneIds.has(linked) ? [place, `milestone:${linked}`] : [place]) leavesByPlace.set(key, [...(leavesByPlace.get(key) ?? []), leaf]);
  }
  const placeBand = (rowId: string) => summaryBand(rowId, planOf(leavesByPlace.get(rowId) ?? []));
  const byPlace = new Map<string, GanttResource[]>();
  for (const r of roots) {
    const n = node(r, new Set());
    if (n) byPlace.set(placeOf(r), [...(byPlace.get(placeOf(r)) ?? []), n]);
  }
  const groupRow = (g: { id: string; name: string }): GanttResource | null => {
    const children = byPlace.get(`group:${g.id}`) ?? [];
    return children.length ? { id: `group:${g.id}`, title: g.name, children, ...placeBand(`group:${g.id}`) } : null;
  };

  const resources: GanttResource[] = [];
  for (const m of sorted) {
    const children: GanttResource[] = [];
    if (m.target_date) {
      const id = `milestone-target:${m.id}`;
      children.push({ id, title: labels.milestoneTarget, scheduleMode: 'single' });
      const at = parseDay(m.target_date);
      events.push({
        id,
        title: m.name,
        start: at,
        end: at,
        allDay: true,
        resourceId: id,
        readOnly: true,
        color: 'var(--color-warning)',
        data: { task: null },
      });
    }
    for (const g of groups) if (g.milestone_id === m.id) { const row = groupRow(g); if (row) children.push(row); }
    children.push(...(byPlace.get(`milestone:${m.id}`) ?? []));
    if (children.length) {
      summaryPct.set(`milestone:${m.id}`, m.effective_pct);
      resources.push({ id: `milestone:${m.id}`, title: m.name, children, ...placeBand(`milestone:${m.id}`) });
    }
  }
  for (const g of groups) if (!g.milestone_id || !milestoneIds.has(g.milestone_id)) { const row = groupRow(g); if (row) resources.push(row); }
  const ungrouped = byPlace.get('milestone:none') ?? [];
  if (ungrouped.length) resources.push({ id: 'milestone:none', title: labels.ungrouped, children: ungrouped });

  return {
    resources,
    events,
    undated,
    rollups,
    summaryPct,
    variance,
    barCount: dated.length,
    edgeCount,
    hiddenEdgeCount,
    clashes,
    isEmpty: events.length === 0,
  };
}

/**
 * The columns to save for a dropped/resized bar, or null when nothing changed.
 * A one-sided task stays one-sided (its only date moves); `end_date` never precedes `start_date`.
 */
export function taskPatchFromRange(task: ProjectTabTask, start: Date, end: Date): TaskPatch | null {
  const newStart = toDay(start);
  if (!task.start_date || !task.end_date) {
    const key = task.start_date ? 'start_date' : 'end_date';
    return newStart === task[key] ? null : { [key]: newStart };
  }
  let newEnd = toDay(new Date(end.getTime() - DAY_MS));
  if (newEnd < newStart) newEnd = newStart;
  const patch: TaskPatch = {};
  if (newStart !== task.start_date) patch.start_date = newStart;
  if (newEnd !== task.end_date) patch.end_date = newEnd;
  return Object.keys(patch).length ? patch : null;
}
