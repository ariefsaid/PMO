import type { TFunction } from 'i18next';
// timesheet-edit.ts — framework-free pure helpers for the editable timesheet grid.
// Parsing / validation / live totals / save-diff (spec §3.2-§3.5, FR-TSE-012/013/014).
// Unit-proven without rendering; re-used by memoized selectors (no inline .reduce in JSX).

/** One editable project-row: 7 raw input strings (blank allowed) + a row-level note. */
export type RowAttribution = { workOrderId: string | null; disciplineId: string | null };
export interface PersistedCell {
  id: string; entry_date: string; hours: number; notes: string | null;
  work_order_id: string | null; discipline_id: string | null;
}
export const timesheetRowKey = (project: string, workOrder: string | null | undefined, discipline: string | null | undefined) =>
  JSON.stringify([project, workOrder ?? null, discipline ?? null]);
export const editRowId = (row: EditRow) => row.id ?? timesheetRowKey(row.project_id, row.attribution?.workOrderId, row.attribution?.disciplineId);
export const hasDuplicateRowKeys = (rows: EditRow[]) => {
  const keys = rows.map(r => timesheetRowKey(r.project_id, r.attribution?.workOrderId, r.attribution?.disciplineId));
  return new Set(keys).size !== keys.length;
};

export interface EditRow {
  id?: string;
  originalEntries?: PersistedCell[];
  newCellIds?: Record<string, string>;
  project_id: string;
  project: string;
  code: string | null;
  hours: string[]; // 7 raw input strings, Monday-first; blank allowed
  note: string;
  /** #2517: the row's work order and discipline, applied to every line of the row. Absent = not edited here. */
  attribution?: { workOrderId: string | null; disciplineId: string | null };
  originalAttribution?: { workOrderId: string | null; disciplineId: string | null };
}

/** An entry-write payload for the (timesheet_id, project_id, entry_date) upsert key. org_id NOT sent. */
export interface EntryUpsert {
  id?: string;
  is_new?: boolean;
  original_hours?: number;
  original_notes?: string | null;
  original_work_order_id?: string | null;
  original_discipline_id?: string | null;
  timesheet_id: string;
  project_id: string;
  entry_date: string;
  hours: number;
  notes: string | null;
  /** #2517: present only when the row carries an attribution (save_timesheet_week 0952 §3c). */
  work_order_id?: string | null;
  discipline_id?: string | null;
}

/** Live totals derived from edited (unsaved) grid state. */
export interface GridTotals {
  perRow: number[];
  perDay: number[]; // length 7, Monday-first
  weekly: number;
}

export interface DeletePrecondition {
  id: string; project_id: string; entry_date: string;
  original_work_order_id: string | null; original_discipline_id: string | null;
  original_hours: number; original_notes: string | null;
}

/** The save-diff: entries to upsert + server entry ids to delete. */
export interface EntryDiff {
  upserts: EntryUpsert[];
  deletes: string[]; // server entry ids of zeroed/cleared cells
  deletePreconditions?: DeletePrecondition[];
}

/**
 * Parses one hour-cell. Blank (or whitespace) ⇒ 0. Returns { value, valid }; valid mirrors the DB
 * CHECK (numeric AND 0 ≤ h ≤ 24). Non-numeric (e.g. "8h"), negative, or > 24 ⇒ valid: false.
 * (AC-TSE-009/010/011, FR-TSE-014.)
 */
export function parseHourCell(raw: string): { value: number; valid: boolean } {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: 0, valid: true };
  // Number('') is 0 and Number('8h') is NaN; reject anything non-finite.
  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value)) return { value: NaN, valid: false };
  const valid = value >= 0 && value <= 24;
  return { value, valid };
}

/** True iff every cell in every row parses valid (blank=0). Gates Save (FR-TSE-014). */
export function gridIsValid(rows: EditRow[]): boolean {
  return rows.every(r => r.hours.every(cell => parseHourCell(cell).valid));
}

/** A cell's numeric contribution to totals: a parseable value, else 0 (invalid cells contribute 0). */
function cellValue(raw: string): number {
  const { value, valid } = parseHourCell(raw);
  return valid ? value : 0;
}

/** Live per-row, per-day (length 7), and weekly totals from edited blank=0 state (FR-TSE-013). */
export function computeTotals(rows: EditRow[]): GridTotals {
  const perDay = [0, 0, 0, 0, 0, 0, 0];
  const perRow = rows.map(r => {
    let rowTotal = 0;
    for (let day = 0; day < 7; day++) {
      const v = cellValue(r.hours[day] ?? '');
      rowTotal += v;
      perDay[day] += v;
    }
    return rowTotal;
  });
  const weekly = perDay.reduce((sum, v) => sum + v, 0);
  return { perRow, perDay, weekly };
}

/**
 * Maps a save's change count → the toast args `[title, sub, kind]` (spreads straight into
 * `toast(...)`). A no-op Save (0 changes) reports an honest info "Nothing to save — no changes"
 * rather than a fake "0 changes saved" success (AC-IXD-TS-003, OD-UX-1: routine writes get a
 * QUIET, truthful confirmation). A real save reports "N change(s) saved" with correct pluralization.
 */
export function saveToastForChangeCount(
  changeCount: number,
  t: TFunction,
): [title: string, sub: string, kind: 'info' | 'success'] {
  if (changeCount === 0) {
    return [t('timesheets:saveToast.none', 'Nothing to save'), t('timesheets:saveToast.noneDetail', 'No changes since the last save'), 'info'];
  }
  return [
    t('timesheets:saveToast.saved', 'Timesheet saved'),
    t('timesheets:saveToast.count', { count: changeCount, defaultValue_one: '{{count}} change saved', defaultValue_other: '{{count}} changes saved' }),
    'success',
  ];
}

/**
 * Diffs edited rows vs the last-fetched server entries → upserts (insert/update) + delete ids
 * (FR-TSE-012, §3.2). Per (project_id, entry_date) cell:
 *   - hours > 0 and (no server entry OR hours changed OR the row note differs from the
 *     persisted note) → upsert;
 *   - hours 0/blank and a server entry exists → delete that entry's id;
 *   - unchanged (same hours AND same note) → omitted.
 * The row note is written on every upsert of that row (OQ-4 row-level note); empty note ⇒ null.
 * A note attaches to the row's non-zero entries: a row with no non-zero hours persists NO entry
 * for the note alone (absence==zero — we never fabricate a 0-hour row just to store a note).
 * No org_id is ever produced — RLS scopes by auth_org_id().
 */
export function diffEntries(
  rows: EditRow[],
  weekDates: string[],
  serverEntries: {
    id: string; project_id: string; entry_date: string; hours: number; notes?: string | null;
    work_order_id?: string | null; discipline_id?: string | null;
  }[],
  timesheetId: string,
): EntryDiff {
  const serverByCell = new Map(serverEntries.map(e => [
    JSON.stringify([e.project_id, e.work_order_id ?? null, e.discipline_id ?? null, e.entry_date]), e,
  ]));
  const upserts: EntryUpsert[] = [];
  const deletes: string[] = [];
  const deletePreconditions: DeletePrecondition[] = [];
  for (const r of rows) {
    const notes = r.note.trim() === '' ? null : r.note;
    const attribution = r.attribution ?? { workOrderId: null, disciplineId: null };
    const original = r.originalAttribution ?? attribution;
    for (let day = 0; day < 7; day++) {
      const entryDate = weekDates[day];
      const existing = r.originalEntries
        ? r.originalEntries.find(e => e.entry_date === entryDate)
        : serverByCell.get(JSON.stringify([r.project_id, original.workOrderId, original.disciplineId, entryDate]));
      const { value } = parseHourCell(r.hours[day] ?? '');
      if (value > 0) {
        if (!existing || existing.hours !== value || (existing.notes ?? null) !== notes ||
            (existing.work_order_id ?? null) !== attribution.workOrderId ||
            (existing.discipline_id ?? null) !== attribution.disciplineId) {
          upserts.push({
            timesheet_id: timesheetId, project_id: r.project_id, entry_date: entryDate, hours: value, notes,
            work_order_id: attribution.workOrderId, discipline_id: attribution.disciplineId,
            ...(existing ? { id: existing.id, original_work_order_id: existing.work_order_id ?? null,
              original_discipline_id: existing.discipline_id ?? null, original_hours: existing.hours,
              original_notes: existing.notes ?? null } : r.newCellIds?.[entryDate] ? { id: r.newCellIds[entryDate], is_new: true } : {}),
          });
        }
      } else if (existing) {
        deletes.push(existing.id);
        deletePreconditions.push({ id: existing.id, project_id: r.project_id, entry_date: entryDate,
          original_work_order_id: existing.work_order_id ?? null, original_discipline_id: existing.discipline_id ?? null,
          original_hours: existing.hours, original_notes: existing.notes ?? null });
      }
    }
  }
  return { upserts, deletes, deletePreconditions };
}

/** Advance only the saved baseline; keep any edits made while the request was in flight. */
export function rebaseSavedRows(current: EditRow[], saved: EditRow[], diff: EntryDiff): EditRow[] {
  return current.map((row) => {
    const prior = saved.find((item) => editRowId(item) === editRowId(row));
    if (!prior) return row;
    const attribution = prior.attribution ?? { workOrderId: null, disciplineId: null };
    const matchingWrites = diff.upserts.filter((entry) => entry.project_id === prior.project_id &&
      (entry.work_order_id ?? null) === attribution.workOrderId && (entry.discipline_id ?? null) === attribution.disciplineId);
    const cells = (prior.originalEntries ?? []).filter((cell) => !diff.deletes.includes(cell.id)).map((cell) => {
      const write = matchingWrites.find((entry) => entry.id === cell.id);
      return write ? { id: cell.id, entry_date: write.entry_date, hours: write.hours, notes: write.notes,
        work_order_id: write.work_order_id ?? null, discipline_id: write.discipline_id ?? null } : cell;
    });
    for (const write of matchingWrites) {
      if (write.id && !cells.some((cell) => cell.id === write.id)) cells.push({ id: write.id, entry_date: write.entry_date,
        hours: write.hours, notes: write.notes, work_order_id: write.work_order_id ?? null, discipline_id: write.discipline_id ?? null });
    }
    const newCellIds = { ...row.newCellIds };
    for (const cell of prior.originalEntries ?? []) {
      if (diff.deletes.includes(cell.id)) newCellIds[cell.entry_date] = crypto.randomUUID();
    }
    return { ...row, originalEntries: cells, originalAttribution: attribution, newCellIds };
  });
}
