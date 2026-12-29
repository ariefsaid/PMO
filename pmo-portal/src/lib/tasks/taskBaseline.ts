/** #1574: the baseline of a project's tasks (the planned dates), the variance against it and the percent complete. Pure rules. */

/** What a task needs to be compared with its plan. */
export interface PlannedTask {
  status: string;
  start_date: string | null;
  end_date: string | null;
  percent_complete?: number | null;
  baseline_start?: string | null;
  baseline_end?: string | null;
}

/** The planned span of a parent or a phase, and how far its planned leaves are from it now. */
export interface PlanSpan {
  start: string;
  end: string;
  /** Whole signed days: above 0 is late. Null when no planned leaf has a date any more. */
  varianceDays: number | null;
}

const DAY_MS = 86_400_000;
const daysAfter = (day: string, from: string) => Math.round((Date.parse(day) - Date.parse(from)) / DAY_MS);

/** A leaf's own percent. The database sets 100 with Done, so the status wins over an older number. */
export const leafPercent = (task: Pick<PlannedTask, 'status' | 'percent_complete'>): number =>
  task.status === 'Done' ? 100 : task.percent_complete ?? 0;

/** Current end minus baseline end in whole days. Null without a baseline or without a current date. */
export function taskVariance(task: PlannedTask): number | null {
  const end = task.end_date ?? task.start_date;
  return task.baseline_end && end ? daysAfter(end, task.baseline_end) : null;
}

/** The plan of a set of leaves. A leaf added after the baseline has no plan, so it does not move the variance. */
export function planOf(leaves: readonly PlannedTask[]): PlanSpan | undefined {
  const planned = leaves.filter((l) => l.baseline_start && l.baseline_end);
  if (!planned.length) return undefined;
  const start = planned.map((l) => l.baseline_start!).sort()[0];
  const end = planned.map((l) => l.baseline_end!).sort().at(-1)!;
  const now = planned.map((l) => l.end_date ?? l.start_date).filter((d): d is string => !!d).sort().at(-1);
  return { start, end, varianceDays: now ? daysAfter(now, end) : null };
}

/** The plan of one row: a leaf's own baseline, or the span of a parent's leaves. */
export const planOfRow = (task: PlannedTask, rollup?: { plan?: PlanSpan }): PlanSpan | undefined => rollup ? rollup.plan : planOf([task]);

/** The one task the timeline marks red: the latest against its plan. The first wins a tie. */
export function worstLateTask(tasks: readonly (PlannedTask & { id: string })[]): string | null {
  let worst: string | null = null;
  let most = 0;
  for (const t of tasks) {
    const days = taskVariance(t) ?? 0;
    if (days > most) { worst = t.id; most = days; }
  }
  return worst;
}

interface ProjectTask extends PlannedTask {
  id: string;
  parent_task_id: string | null;
  archived_at?: string | null;
  created_at?: string;
  baseline_set_at?: string | null;
  baseline_author?: { full_name: string } | null;
}

/** The live tasks that hold work: not archived and without a live subtask (the counting rule of taskTree). */
function liveLeaves(tasks: readonly ProjectTask[]): ProjectTask[] {
  const live = tasks.filter((t) => t.archived_at == null);
  const parents = new Set(live.map((t) => t.parent_task_id));
  return live.filter((t) => !parents.has(t.id));
}

/** How many tasks a new baseline saves, and how many it leaves out because they have no date. */
export function baselineCounts(tasks: readonly ProjectTask[]): { dated: number; undated: number } {
  const leaves = liveLeaves(tasks);
  const dated = leaves.filter((t) => t.start_date || t.end_date).length;
  return { dated, undated: leaves.length - dated };
}

export interface ProjectBaseline {
  setAt: string;
  author: string | null;
  /** Live tasks that hold a part of the baseline. */
  count: number;
}

export function projectBaseline(tasks: readonly ProjectTask[]): ProjectBaseline | null {
  const held = tasks.filter((t) => t.archived_at == null && t.baseline_set_at);
  if (!held.length) return null;
  const last = held.reduce((a, b) => (b.baseline_set_at! > a.baseline_set_at! ? b : a));
  return { setAt: last.baseline_set_at!, author: last.baseline_author?.full_name ?? null, count: held.length };
}

/** A dated task made after the baseline was saved: it has no plan to compare with. */
export const addedAfterBaseline = (task: ProjectTask, baseline: Pick<ProjectBaseline, 'setAt'> | null): boolean =>
  !!baseline && !task.baseline_start && !!(task.start_date || task.end_date)
  && !!task.created_at && Date.parse(task.created_at) > Date.parse(baseline.setAt);
