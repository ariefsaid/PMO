/**
 * Maps tasks (by due date) and milestones (by target date) onto the ReUI event calendar's
 * all-day events. Dates are `YYYY-MM-DD` calendar days parsed LOCAL (no UTC shift), which is the
 * calendar's display zone, so an item never lands on the neighbouring day.
 */
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { startOfWeek } from 'date-fns/startOfWeek';
import { format as dfFormat } from 'date-fns/format';
import type { Locale } from 'date-fns';
import type { CalendarEvent, EventCalendarDateRange } from '@/src/components/reui/event-calendar/event-calendar-types';
import type { CalendarTask, TaskPatch } from '@/src/lib/db/tasks';
import type { MilestoneDate } from '@/src/lib/db/milestones';
import { parseLocalDate, toIso } from './monthMatrix';

export type WorkTask = CalendarTask;

/**
 * What one calendar item carries for its own display: the project name, the days it is late (null =
 * not late, or no org day was given) and whether it is finished. Computed once here so no view reads a clock.
 */
export type WorkItem =
  | { kind: 'task'; id: string; projectId: string | null; task: WorkTask; date: string; name: string; projectName: string | null; phaseName: string | null; assigneeName: string | null; lateDays: number | null; done: boolean }
  | { kind: 'milestone'; id: string; projectId: string; task?: undefined; date: string; name: string; projectName: string | null; phaseName: null; assigneeName: null; lateDays: number | null; done: boolean };

const TASK_DONE = 'Done';

/**
 * C13 (DS calendar #4): a chip's own text carries the facts its record holds. `today` (the org
 * day, 'YYYY-MM-DD') and `lateLabel` are supplied by the page so this module stays clock-free;
 * without them the title is the plain name/project it always was.
 */
export interface WorkEventOptions {
  withProject?: boolean;
  /** The org day ('YYYY-MM-DD'). Passed by the page; absent = no lateness is claimed. */
  today?: string;
  /** Localised "Late N days" text. Required to say a title is late. */
  late?: (days: number) => string;
  /** What a screen reader says before the title: "Task" or "Phase". */
  kindLabels?: { task: string; milestone: string };
  /** The project's name for a phase (a phase row has only the project id). */
  projectName?: (projectId: string) => string | null | undefined;
}

/** Whole days an item due on `date` is past `today` (both 'YYYY-MM-DD'); null when it is not past. */
export function daysLate(date: string, today: string | undefined): number | null {
  if (!today || date >= today) return null;
  const days = differenceInCalendarDays(parseLocalDate(today), parseLocalDate(date));
  return days > 0 ? days : null;
}

export function toWorkEvents(
  tasks: readonly WorkTask[],
  milestones: readonly MilestoneDate[],
  canMove: (task: WorkTask) => boolean = () => false,
  opts: WorkEventOptions = {},
): CalendarEvent<WorkItem>[] {
  // A month holds a few dates and possibly thousands of tasks, so each date is worked out once (#3785).
  const days = new Map<string, { start: Date; end: Date; late: number | null }>();
  const dayOf = (date: string) => {
    let day = days.get(date);
    if (!day) {
      const start = parseLocalDate(date);
      days.set(date, (day = { start, end: addDays(start, 1), late: daysLate(date, opts.today) }));
    }
    return day;
  };
  const taskEvents = tasks.map((task): CalendarEvent<WorkItem> => {
    const { start, end, late } = dayOf(task.end_date);
    const done = task.status === TASK_DONE;
    const lateDays = done ? null : late;
    const projectName = task.project_name ?? null;
    const title = [
      task.name,
      ...(lateDays !== null && opts.late ? [opts.late(lateDays)] : []),
      ...(opts.withProject && projectName ? [projectName] : []),
      ...(task.assignee_name ? [task.assignee_name] : []),
    ].join(' · ');
    return {
      id: `task:${task.id}`,
      ariaLabelPrefix: opts.kindLabels?.task,
      title,
      start,
      end,
      allDay: true,
      readOnly: !canMove(task),
      color: done ? 'var(--color-mark-neutral)' : 'var(--color-primary)',
      data: { kind: 'task', id: task.id, projectId: task.project_id, task, date: task.end_date, name: task.name, projectName, phaseName: task.milestone_name ?? null, assigneeName: task.assignee_name ?? null, lateDays, done },
    };
  });
  const milestoneEvents = milestones.map((m): CalendarEvent<WorkItem> => {
    const { start, end, late } = dayOf(m.targetDate);
    // A phase is late only when its row says it is unfinished. A row with no value (`done` absent) claims nothing.
    const lateDays = m.done === false ? late : null;
    const projectName = opts.projectName?.(m.projectId) ?? null;
    const title = [m.name, ...(lateDays !== null && opts.late ? [opts.late(lateDays)] : []), ...(opts.withProject && projectName ? [projectName] : [])].join(' · ');
    return {
      id: `milestone:${m.id}`,
      ariaLabelPrefix: opts.kindLabels?.milestone,
      title,
      start,
      end,
      allDay: true,
      readOnly: true,
      priority: 1,
      color: 'var(--color-warning)',
      data: { kind: 'milestone', id: m.id, projectId: m.projectId, date: m.targetDate, name: m.name, projectName, phaseName: null, assigneeName: null, lateDays, done: m.done === true },
    };
  });
  return [...milestoneEvents, ...taskEvents];
}

/**
 * The first `perDay` items of each day, in the order the month draws them (phases before tasks, then by id), and how
 * many items each day holds in all. A busy month shows these at once while the rest is prepared (#3785).
 */
export function firstOfEachDay(
  tasks: readonly WorkTask[],
  milestones: readonly MilestoneDate[],
  perDay: number,
): { tasks: WorkTask[]; milestones: MilestoneDate[]; totals: Map<string, number> } {
  const totals = new Map<string, number>();
  const byDay = <T extends { id: string }>(items: readonly T[], dateOf: (item: T) => string) => {
    const days = new Map<string, T[]>();
    for (const item of items) {
      const date = dateOf(item);
      totals.set(date, (totals.get(date) ?? 0) + 1);
      let first = days.get(date);
      if (!first) days.set(date, (first = []));
      if (first.length === perDay && item.id > first[perDay - 1].id) continue;
      first.push(item);
      first.sort((a, b) => (a.id < b.id ? -1 : 1));
      if (first.length > perDay) first.pop();
    }
    return [...days.values()].flat();
  };
  return { milestones: byDay(milestones, (m) => m.targetDate), tasks: byDay(tasks, (t) => t.end_date), totals };
}

/** Late tasks and late phases inside a `[from, to)` window: the finding line's two numbers. */
export function countLate(
  tasks: readonly WorkTask[],
  milestones: readonly MilestoneDate[],
  today: string | undefined,
  window: { from: string; to: string } | null,
): { tasks: number; phases: number } {
  if (!today || !window) return { tasks: 0, phases: 0 };
  // 'YYYY-MM-DD' text sorts as dates do: late is before today.
  const late = (date: string) => date >= window.from && date < window.to && date < today;
  return {
    tasks: tasks.filter((t) => t.status !== TASK_DONE && late(t.end_date)).length,
    phases: milestones.filter((m) => m.done === false && late(m.targetDate)).length,
  };
}

/**
 * The assignee's other open tasks in the week of `target`, read only from tasks already loaded.
 * Returns null when that week is not fully inside the loaded `[from, to)` window (nothing is
 * claimed about a week that was not read), or when the task has no assignee. An empty list means
 * "none found in what was read", never "free capacity": callers show a line only for a non-empty list.
 */
export function otherTasksInWeek(
  task: WorkTask,
  target: string,
  tasks: readonly WorkTask[],
  loaded: { from: string; to: string } | null,
  weekStartsOn: 0 | 1 = 1,
): WorkTask[] | null {
  if (!task.assignee_id || !loaded) return null;
  const weekStart = startOfWeek(parseLocalDate(target), { weekStartsOn });
  const from = toIso(weekStart);
  const to = toIso(addDays(weekStart, 7));
  if (from < loaded.from || to > loaded.to) return null;
  return tasks
    .filter((other) => other.id !== task.id && other.assignee_id === task.assignee_id && other.status !== TASK_DONE && other.end_date >= from && other.end_date < to)
    .sort((a, b) => a.end_date.localeCompare(b.end_date) || a.name.localeCompare(b.name));
}

/** The item nearest in time to a window that holds none, from what is already loaded. Null when nothing else is loaded. */
export function nearestOutside(
  tasks: readonly WorkTask[],
  milestones: readonly MilestoneDate[],
  window: { from: string; to: string } | null,
): { name: string; date: string } | null {
  if (!window) return null;
  const gap = (date: string) => (date < window.from ? differenceInCalendarDays(parseLocalDate(window.from), parseLocalDate(date)) : differenceInCalendarDays(parseLocalDate(date), parseLocalDate(window.to)) + 1);
  // One pass, and one day count per date: a busy month holds thousands of items on a few dates (#3785).
  const gaps = new Map<string, number>();
  let best: { name: string; date: string; gap: number } | null = null;
  const consider = (name: string, date: string) => {
    if (date >= window.from && date < window.to) return;
    let days = gaps.get(date);
    if (days === undefined) gaps.set(date, (days = gap(date)));
    if (!best || days < best.gap || (days === best.gap && date < best.date)) best = { name, date, gap: days };
  };
  tasks.forEach((t) => consider(t.name, t.end_date));
  milestones.forEach((m) => consider(m.name, m.targetDate));
  const found = best as { name: string; date: string } | null;
  return found && { name: found.name, date: found.date };
}

/**
 * A due-date-only move (the drawer): the start date stays, as the drawer says. Null when the new
 * due date is the same, or falls before the start (the task could not hold that range).
 */
export function dueDateMove(task: WorkTask, target: string): { patch: Pick<TaskPatch, 'start_date' | 'end_date'>; days: number } | null {
  if (!target || target === task.end_date) return null;
  if (task.start_date && target < task.start_date) return null;
  return { patch: { end_date: target }, days: differenceInCalendarDays(parseLocalDate(target), parseLocalDate(task.end_date)) };
}

/** The patch for dropping `task` on `day`: due date moves; a start date shifts by the same distance. */
export function movedTaskDates(task: WorkTask, day: Date): Pick<TaskPatch, 'start_date' | 'end_date'> {
  const delta = differenceInCalendarDays(day, parseLocalDate(task.end_date));
  const end_date = toIso(day);
  if (!task.start_date) return { end_date };
  return { start_date: toIso(addDays(parseLocalDate(task.start_date), delta)), end_date };
}

/** The calendar's half-open visible range as a `[from, to)` ISO-date window for the task read. */
export function windowForRange(range: EventCalendarDateRange): { from: string; to: string } {
  return { from: toIso(range.start), to: toIso(range.end) };
}

/** The week's first day as the event calendar reads it from the locale (Sunday when the locale names none). */
export function localeWeekStart(locale: Locale): 0 | 1 {
  return locale.options?.weekStartsOn === 1 ? 1 : 0;
}

export type WorkViewName = 'month' | 'week' | 'day' | 'agenda';
export const WORK_VIEWS: readonly WorkViewName[] = ['month', 'week', 'day', 'agenda'];

/** `[from, to)` of the period a view shows for an anchor day: the month (month and agenda), the week or the day. */
export function periodRange(view: WorkViewName, date: Date, weekStartsOn: 0 | 1 = 1): { from: string; to: string } {
  if (view === 'month' || view === 'agenda') {
    return { from: toIso(new Date(date.getFullYear(), date.getMonth(), 1)), to: toIso(new Date(date.getFullYear(), date.getMonth() + 1, 1)) };
  }
  if (view === 'week') {
    const start = startOfWeek(date, { weekStartsOn });
    return { from: toIso(start), to: toIso(addDays(start, 7)) };
  }
  return { from: toIso(date), to: toIso(addDays(date, 1)) };
}

/**
 * The period's name for the toolbar (`long`, with the year) or inside a sentence (`short`: "Desember").
 * Plain hyphen between days, never a dash, as everywhere else in the app's text.
 */
export function periodName(view: WorkViewName, date: Date, locale: Locale, style: 'long' | 'short'): string {
  const long = style === 'long';
  if (view === 'month' || view === 'agenda') return dfFormat(date, long ? 'LLLL yyyy' : 'LLLL', { locale });
  if (view === 'day') return dfFormat(date, long ? 'EEEE, d MMM yyyy' : 'd MMM', { locale });
  const start = startOfWeek(date, { weekStartsOn: localeWeekStart(locale) });
  const end = addDays(start, 6);
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const tail = dfFormat(end, long ? 'd MMM yyyy' : 'd MMM', { locale });
  const head = sameMonth ? dfFormat(start, 'd', { locale }) : dfFormat(start, long && start.getFullYear() !== end.getFullYear() ? 'd MMM yyyy' : 'd MMM', { locale });
  return `${head} - ${tail}`;
}

/** Read `?view=`: anything that is not one of the four views falls back to the default. */
export function parseWorkView(raw: string | null, fallback: WorkViewName): WorkViewName {
  return (WORK_VIEWS as readonly string[]).includes(raw ?? '') ? (raw as WorkViewName) : fallback;
}

/** Read `?date=YYYY-MM-DD`: a malformed or impossible day is no day at all. */
export function parseWorkDate(raw: string | null): Date | undefined {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const parsed = parseLocalDate(raw);
  return Number.isNaN(parsed.getTime()) || toIso(parsed) !== raw ? undefined : parsed;
}

/**
 * The `[from, to)` window every view loads for an anchor day: the month grid of that day, whole weeks
 * and the few days around the month included. Week, day and agenda all sit inside it, so moving between
 * views and between days or weeks of the same month reads nothing new.
 */
export function loadWindowFor(date: Date, weekStartsOn: 0 | 1): { from: string; to: string } {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return { from: toIso(startOfWeek(first, { weekStartsOn })), to: toIso(addDays(startOfWeek(last, { weekStartsOn }), 7)) };
}
