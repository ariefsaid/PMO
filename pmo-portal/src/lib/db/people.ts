import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPagesParallel } from '@/src/lib/pagedRead';
import { likeAny } from '@/src/lib/postgrestLike';
import type { HomeProjectImportAnswer, HomeProjectImportRow, HomeProjectRow } from '@/src/lib/dailyProfit/contract';
import type { TablesInsert, TablesUpdate } from '@/src/lib/supabase/database.types';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import { updateFromOpened } from './openedWrite';

/**
 * People register DAL (#2542 follow-up, migration 1008). The workforce register behind expiring documents: anyone who
 * holds a document, app user or not. org_id is NEVER sent (column default + trigger stamp it, ADR-0017); a blank code is
 * assigned by the database (P-0001, …). RLS and the column grants are the authority.
 */
export interface PersonListRow {
  id: string;
  code: string;
  name: string;
  job_title: string | null;
  profile_id: string | null;
  /** The person's direct manager (an app user); who is warned first when their documents expire. */
  manager_id: string | null;
  /** Set when the person has left; the row is then former staff (#2703). Never written by the register. */
  archived_at: string | null;
}
/** The register's staff-status view (#2703). `active` is the default and the pre-existing read. */
export type PeopleListStatus = 'active' | 'former' | 'all';
/** The editable fields (the 0970 + 1008 grants). `code` is omitted/blank on create to have the database assign it. */
export interface PersonInput {
  name: string;
  code?: string | null;
  job_title: string | null;
  profile_id: string | null;
  manager_id: string | null;
}

const COLUMNS = 'id, code, name, job_title, profile_id, manager_id, archived_at';
/** The register's projection (#3257): exactly the columns the list draws, never `select *`. */
export const PEOPLE_COLUMNS = COLUMNS;
/** One server page of the register. 50 is the established Odoo-directory / AdminUsers page size. */
export const PEOPLE_PAGE_SIZE = 50;
const table = () => supabase.from('people');
function fail(error: { message: string; code?: string }): never { throw toAppError(error); }
/** Quote a PostgREST filter VALUE (a code may hold a comma, period, parenthesis or a quote). */
function quote(value: string): string { return `"${value.replace(/[\\"]/g, '\\$&')}"`; }

/** Live people by default (#2703 keeps this read unchanged); `former` reads archived people only, `all` both.
 *  Ordered by code then id so the offset scan is total.
 *
 *  The WHOLE register, for the reads that need completeness: the people import matches rows by code against it,
 *  and the Users directory checks field-setup links. The register SCREEN reads a page instead (`listPeoplePage`),
 *  because rendering 3,220 people at once took minutes (#3257). */
export async function listPeople(status: PeopleListStatus = 'active'): Promise<PersonListRow[]> {
  return fetchAllPagesParallel<PersonListRow>((from, to, withCount) => {
    const page = table().select(COLUMNS, withCount ? { count: 'exact' } : undefined).order('code', { ascending: true }).order('id', { ascending: true });
    const scoped = status === 'former' ? page.not('archived_at', 'is', null) : status === 'all' ? page : page.is('archived_at', null);
    return scoped.range(from, to);
  });
}

/** One server page of the register, with the exact total over the WHOLE view (#3257). */
export interface PeoplePage {
  rows: PersonListRow[];
  /** The exact count of people matching the staff view and search, over the whole org — never the page length. */
  total: number;
}

/**
 * ONE server page of the People register (#3257), with the exact total, the staff-status view (#2703) and a
 * name/code search applied on the SERVER *before* the range (so a match on page 40 is found and counted).
 *
 * Ordering is TOTAL: `code`, then `id`. Person codes are unique among live people, but an OFFSET page over a
 * non-total order can repeat one person and skip another.
 *
 * org_id is NEVER sent — RLS (`people` policies) scopes the rows; a blank code is assigned by the database on
 * write. Throws an `AppError` (code preserved) on failure; a page error is never reported as an empty page.
 */
export async function listPeoplePage(input: {
  status?: PeopleListStatus;
  page: number;
  pageSize?: number;
  search?: string;
}): Promise<PeoplePage> {
  const pageSize = input.pageSize ?? PEOPLE_PAGE_SIZE;
  const from = Math.max(0, input.page - 1) * pageSize;
  const status = input.status ?? 'active';
  let query = table().select(COLUMNS, { count: 'exact' });
  if (status === 'former') query = query.not('archived_at', 'is', null);
  else if (status === 'active') query = query.is('archived_at', null);
  const term = input.search?.trim();
  if (term) {
    const pattern = likeAny(term);
    query = query.or(`name.ilike.${pattern},code.ilike.${pattern}`);
  }
  const { data, error, count } = await query
    .order('code', { ascending: true })
    .order('id', { ascending: true })
    .range(from, from + pageSize - 1);
  // A page past the last one is answered PGRST103: an empty page over the real total, so the pager corrects down.
  if (error?.code === 'PGRST103' && input.page > 1) return { rows: [], total: (await listPeoplePage({ ...input, page: 1 })).total };
  if (error) fail(error);
  // An absent exact count is the server failing to answer "how many people match". Converting it to `0`
  // would render a verified-looking empty register over a set that may hold thousands, so the read is
  // reported as unresolved — the page shows its error + retry instead.
  if (count === null || count === undefined) {
    throw new AppError('The people register total could not be resolved.', 'COUNT_UNRESOLVED');
  }
  return { rows: (data ?? []) as PersonListRow[], total: count };
}

/**
 * The register page that holds ONE person, in the SAME total order the register reads (`code`, then `id`) and
 * with no search applied — so a person just added (whose code sorts last, thousands of rows down) is SHOWN
 * rather than silently landing on a page the Admin never sees.
 *
 * Bounded: ONE `HEAD` count of the live people who sort before them. It never scans the register.
 * Throws when the count cannot be resolved: "we could not read it" must not be reported as page one.
 */
export async function findPersonPage(input: { id: string; code: string; pageSize?: number }): Promise<number> {
  const pageSize = input.pageSize ?? PEOPLE_PAGE_SIZE;
  const code = quote(input.code);
  const { count, error } = await table()
    .select('id', { count: 'exact', head: true })
    .is('archived_at', null)
    .or(`code.lt.${code},and(code.eq.${code},id.lt.${input.id})`);
  if (error) fail(error);
  if (count === null || count === undefined) {
    throw new AppError('The page holding the new person could not be resolved.', 'COUNT_UNRESOLVED');
  }
  return Math.floor(count / pageSize) + 1;
}

/** `job_title`, `profile_id` and `manager_id` are optional on create (the people import sends code, name, job title and manager). */
export async function createPerson(input: Omit<PersonInput, 'job_title' | 'profile_id' | 'manager_id'> & Partial<Pick<PersonInput, 'job_title' | 'profile_id' | 'manager_id'>>): Promise<PersonListRow> {
  const code = input.code?.trim();
  // The generated insert type requires `code`, but a blank one is assigned by the database trigger (1042), so an omitted code is sent as omitted.
  const row = { name: input.name.trim(), job_title: input.job_title ?? null, profile_id: input.profile_id ?? null, manager_id: input.manager_id ?? null, ...(code ? { code } : {}) } as TablesInsert<'people'>;
  const { data, error } = await table().insert(row).select(COLUMNS).single();
  if (error) fail(error);
  return data as PersonListRow;
}

export async function updatePerson(id: string, input: PersonInput & { code: string }, opened?: Partial<PersonInput>): Promise<void> {
  const next = { name: input.name.trim(), code: input.code.trim(), job_title: input.job_title, profile_id: input.profile_id, manager_id: input.manager_id };
  await updateFromOpened({
    id, next, opened, notFound: 'Person not found, or you may not change them.',
    write: (patch) => table().update(patch as TablesUpdate<'people'>),
    read: (columns, rowId) => supabase.from('people').select(columns).eq('id', rowId).maybeSingle(),
  });
}

/** The people import's update: sends only the fields given and non-blank, so a blank never clears a stored value.
 *  Never touches `code`, `profile_id` or `archived_at`. */
export async function updatePersonFields(id: string, input: { name?: string; job_title?: string; manager_id?: string }): Promise<void> {
  const fields: TablesUpdate<'people'> = {};
  if (input.manager_id) fields.manager_id = input.manager_id;
  const name = input.name?.trim();
  const jobTitle = input.job_title?.trim();
  if (name) fields.name = name;
  if (jobTitle) fields.job_title = jobTitle;
  const { data, error } = await table().update(fields).eq('id', id).select('id');
  if (error) fail(error);
  assertWriteLanded(data, 'Person not found, or you may not change them.');
}

/** Mark a person as having left on a day (1610 person_mark_left): they become former staff and leave every crew roster from
 *  that day, history kept. Admin only; the database refuses anyone else. */
export async function markPersonLeft(id: string, leftOn: string): Promise<void> {
  const { error } = await supabase.rpc('person_mark_left', { p_person_id: id, p_left_on: leftOn });
  if (error) fail(error);
}

// ── the home project of a person (3276, 3279): the project that pays on a working day without a field record ──
/** A jsonb answer that is a list whose rows all carry these fields. Anything else is a failed read, never an empty list. */
function listWith<T extends object>(data: unknown, ...keys: Array<keyof T & string>): T[] {
  const whole = (v: unknown): v is T[] => Array.isArray(v) && v.every((row: unknown) => typeof row === 'object' && row !== null && keys.every((key) => key in row));
  return whole(data) ? data : malformed();
}
const malformed = (): never => { throw new AppError('The answer of the server is not complete.', 'invalid-answer'); };
export interface PersonHomeProjectInput { personId: string; projectId: string | null; startsOn: string }
/** Newest start first. A reader without the right to this person gets no row. */
export async function listPersonHomeProjects(personId: string): Promise<HomeProjectRow[]> {
  const { data, error } = await supabase.rpc('get_people_home_projects', { p_worker: personId });
  if (error) fail(error);
  return listWith<HomeProjectRow>(data, 'id', 'projectId', 'projectName', 'startsOn', 'changedBy', 'changedAt');
}
/** A new move: the server refuses a start that is not after the latest row unless the project and start match a saved row. */
export async function savePersonHomeProject(input: PersonHomeProjectInput): Promise<void> {
  const { error } = await supabase.rpc('save_people_home_project', { p: { worker_id: input.personId, project_id: input.projectId, starts_on: input.startsOn } });
  if (error) fail(error);
}
/** Only a move that has not started yet. */
export async function cancelPersonHomeProject(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_people_home_project', { p_id: id });
  if (error) fail(error);
}
const importAnswers = (data: unknown) => listWith<HomeProjectImportAnswer>(data, 'index', 'case', 'reason', 'earlier_project', 'ends_on', 'first_allowed');
async function importHomeProjects(call: 'people_home_project_check' | 'people_home_project_apply', rows: HomeProjectImportRow[]): Promise<HomeProjectImportAnswer[]> {
  const { data, error } = await supabase.rpc(call, { p_rows: rows.map((row) => ({ ...row })) });
  if (error) fail(error);
  return importAnswers(data);
}
/** One answer for each row, in the order sent. Writes nothing. At most 500 rows. */
export const checkPeopleHomeProjects = (rows: HomeProjectImportRow[]) => importHomeProjects('people_home_project_check', rows);
/** Checks again and saves each new or changed row. A row that is already saved comes back as unchanged. */
export const applyPeopleHomeProjects = (rows: HomeProjectImportRow[]) => importHomeProjects('people_home_project_apply', rows);
/** With an `id` the given fields of that person change, and a blank never clears one. Without an `id` the person is added. */
export interface PersonImportRow { id?: string; code: string; name?: string; job_title?: string; manager_id?: string }
/** One import row with a home project: the person and the home project are saved together. A refused home project saves neither, and `id` is null. */
export async function savePersonImportRow(person: PersonImportRow, row: HomeProjectImportRow): Promise<{ id: string | null; home: HomeProjectImportAnswer }> {
  const { data, error } = await supabase.rpc('people_import_row_save', { p_person: { ...person }, p_row: { ...row } });
  if (error) fail(error);
  const [answer] = listWith<{ id: string | null; home: HomeProjectImportAnswer }>([data], 'id', 'home');
  return { id: answer.id, home: importAnswers([answer.home])[0] };
}
/** How many people no daily cost counts in a period. `listed`: this reader may open the rows. */
export async function peopleLeftOut(from: string, to: string): Promise<{ count: number; listed: boolean }> {
  const { data, error } = await supabase.rpc('daily_profit_left_out', { p: { from, to } });
  if (error) fail(error);
  const one = typeof data === 'object' && data !== null && !Array.isArray(data) ? data : malformed();
  const { peopleCount: count, peopleListed: listed } = one;
  return typeof count === 'number' && typeof listed === 'boolean' ? { count, listed } : malformed();
}
