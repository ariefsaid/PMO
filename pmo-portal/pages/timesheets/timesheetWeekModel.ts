import { startOfWeek } from 'date-fns/startOfWeek';
import type { TimesheetDay, TimesheetGridRow } from '@/src/components/blocks/TimesheetGrid';
import type { TimesheetEntryWithProject } from '@/src/lib/db/timesheets';
import { timesheetRowKey, type EditRow } from '@/src/lib/timesheet-edit';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { formatNumberExact, formatWeekday, formatWeekdayLongDayMonth } from '@/src/lib/format';

/** The local calendar day as `YYYY-MM-DD` (a storage key, never shown to a person). */
export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function weekStart(date: Date) {
  const start = startOfWeek(date, { weekStartsOn: 1 });
  return { date: start, key: dayKey(start) };
}

export function datesInWeek(start: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start);
    date.setDate(date.getDate() + i);
    return date;
  });
}

export function entriesToGridRows(
  entries: (Pick<TimesheetEntryWithProject, 'project_id' | 'work_order_id' | 'project' | 'work_order' | 'entry_date' | 'hours'> & { discipline_id?: string | null; discipline?: { name: string } | null })[],
  weekDates: Date[],
  unknownProject: string,
  options?: { groupByWorkOrder?: boolean; groupByAttribution?: boolean },
): TimesheetGridRow[] {
  const byWorkOrder = options?.groupByWorkOrder === true;
  const map = new Map<string, TimesheetGridRow>();
  const dateStrings = weekDates.map((date) => dayKey(date));
  for (const e of entries) {
    const key = options?.groupByAttribution ? timesheetRowKey(e.project_id, e.work_order_id, e.discipline_id)
      : byWorkOrder ? `${e.project_id}:${e.work_order_id ?? ''}` : `${e.project_id}`;
    let row = map.get(key);
    if (!row) {
      const workOrder = (byWorkOrder || options?.groupByAttribution) ? e.work_order : null;
      const workOrderLabel = workOrder
        ? [workOrder.wo_number, workOrder.title].filter(Boolean).join(' · ') || null
        : null;
      row = {
        id: key,
        projectId: `${e.project_id}`,
        ...(options?.groupByAttribution ? { workOrderId: e.work_order_id ?? null, disciplineId: e.discipline_id ?? null } : {}),
        project: e.project ? projectDisplayName(e.project) : unknownProject,
        projectLegalName: e.project?.name,
        code: e.project?.code ?? null,
        ...(workOrderLabel ? { workOrderLabel } : {}),
        ...(workOrder?.wo_number ? { workOrderNumber: workOrder.wo_number } : {}),
        ...(workOrder?.title ? { workOrderTitle: workOrder.title } : {}),
        ...(options?.groupByAttribution && e.discipline?.name ? { disciplineLabel: e.discipline.name } : {}),
        hours: [0, 0, 0, 0, 0, 0, 0],
      };
      map.set(key, row);
    }
    const dayIdx = dateStrings.indexOf(e.entry_date);
    if (dayIdx >= 0) row.hours[dayIdx] += e.hours;
  }
  return Array.from(map.values()).sort(
    (a, b) => a.project.localeCompare(b.project) || (a.workOrderLabel ?? '').localeCompare(b.workOrderLabel ?? ''),
  );
}

export function gridDaysForWeek(weekDates: Date[]): TimesheetDay[] {
  return weekDates.map((d) => {
    const dow = d.getDay();
    return { label: formatWeekday(d), dateNum: String(d.getDate()), weekend: dow === 0 || dow === 6, longLabel: formatWeekdayLongDayMonth(d) };
  });
}

export interface CopyLastWeekPlan {
  /** The current buffer with last week's missing rows appended (added rows in display-name order). */
  rows: EditRow[];
  /** How many rows the copy would add — 0 means there is nothing new to copy. */
  addedCount: number;
}

const rowKey = (projectId: string, workOrderId: string | null | undefined, disciplineId: string | null | undefined) =>
  JSON.stringify([projectId, workOrderId ?? null, disciplineId ?? null]);

/**
 * Plan a copy by project, work order and discipline. Existing keys stay untouched; missing keys
 * retain their hours, note and attribution in the edit buffer for the user to review before save.
 */
export function planCopyLastWeekRows(
  sourceEntries: TimesheetEntryWithProject[],
  sourceDates: string[],
  currentRows: EditRow[],
  unknownProject: string,
): CopyLastWeekPlan {
  const groups = new Map<
    string,
    { projectId: string; workOrderId: string | null; disciplineId: string | null; project: string; code: string | null; hours: number[]; note: string }
  >();
  for (const e of sourceEntries) {
    const key = rowKey(e.project_id, e.work_order_id, e.discipline_id);
    let g = groups.get(key);
    if (!g) {
      g = {
        projectId: e.project_id,
        workOrderId: e.work_order_id ?? null,
        disciplineId: e.discipline_id ?? null,
        project: e.project ? projectDisplayName(e.project) : unknownProject,
        code: e.project?.code ?? null,
        hours: [0, 0, 0, 0, 0, 0, 0],
        note: '',
      };
      groups.set(key, g);
    }
    // Defensive per-day sum (mirrors entriesToGridRows — well-formed sheets hold one entry per
    // (project, work order, discipline, date) cell, but the merge never assumes it).
    const dayIdx = sourceDates.indexOf(e.entry_date);
    if (dayIdx >= 0) g.hours[dayIdx] += e.hours;
    // Row note = first non-empty cell note.
    if (g.note === '' && (e.notes ?? '') !== '') g.note = e.notes as string;
  }
  const present = new Set(currentRows.map((r) => rowKey(r.project_id, r.attribution?.workOrderId, r.attribution?.disciplineId)));
  const additions: EditRow[] = [...groups.entries()]
    .filter(([id]) => !present.has(id))
    .sort(([, a], [, b]) => a.project.localeCompare(b.project))
    .map(([, g]) => ({
      project_id: g.projectId,
      originalEntries: [],
      project: g.project,
      code: g.code,
      // Zero days stay blank; non-zero values render as clean input text (2dp rounds away any
      // defensive-sum float dust like 8.100000000000001).
      hours: g.hours.map((v) => (v === 0 ? '' : formatNumberExact(Math.round(v * 100) / 100))),
      note: g.note,
      attribution: { workOrderId: g.workOrderId, disciplineId: g.disciplineId },
    }));
  return { rows: [...currentRows, ...additions], addedCount: additions.length };
}

export type WeekSaveState = 'reconciling' | 'saving' | 'invalid' | 'failed' | 'unsaved' | 'saved' | 'idle';

/**
 * The ONE status the week shows (#2559). `failed`/`saved` mean "this very edit buffer" failed or
 * just saved (the caller compares buffer identity), so a later edit or another week falls back to
 * the derived states. `saved` outranks `unsaved` only for a just-saved buffer, which stays dirty
 * against the server until the week refetch lands.
 */
export function weekSaveState(s: {
  reconciling: boolean; saving: boolean; invalid: boolean; failed: boolean;
  saved: boolean; dirty: boolean; hasEntries: boolean;
}): WeekSaveState {
  if (s.reconciling) return 'reconciling';
  if (s.saving) return 'saving';
  if (s.invalid) return 'invalid';
  if (s.failed) return 'failed';
  if (s.saved) return 'saved';
  if (s.dirty) return 'unsaved';
  return s.hasEntries ? 'saved' : 'idle';
}
