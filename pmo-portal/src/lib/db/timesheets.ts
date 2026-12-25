import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import type { Tables } from '@/src/lib/supabase/database.types';
import type { DeletePrecondition, EntryUpsert } from '@/src/lib/timesheet-edit';

export type TimesheetRow = Tables<'timesheets'>;
export type TimesheetEntryRow = Tables<'timesheet_entries'>;

/** An entry row with its project name/code resolved in SQL (kills render-time .find()). */
export type TimesheetEntryWithProject = TimesheetEntryRow & {
  project: { name: string; short_name?: string | null; code: string | null } | null;
  /** Only where the read joins it (the approval queue). */
  work_order?: { wo_number: string | null; title: string | null } | null;
  discipline?: { name: string } | null;
};

/** A timesheet header with its entries (each carrying the joined project) resolved in one query. */
export type TimesheetWithEntries = TimesheetRow & {
  entries: TimesheetEntryWithProject[];
  rejecter: { full_name: string } | null;
};

/** 1124d-rolescreens (FR-HTR-002): filter inputs for the read-only HR Officer timesheet review list. */
export interface TimesheetReviewFilters {
  personId?: string;
  projectId?: string;
  from?: string;
  to?: string;
}

/** A timesheet row with its owner profile and project-joined entries for the read-only review list. */
export type TimesheetForReview = TimesheetRow & {
  owner: { id: string; full_name: string } | null;
  entries: Array<
    Pick<TimesheetEntryRow, 'id' | 'project_id' | 'work_order_id' | 'entry_date' | 'hours'> & Partial<TimesheetEntryRow> & {
      project: { id: string; name: string; short_name?: string | null; code: string | null } | null;
      work_order?: { wo_number: string | null; title: string | null } | null;
      discipline?: { name: string } | null;
    }
  >;
};

const SELECT = '*, entries:timesheet_entries(*, project:projects(name,short_name,code), work_order:work_orders(wo_number,title), discipline:cost_disciplines(name)), rejecter:profiles!timesheets_rejected_by_fkey(full_name)';
const SELECT_FOR_REVIEW =
  '*, owner:profiles!timesheets_user_id_fkey(id,full_name), entries:timesheet_entries(id,project_id,work_order_id,discipline_id,entry_date,hours, project:projects(id,name,short_name,code), work_order:work_orders(wo_number,title), discipline:cost_disciplines(name))';

function shiftIsoDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * List timesheets + entries across the caller's organisation for read-only review (HR Officer / Admin).
 * `org_id` is NEVER sent — RLS (`timesheets_select` + `timesheet_entries_select`, migration 2042) scopes rows.
 */
export async function listTimesheetsForReview(
  filters: TimesheetReviewFilters = {},
): Promise<TimesheetForReview[]> {
  const data = await fetchAllRowsByKeyset<TimesheetForReview>(async (afterId, limit) => {
    // A separate empty inner embed filters parent sheets without trimming their full week entries.
    const select = filters.projectId ? SELECT_FOR_REVIEW + ', review_match:timesheet_entries!inner()' : SELECT_FOR_REVIEW;
    let q = supabase.from('timesheets').select(select);
    if (filters.projectId) q = q.eq('review_match.project_id', filters.projectId);
    if (filters.personId) q = q.eq('user_id', filters.personId);
    if (filters.from) q = q.gte('week_start_date', shiftIsoDays(filters.from, -6));
    if (filters.to) q = q.lte('week_start_date', filters.to);
    q = q.order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    const res = await q.limit(limit);
    return { data: res.data as unknown as TimesheetForReview[] | null, error: res.error };
  });

  const normalised = data
    .map((sheet) => ({
      ...sheet,
      rejection_reason: sheet.rejection_reason ?? null,
      rejected_by: sheet.rejected_by ?? null,
      rejected_at: sheet.rejected_at ?? null,
      entries: sheet.entries.map((e) => ({ ...e, hours: Number(e.hours) })),
    }))
    .filter((sheet) => {
      const weekEnd = shiftIsoDays(sheet.week_start_date, 6);
      if (filters.from && weekEnd < filters.from) return false;
      if (filters.to && sheet.week_start_date > filters.to) return false;
      if (filters.projectId && !sheet.entries.some((e) => e.project_id === filters.projectId)) return false;
      return true;
    });

  normalised.sort(
    (a, b) =>
      b.week_start_date.localeCompare(a.week_start_date) ||
      (a.owner?.full_name ?? '').localeCompare(b.owner?.full_name ?? '') ||
      a.id.localeCompare(b.id),
  );
  return normalised;
}

/** One page of the review list, with the figures the page shows around it. */
export interface TimesheetReviewPage {
  /** Sheets that match the filters and the search. */
  total: number;
  /** Every sheet the reader may see. */
  all: number;
  /** Everyone with a sheet, for the person filter. */
  people: Array<{ id: string; full_name: string | null }>;
  rows: TimesheetForReview[];
}
export type TimesheetReviewPageInput = TimesheetReviewFilters & {
  search?: string;
  page?: number;
  pageSize?: number;
  /** Read this one sheet and ignore the filters: a shared link to a week the page does not hold. */
  sheetId?: string;
};

/** One page of the review list, filtered, searched and counted by the database. Newest week first. */
export async function listTimesheetReviewPage(input: TimesheetReviewPageInput): Promise<TimesheetReviewPage> {
  const { data, error } = await supabase.rpc('timesheet_review_page', {
    p_from: input.from || undefined,
    p_to: input.to || undefined,
    p_project: input.projectId || undefined,
    p_person: input.personId || undefined,
    p_search: input.search || undefined,
    p_page: input.page ?? 1,
    p_size: input.pageSize ?? 25,
    p_sheet: input.sheetId || undefined,
  });
  if (error) throw toAppError(error);
  const page = data as unknown as TimesheetReviewPage | null;
  if (!page || !Array.isArray(page.rows)) throw new AppError('The timesheet review list was not readable');
  return page;
}

/**
 * List the given user's timesheets + entries for the caller's org. org_id is NEVER sent — RLS
 * (timesheets_select) scopes rows; passing the signed-in user's own id keeps it to own rows even
 * for manager roles (FR-DAL-TS-001). On error it throws.
 */
export async function listTimesheets(
  userId: string,
  opts: { fromWeek?: string; toWeek?: string } = {},
  client: typeof supabase = supabase,
): Promise<TimesheetWithEntries[]> {
  // Scan every sheet within the caller-owned date range; bounds are applied on the server.
  const data = await fetchAllRowsByKeyset<TimesheetWithEntries>(async (afterId, limit) => {
    let q = client.from('timesheets').select(SELECT).eq('user_id', userId).order('id', { ascending: true });
    if (opts.fromWeek) q = q.gte('week_start_date', opts.fromWeek);
    if (opts.toWeek) q = q.lte('week_start_date', opts.toWeek);
    if (afterId !== null) q = q.gt('id', afterId);
    const res = await q.limit(limit);
    return { data: res.data as unknown as TimesheetWithEntries[] | null, error: res.error };
  });
  data.sort((a, b) => b.week_start_date.localeCompare(a.week_start_date) || a.id.localeCompare(b.id));
  // Normalise hours to number at the data boundary so callers never need Number() casts.
  return data.map(sheet => ({
    ...sheet,
    rejection_reason: sheet.rejection_reason ?? null,
    rejected_by: sheet.rejected_by ?? null,
    rejected_at: sheet.rejected_at ?? null,
    entries: sheet.entries.map(e => ({ ...e, hours: Number(e.hours) })),
  }));
}

// ---------------------------------------------------------------------------
// Write path — entry editing (timesheet-entry spec FR-TSE-017; ADR-0015).
// security-invoker posture: NO org_id / user_id-as-authority is ever sent. RLS
// (timesheets_insert + the hardened timesheet_entries_write WITH CHECK) is the
// sole authority for whose Draft sheet an entry may land on. Each fn throws a
// TimesheetWriteError preserving the PostgREST/PG error.code (mirrors
// procurementLifecycle.ts) so the hook/UI can classify the toast.
// ---------------------------------------------------------------------------

/** Shape of a PostgREST error (only the fields we surface). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
}

/**
 * Carries the verbatim PostgREST message AND the Postgres error `code`
 * (e.g. `42501` RLS-rejected, `23505` unique-violation) so the UI can classify
 * the failure. Extends Error, so `err instanceof Error` / `.message` keep working.
 */
export class TimesheetWriteError extends AppError {
  constructor(message: string, code?: string, details?: string) {
    super(message, code, details);
    this.name = 'TimesheetWriteError';
  }
}

/** Throws a TimesheetWriteError preserving the database refusal. */
function throwWrite(error: PostgrestErrorLike): never {
  const { message, code, details } = toAppError(error);
  throw new TimesheetWriteError(message, code, details);
}

/**
 * Inserts a Draft timesheet for (self, weekStartDate) and returns the new row. org_id is NEVER
 * sent — the column default + the `timesheets_insert` WITH CHECK (user_id = auth.uid()) are the
 * authority. `userId` (the signed-in user) is supplied by the hook from useAuth (FR-TSE-011/017).
 */
export async function createDraftTimesheet(
  weekStartDate: string,
  userId: string,
): Promise<TimesheetRow> {
  const { data, error } = await supabase
    .from('timesheets')
    .insert({ user_id: userId, week_start_date: weekStartDate, status: 'Draft' })
    .select()
    .single();
  if (error) throwWrite(error);
  return data as TimesheetRow;
}

/** Validate the entry day without guessing the sheet's stored week start. */
function validateEntryDay(entryDate: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) throw new AppError('Invalid entry date.', '22023');
  const date = new Date(`${entryDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== entryDate) throw new AppError('Invalid entry date.', '22023');
}

function weekUpsert(entry: EntryUpsert) {
  const { id, is_new, original_work_order_id, original_discipline_id, original_hours, original_notes,
    project_id, entry_date, hours, notes, work_order_id, discipline_id } = entry;
  if (id && !is_new && (original_work_order_id === undefined || original_discipline_id === undefined ||
      original_hours === undefined || original_notes === undefined)) {
    throw new AppError('Reload the week before changing this entry.', '40001');
  }
  return {
    project_id, entry_date, hours, notes,
    ...(id && !is_new ? { id, original_work_order_id: original_work_order_id ?? null,
      original_discipline_id: original_discipline_id ?? null, original_hours, original_notes: original_notes ?? null }
      : { is_new: true, ...(id ? { id } : {}) }),
    work_order_id: work_order_id ?? null,
    discipline_id: discipline_id ?? null,
  };
}

/** Atomic multi-sheet writes through the same owner, Draft and preimage checks as week save. */
export async function upsertTimesheetEntries(entries: EntryUpsert[]): Promise<void> {
  if (entries.length === 0) return;
  const groups = new Map<string, { timesheet_id: string; upserts: ReturnType<typeof weekUpsert>[] }>();
  for (const entry of entries) {
    if (!entry.timesheet_id) throw new AppError('A timesheet is required.', '22023');
    validateEntryDay(entry.entry_date);
    const key = entry.timesheet_id;
    let group = groups.get(key);
    if (!group) {
      group = { timesheet_id: entry.timesheet_id, upserts: [] };
      groups.set(key, group);
    }
    group.upserts.push(weekUpsert(entry));
  }
  const { data, error } = await supabase.rpc('save_timesheet_entries_batch', { p_groups: [...groups.values()] });
  if (error) throwWrite(error);
  if (data !== entries.length) throw new AppError('The timesheet entries were not all saved. Reload the week.', '42501');
}

export type TimesheetEntryDelete = DeletePrecondition & { timesheet_id: string; week_start_date: string };

/** Delete using the caller's observed preimage; an id alone cannot protect concurrent edits. */
export async function deleteTimesheetEntry(input: string | TimesheetEntryDelete): Promise<void> {
  if (typeof input === 'string') throw new AppError('Reload the week before deleting this entry.', '40001');
  const { timesheet_id, week_start_date, ...preimage } = input;
  validateEntryDay(preimage.entry_date);
  validateEntryDay(week_start_date);
  await saveTimesheetWeek(timesheet_id, week_start_date, [], [preimage.id], [preimage]);
}

/**
 * Atomic week save (reliability harden #1): create-draft-if-absent + upsert changed cells +
 * delete zeroed cells in ONE transaction via the save_timesheet_week security-definer RPC, so a
 * mid-op failure can never leave a partial commit. Returns the resolved timesheet id. org_id is
 * NEVER sent — the RPC re-asserts ownership/tenancy/Draft (mirrors the entries_write RLS).
 */
export async function saveTimesheetWeek(
  timesheetId: string | null,
  weekStartDate: string,
  upserts: EntryUpsert[],
  deleteIds: string[],
  deletePreconditions: DeletePrecondition[] = [],
): Promise<string> {
  const { data, error } = (await supabase.rpc('save_timesheet_week', {
    // Runtime-legal explicit NULL (resolve-or-create flow); typegen cannot express a nullable required arg.
    p_timesheet_id: timesheetId as string,
    p_week_start_date: weekStartDate,
    // Send explicit identity and preimage values so the RPC can reject stale edits and deletes.
    p_upserts: [...upserts.map(weekUpsert), ...deletePreconditions.map((cell) => ({ ...cell, delete: true }))],
    p_delete_ids: deleteIds,
  })) as unknown as { data: string | null; error: PostgrestErrorLike | null };
  if (error) throwWrite(error);
  return data as string;
}
