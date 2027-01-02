import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import type { TablesInsert } from '@/src/lib/supabase/database.types';

/**
 * Crews, the people in them and which crews serve a work order (#2528, migration 0988).
 *
 * The database owns every rule: one live code per crew, one crew per person per day, one work order per crew per
 * day, same-organisation references and archive-only-when-unused. This module only carries the request; a refusal
 * keeps its Postgres code (`23505` duplicate, `23P01` overlap, `23514` rule, `42501` not allowed) so
 * `classifyMutationError` and `crewErrorKey` can name it. org_id is never sent: RLS and triggers stamp it.
 */

export type CrewKind = 'own' | 'vendor';

export interface CrewRow {
  id: string;
  code: string;
  name: string;
  kind: CrewKind;
  discipline_id: string | null;
  field_controller_id: string | null;
  vendor_company_id: string | null;
  archived_at: string | null;
}

export interface CrewStandardRoleRow {
  id: string;
  crew_id: string;
  name: string;
  headcount: number;
  sort_order: number;
}

export interface CrewWorkerRow {
  id: string;
  display_name: string;
  archived_at: string | null;
}

export interface CrewMemberRow {
  id: string;
  crew_id: string;
  worker_id: string;
  standard_role_id: string | null;
  valid_from: string;
  valid_to: string | null;
  version: number;
}

export interface WorkOrderCrewRow {
  id: string;
  work_order_id: string;
  crew_id: string;
  valid_from: string;
  valid_to: string | null;
  version: number;
}

export interface RosterMember {
  worker_id: string;
  display_name: string;
  standard_role_id: string | null;
  /** Off rotation that day (FR-CRW-010): the tick screen defaults them to off rotation. */
  off_rotation?: boolean;
  /** Recorded on the day as following this crew without a loan; `from_crew_name` is where they are placed. */
  followed?: boolean;
  from_crew_name?: string | null;
  /** The person told the crew leader they are not coming in that day (1631); the roster shows it, it is not attendance. */
  reported_absent?: { reason: 'sick' | 'other'; note: string | null };
}

export interface RosterRole {
  standard_role_id: string;
  name: string;
  headcount: number;
  placed: number;
  shortfall: number;
}

/** One crew rostered on a work order on a date, as `work_order_roster` returns it (FR-CRW-007). */
export interface RosterCrew {
  crew_id: string;
  crew_code: string;
  crew_name: string;
  field_controller_id: string | null;
  members: RosterMember[];
  roles: RosterRole[];
  shortfall: number;
}

export interface WorkOrderOption {
  id: string;
  wo_number: string | null;
  title: string;
  project_id: string;
  status: string;
}

export interface CrewInput {
  code: string;
  name: string;
  kind: CrewKind;
  discipline_id: string | null;
  field_controller_id: string | null;
  vendor_company_id: string | null;
}

export interface StandardRoleInput {
  name: string;
  headcount: number;
}

export interface CrewWorkerInput {
  kind: CrewKind;
  display_name: string;
  id_reference: string | null;
  profile_id: string | null;
  vendor_company_id: string | null;
}

export interface PlacementInput {
  crew_id: string;
  worker_id: string;
  standard_role_id: string | null;
  valid_from: string;
  valid_to: string | null;
}

export interface RosterInput {
  work_order_id: string;
  crew_id: string;
  valid_from: string;
  valid_to: string | null;
}

/** The Postgres code a stale correction gets: someone changed the row since it was read. */
export const STALE_VERSION_CODE = 'PMO_STALE';

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

function fail(error: { message: string; code?: string } | null): void {
  if (error) throw toAppError(error);
}

/** Live crews by code. */
export async function listCrews(): Promise<CrewRow[]> {
  const rows = await fetchAllRowsByKeyset<CrewRow>(async (afterId, limit) => {
    let q = supabase
      .from('crews')
      .select('id, code, name, kind, discipline_id, field_controller_id, vendor_company_id, archived_at')
      .is('archived_at', null)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit) as Page<CrewRow>;
  });
  return rows.sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
}

/** Create the crew and all standard roles in one transaction. */
export async function createCrew(input: CrewInput, roles: StandardRoleInput[]): Promise<CrewRow> {
  const { data, error } = await supabase.rpc('create_crew_with_roles', {
    p_crew: { ...input }, p_roles: roles.map((role) => ({ ...role })),
  });
  fail(error);
  return data as CrewRow;
}

export async function updateCrew(id: string, patch: Partial<CrewInput> & { archived_at?: string | null }): Promise<void> {
  const { data, error } = await supabase.from('crews').update(patch).eq('id', id).select('id');
  fail(error);
  if (!data?.length) throw new AppError('You cannot change this crew.', '42501');
}

export async function listStandardRoles(crewId: string): Promise<CrewStandardRoleRow[]> {
  const rows = await fetchAllRowsByKeyset<CrewStandardRoleRow>(async (afterId, limit) => {
    let q = supabase
      .from('crew_standard_roles')
      .select('id, crew_id, name, headcount, sort_order')
      .eq('crew_id', crewId)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

/** The people whose recorded manager is this user: the roster rows they may mark themselves (OD-R1125-1). RLS lets a manager read their reports. */
export async function listManagedPeopleIds(managerId: string): Promise<string[]> {
  const rows = await fetchAllRowsByKeyset<{ id: string }>(async (afterId, limit) => {
    let q = supabase.from('people').select('id').eq('manager_id', managerId).is('archived_at', null).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit) as Page<{ id: string }>;
  });
  return rows.map((r) => r.id);
}

/** Live people by name. */
export async function listCrewWorkers(): Promise<CrewWorkerRow[]> {
  const rows = await fetchAllRowsByKeyset<CrewWorkerRow>(async (afterId, limit) => {
    let q = supabase
      .from('people_directory')
      .select('id, display_name:name, archived_at')
      .is('archived_at', null)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit) as Page<CrewWorkerRow>;
  });
  return rows.sort((a, b) => a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id));
}

export interface CrewWorkerRef { id: string; name: string; code: string }

/** Live people with their code, so an import can name a person by code or by name (#2551). */
export async function listCrewWorkerRefs(): Promise<CrewWorkerRef[]> {
  return fetchAllRowsByKeyset<CrewWorkerRef>(async (afterId, limit) => {
    let q = supabase.from('people_directory').select('id, name, code').is('archived_at', null).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit) as Page<CrewWorkerRef>;
  });
}

/** Every standard role of every live crew of the organisation (#2551: the members import names a role per crew). */
export async function listAllStandardRoles(): Promise<Pick<CrewStandardRoleRow, 'id' | 'crew_id' | 'name'>[]> {
  return fetchAllRowsByKeyset(async (afterId, limit) => {
    let q = supabase.from('crew_standard_roles').select('id, crew_id, name').order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
}

/** Every placement, for the members import's already-there check (#2551). */
export async function listAllCrewMembers(): Promise<Pick<CrewMemberRow, 'id' | 'crew_id' | 'worker_id' | 'valid_from' | 'valid_to'>[]> {
  return fetchAllRowsByKeyset(async (afterId, limit) => {
    let q = supabase.from('crew_members').select('id, crew_id, worker_id, valid_from, valid_to').order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
}

const ID_CHUNK = 200;

/** The placements in force on one day (the same rows `listAllCrewMembers` returns, narrowed in the database). */
export async function listCrewPlacementsOn(date: string): Promise<Pick<CrewMemberRow, 'id' | 'crew_id' | 'worker_id' | 'valid_from' | 'valid_to'>[]> {
  if (!ISO_DAY.test(date)) throw new AppError('Invalid date', 'INVALID_DATE');
  return fetchAllRowsByKeyset(async (afterId, limit) => {
    let q = supabase.from('crew_members').select('id, crew_id, worker_id, valid_from, valid_to')
      .lte('valid_from', date).or(`valid_to.is.null,valid_to.gte.${date}`).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
}

/** One crew inside a date range: the people placed on the first day, and the first work order it serves in the range. */
export interface CrewAvailabilityRow {
  people: number;
  /** null = free on every day of the range. `name` is null when the reader may not see the work order. */
  busy: { name: string | null; until: string | null } | null;
}
/** By crew id. A crew with no entry has no people and no work order. */
export type CrewAvailability = Record<string, CrewAvailabilityRow>;

/** Head count and free or busy for EVERY crew (#3857): two paged reads in parallel, never one per crew. `to` null = no end. */
export async function listCrewAvailability(from: string, to: string | null): Promise<CrewAvailability> {
  if (!ISO_DAY.test(from) || (to !== null && !ISO_DAY.test(to))) throw new AppError('Invalid date', 'INVALID_DATE');
  const [members, rostered] = await Promise.all([
    listCrewPlacementsOn(from),
    fetchAllRowsByKeyset(async (afterId, limit) => {
      let q = supabase.from('work_order_crews')
        .select('id, crew_id, valid_from, valid_to, work_order:work_orders!work_order_crews_work_order_id_fkey(wo_number, title)')
        .or(`valid_to.is.null,valid_to.gte.${from}`).order('id', { ascending: true });
      if (to !== null) q = q.lte('valid_from', to);
      if (afterId !== null) q = q.gt('id', afterId);
      return q.limit(limit);
    }),
  ]);
  const out: CrewAvailability = {};
  const row = (crewId: string) => (out[crewId] ??= { people: 0, busy: null });
  // On a day a person moves between crews both placements are in force; the newer one wins the day (1035).
  const crewOf = new Map<string, { crew_id: string; valid_from: string }>();
  for (const m of members) {
    const seen = crewOf.get(m.worker_id);
    if (!seen || seen.valid_from < m.valid_from) crewOf.set(m.worker_id, m);
  }
  for (const m of crewOf.values()) row(m.crew_id).people += 1;
  for (const p of [...rostered].sort((a, b) => a.valid_from.localeCompare(b.valid_from))) {
    row(p.crew_id).busy ??= { name: p.work_order ? p.work_order.wo_number ?? p.work_order.title : null, until: p.valid_to };
  }
  return out;
}

/** The named live people only (same row shape and order as `listCrewWorkers`), read in small chunks. */
export async function listCrewWorkersByIds(ids: readonly string[]): Promise<CrewWorkerRow[]> {
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += ID_CHUNK) chunks.push(unique.slice(i, i + ID_CHUNK));
  const pages = await Promise.all(chunks.map(async (chunk) => {
    const { data, error } = await supabase.from('people_directory').select('id, display_name:name, archived_at')
      .in('id', chunk).is('archived_at', null).order('id', { ascending: true }).limit(ID_CHUNK); // bounded: the ids of a chunk are at most ID_CHUNK and the directory has one row per id
    fail(error);
    return (data ?? []) as CrewWorkerRow[];
  }));
  return pages.flat().sort((a, b) => a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id));
}

export async function createCrewWorker(input: CrewWorkerInput): Promise<CrewWorkerRow> {
  const { display_name, ...person } = input;
  // `people.code` (P-0001, …) is assigned by the database's people_assign_code trigger (migration 1042), which
  // introspection cannot see, so the generated Insert type requires a column the client must never send.
  const row = { ...person, name: display_name } satisfies Omit<TablesInsert<'people'>, 'code'>;
  const { data, error } = await supabase.from('people').insert(row as TablesInsert<'people'>).select('id, display_name:name, archived_at').single();
  fail(error);
  return data as CrewWorkerRow;
}

/** Create a workforce person and place them in a crew atomically. */
export async function placeNewCrewWorker(person: CrewWorkerInput, placement: Omit<PlacementInput, 'worker_id'>): Promise<void> {
  const { display_name, ...fields } = person;
  const { error } = await supabase.rpc('place_new_crew_worker', {
    p_person: { ...fields, name: display_name }, p_placement: { ...placement },
  });
  fail(error);
}

/** A crew's placements, newest first. */
export async function listCrewMembers(crewId: string): Promise<CrewMemberRow[]> {
  const rows = await fetchAllRowsByKeyset<CrewMemberRow>(async (afterId, limit) => {
    let q = supabase
      .from('crew_members')
      .select('id, crew_id, worker_id, standard_role_id, valid_from, valid_to, version')
      .eq('crew_id', crewId)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.sort((a, b) => b.valid_from.localeCompare(a.valid_from) || a.id.localeCompare(b.id));
}

export async function placeCrewMember(input: PlacementInput): Promise<void> {
  const { error } = await supabase.from('crew_members').insert(input);
  fail(error);
}

/**
 * Correct a placement (FR-CRW-005). The write names the version it read; if someone changed the row since, nothing
 * is written and this throws `STALE_VERSION_CODE`.
 */
export async function correctCrewMember(
  id: string, version: number, patch: Pick<PlacementInput, 'valid_from' | 'valid_to' | 'standard_role_id'>,
): Promise<void> {
  const { data, error } = await supabase.from('crew_members').update(patch).eq('id', id).eq('version', version).select('id');
  fail(error);
  if (!data || data.length === 0) throw new AppError('This placement changed since you opened it.', STALE_VERSION_CODE);
}

/** Every work-order placement of one crew, newest first (the lend form checks the host crew is scheduled). */
export async function listCrewSchedule(crewId: string): Promise<WorkOrderCrewRow[]> {
  const rows = await fetchAllRowsByKeyset<WorkOrderCrewRow>(async (afterId, limit) => {
    let q = supabase
      .from('work_order_crews')
      .select('id, work_order_id, crew_id, valid_from, valid_to, version')
      .eq('crew_id', crewId)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.sort((a, b) => b.valid_from.localeCompare(a.valid_from) || a.id.localeCompare(b.id));
}

/** A work order's roster placements, newest first. */
export async function listWorkOrderCrews(workOrderId: string): Promise<WorkOrderCrewRow[]> {
  const rows = await fetchAllRowsByKeyset<WorkOrderCrewRow>(async (afterId, limit) => {
    let q = supabase
      .from('work_order_crews')
      .select('id, work_order_id, crew_id, valid_from, valid_to, version')
      .eq('work_order_id', workOrderId)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.sort((a, b) => b.valid_from.localeCompare(a.valid_from) || a.id.localeCompare(b.id));
}

export async function rosterCrew(input: RosterInput): Promise<void> {
  const { error } = await supabase.from('work_order_crews').insert(input);
  fail(error);
}

/** Place the crew and, when `endOpen`, end its open-ended placement on another work order the day before, in one call (#3101). */
export async function rosterCrewReplacing(input: RosterInput, endOpen: boolean): Promise<void> {
  const { error } = await supabase.rpc('roster_crew_replacing', {
    p_work_order: input.work_order_id, p_crew: input.crew_id, p_from: input.valid_from,
    p_to: nullableArg(input.valid_to), p_end_open: endOpen,
  });
  fail(error);
}

export async function correctRoster(id: string, version: number, patch: Pick<RosterInput, 'valid_from' | 'valid_to'>): Promise<void> {
  const { data, error } = await supabase.from('work_order_crews').update(patch).eq('id', id).eq('version', version).select('id');
  fail(error);
  if (!data || data.length === 0) throw new AppError('This roster placement changed since you opened it.', STALE_VERSION_CODE);
}

/** Who serves a work order on a date, with role shortfall (FR-CRW-007). */
export async function getWorkOrderRoster(workOrderId: string, date: string): Promise<RosterCrew[]> {
  const { data, error } = await supabase.rpc('work_order_roster', { p_work_order_id: workOrderId, p_date: date });
  fail(error);
  return ((data ?? []) as unknown as RosterCrew[]).map((c) => ({
    ...c,
    members: Array.isArray(c.members) ? c.members : [],
    roles: Array.isArray(c.roles) ? c.roles : [],
    shortfall: Number(c.shortfall ?? 0),
  }));
}

/** The organisation's work orders that can take a roster (not cancelled), by number then title. */
export async function listOpenWorkOrders(): Promise<WorkOrderOption[]> {
  const rows = await fetchAllRowsByKeyset<WorkOrderOption>(async (afterId, limit) => {
    let q = supabase
      .from('work_orders')
      .select('id, wo_number, title, project_id, status')
      .neq('status', 'Cancelled')
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.sort((a, b) => (a.wo_number ?? a.title).localeCompare(b.wo_number ?? b.title) || a.id.localeCompare(b.id));
}
