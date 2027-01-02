import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertSaved, toAppError } from '@/src/lib/appError';
import { fetchAllPages } from '@/src/lib/pagedRead';

/**
 * Labour cost setup (#2670, migration 1250). Data access only. The switch, classes and rates are written by Admin and
 * Finance; RLS and the RPCs are the authority (ADR-0016). `org_id` is never sent (default + stamp trigger, ADR-0017).
 * Money is exact text (scale two) end to end; a rate is never a float on the wire.
 */
export type RateBasis = 'hourly' | 'daily' | 'monthly';
/** `class`: a rate for a labour class; it prices the approved attendance of people holding that class (1720). */
export type RateSubject = 'person' | 'role' | 'class';

export interface LabourClass { id: string; code: string; name: string; archivedAt: string | null }
export interface LabourRate {
  id: string; subjectKind: RateSubject; personId: string | null; workerId: string | null; roleKey: string | null;
  classId: string; basis: RateBasis; amount: string; overtimeMultiplier: string; dayHours: string; monthHours: string;
  effectiveFrom: string; effectiveTo: string | null;
}
export interface LabourRateInput {
  /** A person is named by the people register (`workerId`), or by the login (`personId`) when the register does not hold them. */
  subjectKind: RateSubject; personId?: string | null; workerId?: string | null; roleKey?: string | null; classId: string; basis: RateBasis;
  amount: string; overtimeMultiplier: string; dayHours: string; monthHours: string; effectiveFrom: string; effectiveTo?: string | null;
}

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
/** Client-side hints only; the database re-checks every rule. */
export function validateRateInput(i: LabourRateInput): string | null {
  if (!i.classId) return 'class';
  if (i.subjectKind === 'person' ? !i.personId && !i.workerId : i.subjectKind === 'role' ? !i.roleKey : false) return 'subject';
  if (!AMOUNT.test(i.amount.trim()) || Number(i.amount) <= 0) return 'amount';
  const mult = Number(i.overtimeMultiplier);
  if (!Number.isFinite(mult) || mult < 1 || mult > 5) return 'multiplier';
  const day = Number(i.dayHours);
  if (!Number.isFinite(day) || day < 1 || day > 24) return 'dayHours';
  const month = Number(i.monthHours);
  if (!Number.isFinite(month) || month < 1 || month > 744) return 'monthHours';
  if (!i.effectiveFrom) return 'from';
  if (i.effectiveTo && i.effectiveTo < i.effectiveFrom) return 'dates';
  return null;
}

export async function getLabourCostEnabled(): Promise<boolean> {
  const { data, error } = await supabase.from('labour_cost_settings').select('enabled').maybeSingle();
  if (error) throw toAppError(error);
  return data?.enabled === true;
}

export type LabourChange =
  | { kind: 'create'; code: string; name: string }
  | { kind: 'switch'; before: boolean; enabled: boolean }
  | { kind: 'rename'; before: LabourClass; name: string }
  | { kind: 'archive'; before: LabourClass; archived: boolean };

export async function applyLabourChangeIfCurrent(change: LabourChange): Promise<void> {
  if (change.kind === 'create') {
    const { error } = await supabase.rpc('create_labour_class_if_absent', {
      p_code: change.code.trim(), p_name: change.name.trim(),
    });
    if (error) throw toAppError(error);
    return;
  }
  if (change.kind === 'switch') {
    const { error } = await supabase.rpc('set_labour_cost_enabled_if_current', {
      p_expected: change.before, p_enabled: change.enabled,
    });
    if (error) throw toAppError(error);
    return;
  }
  const { id, name, archivedAt } = change.before;
  const observed = { p_id: id, p_expected_name: name, p_expected_archived_at: archivedAt };
  const { error } = change.kind === 'rename'
    ? await supabase.rpc('rename_labour_class_if_current', { ...observed, p_name: change.name.trim() })
    : await supabase.rpc('set_labour_class_archived_if_current', { ...observed, p_archived: change.archived });
  if (error) throw toAppError(error);
}

export async function setLabourCostEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('save_labour_cost_settings', { p_enabled: enabled });
  if (error) throw toAppError(error);
}

export async function listLabourClasses(): Promise<LabourClass[]> {
  const data = await fetchAllPages((from, to) => supabase.from('labour_cost_classes').select('id, code, name, archived_at').order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
  return data.map((r) => ({ id: r.id, code: r.code, name: r.name, archivedAt: r.archived_at }));
}

export async function renameLabourClass(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 60) throw new AppError('validation', 'validation');
  const { data, error } = await supabase.from('labour_cost_classes').update({ name: trimmed }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertSaved(data);
}

export async function addLabourClass(code: string, name: string): Promise<void> {
  const { error } = await supabase.from('labour_cost_classes').insert({ code: code.trim(), name: name.trim() });
  if (error) throw toAppError(error);
}

export async function setLabourClassArchived(id: string, archived: boolean): Promise<void> {
  const { data, error } = await supabase.from('labour_cost_classes').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertSaved(data);
}

/** Live (not archived) class and role rates; Admin, Finance and Executive read them (RLS), anyone else gets none. One person's rates come from `getLabourPersonRates`. */
export async function listLabourRates(): Promise<LabourRate[]> {
  const rows = await fetchAllPages((from, to) => supabase.from('labour_cost_rates')
    .select('id, subject_kind, person_id, role_key, class_id, basis, amount::text, overtime_multiplier::text, day_hours::text, month_hours::text, effective_from, effective_to')
    .neq('subject_kind', 'person').is('archived_at', null).order('effective_from', { ascending: false }).order('id').range(from, to));
  return rows.map((r) => ({
    // `subject_kind` and `basis` are text columns whose domain the database CHECK owns; the generated type
    // says `string`, so narrow here rather than leave the mapping unchecked.
    id: r.id, subjectKind: r.subject_kind as RateSubject, personId: r.person_id, workerId: null, roleKey: r.role_key,
    classId: r.class_id, basis: r.basis as RateBasis, amount: String(r.amount), overtimeMultiplier: String(r.overtime_multiplier),
    dayHours: String(r.day_hours), monthHours: String(r.month_hours), effectiveFrom: r.effective_from, effectiveTo: r.effective_to,
  }));
}

export async function saveLabourRate(i: LabourRateInput): Promise<string> {
  const problem = validateRateInput(i);
  if (problem) throw new AppError(problem, 'validation');
  const { data, error } = await supabase.rpc('save_labour_cost_rate', {
    p: rateValues(i),
  });
  if (error) throw toAppError(error);
  return String(data);
}

export async function endLabourRate(id: string, endDate: string): Promise<void> {
  const { error } = await supabase.rpc('end_labour_cost_rate', { p_id: id, p_end: endDate });
  if (error) throw toAppError(error);
}

export async function archiveLabourRate(id: string): Promise<void> {
  const { error } = await supabase.rpc('archive_labour_cost_rate', { p_id: id });
  if (error) throw toAppError(error);
}

// ── labour class assignments (1720): the class a person in the people register holds from a date ─────────────
export interface LabourClassAssignment {
  id: string; workerId: string; workerName: string | null; /** A vendor's worker: no rate and no labour cost. */ vendor: boolean; classId: string; effectiveFrom: string; effectiveTo: string | null;
}
export interface LabourClassAssignmentInput { workerId: string; classId: string; effectiveFrom: string; effectiveTo?: string | null }
export interface PersonWithoutLogin { id: string; name: string; code: string }

/** Client-side hints only; `save_labour_class_assignment` re-checks every rule. */
export function validateAssignmentInput(i: LabourClassAssignmentInput): string | null {
  if (!i.workerId) return 'person';
  if (!i.classId) return 'class';
  if (!i.effectiveFrom) return 'from';
  if (i.effectiveTo && i.effectiveTo < i.effectiveFrom) return 'dates';
  return null;
}

/** Live assignments, newest start first; Admin, Finance and Executive read them (RLS), anyone else gets none. */
export async function listLabourClassAssignments(): Promise<LabourClassAssignment[]> {
  const rows = await fetchAllPages((from, to) => supabase.from('labour_class_assignments')
    .select('id, worker_id, class_id, effective_from, effective_to, worker:people!labour_class_assignments_worker_id_fkey(name, kind)')
    .is('archived_at', null).order('effective_from', { ascending: false }).order('id', { ascending: true }).range(from, to));
  return rows.map((r) => ({
    id: r.id, workerId: r.worker_id, workerName: r.worker?.name ?? null, vendor: r.worker?.kind === 'vendor', classId: r.class_id,
    effectiveFrom: r.effective_from, effectiveTo: r.effective_to,
  }));
}

/** Live own people in the register with no login: the people whose approved attendance is costed by class. A vendor's worker has no labour cost. */
export async function listPeopleWithoutLogin(): Promise<PersonWithoutLogin[]> {
  const rows = await fetchAllPages((from, to) => supabase.from('people').select('id, name, code')
    .eq('kind', 'own').is('profile_id', null).is('archived_at', null).order('name', { ascending: true }).order('id', { ascending: true }).range(from, to));
  return rows.map((r) => ({ id: r.id, name: r.name, code: r.code }));
}

export async function saveLabourClassAssignment(i: LabourClassAssignmentInput): Promise<string> {
  const problem = validateAssignmentInput(i);
  if (problem) throw new AppError(problem, 'validation');
  const { data, error } = await supabase.rpc('save_labour_class_assignment', {
    p: assignmentValues(i),
  });
  if (error) throw toAppError(error);
  return String(data);
}

export async function endLabourClassAssignment(id: string, endDate: string): Promise<void> {
  const { error } = await supabase.rpc('end_labour_class_assignment', { p_id: id, p_end: endDate });
  if (error) throw toAppError(error);
}

export async function archiveLabourClassAssignment(id: string): Promise<void> {
  const { error } = await supabase.rpc('archive_labour_class_assignment', { p_id: id });
  if (error) throw toAppError(error);
}

type IntervalAction<Row, Input> = { observed: Row[] } & (
  | { action: 'save'; input: Input }
  | { action: 'end'; row: Row; endDate: string }
  | { action: 'archive'; row: Row }
);
export type LabourIntervalChange =
  | ({ kind: 'rate' } & IntervalAction<LabourRate, LabourRateInput>)
  | ({ kind: 'assignment' } & IntervalAction<LabourClassAssignment, LabourClassAssignmentInput>);

function overlaps(row: LabourClassAssignmentInput | LabourRateInput, target: LabourClassAssignmentInput | LabourRateInput, end?: string) {
  const until = target.effectiveTo && end && end > target.effectiveTo ? end : target.effectiveTo;
  return (!until || row.effectiveFrom <= until) && (!row.effectiveTo || row.effectiveTo >= target.effectiveFrom);
}

function rateValues(i: LabourRateInput) {
  return {
    subject_kind: i.subjectKind, person_id: i.subjectKind === 'person' ? i.personId : null, role_key: i.subjectKind === 'role' ? i.roleKey : null,
    class_id: i.classId, basis: i.basis, amount: i.amount.trim(), overtime_multiplier: i.overtimeMultiplier, day_hours: i.dayHours,
    month_hours: i.monthHours, effective_from: i.effectiveFrom, effective_to: i.effectiveTo || null,
  };
}
function assignmentValues(i: LabourClassAssignmentInput) {
  return { worker_id: i.workerId, class_id: i.classId, effective_from: i.effectiveFrom, effective_to: i.effectiveTo || null };
}
const observedRate = (r: LabourRate) => ({ ...rateValues(r), id: r.id, person_id: r.personId, worker_id: r.workerId, role_key: r.roleKey });
const observedAssignment = (r: LabourClassAssignment) => ({ ...assignmentValues(r), id: r.id });

/** Compare the interval set seen when the form opened. Never replace a stale observation with a later read. */
export async function applyLabourInterval(change: LabourIntervalChange): Promise<void> {
  const end = change.action === 'end' ? change.endDate : undefined;
  if (change.kind === 'rate') {
    const target = change.action === 'save' ? change.input : change.row;
    const intervals = change.observed.filter(r => r.subjectKind === target.subjectKind &&
      (target.subjectKind === 'person' ? true : // the caller observed one person's rates; the register and the login may each hold some
        target.subjectKind === 'role' ? r.roleKey === target.roleKey : r.classId === target.classId) &&
      overlaps(r, target, end)).map(observedRate);
    if (change.action === 'save') {
      const problem = validateRateInput(change.input);
      if (problem) throw new AppError(problem, 'validation');
      const { error } = await supabase.rpc('save_labour_rate_if_current', { p: rateValues(change.input), p_expected: intervals });
      if (error) throw toAppError(error);
      return;
    }
    const args = { p_expected: observedRate(change.row), p_expected_intervals: intervals };
    const { error } = change.action === 'end'
      ? await supabase.rpc('end_labour_rate_if_current', { ...args, p_end: change.endDate })
      : await supabase.rpc('archive_labour_rate_if_current', args);
    if (error) throw toAppError(error);
    return;
  }
  const target = change.action === 'save' ? change.input : change.row;
  const intervals = change.observed.filter(r => r.workerId === target.workerId && overlaps(r, target, end)).map(observedAssignment);
  if (change.action === 'save') {
    const problem = validateAssignmentInput(change.input);
    if (problem) throw new AppError(problem, 'validation');
    const { error } = await supabase.rpc('save_labour_assignment_if_current', { p: assignmentValues(change.input), p_expected: intervals });
    if (error) throw toAppError(error);
    return;
  }
  const args = { p_expected: observedAssignment(change.row), p_expected_intervals: intervals };
  const { error } = change.action === 'end'
    ? await supabase.rpc('end_labour_assignment_if_current', { ...args, p_end: change.endDate })
    : await supabase.rpc('archive_labour_assignment_if_current', args);
  if (error) throw toAppError(error);
}

// ── own rate for every person: one list of people with the rate of today, and one person's rates ─────────────
export type RateSource = 'own' | 'role' | 'class';
export interface LabourRatePerson {
  /** Null for a login that the people register does not hold. */
  workerId: string | null; profileId: string | null; name: string; code: string | null; hasLogin: boolean; active: boolean;
  /** The class held today, else the class of the rate of today. */
  classId: string | null;
  /** Names the state of this person's own rates; a save sends it back, so a change by somebody else is noticed. */
  version: string;
  rate: { id: string; source: RateSource; amount: string; basis: RateBasis; classId: string; roleKey: string | null; effectiveFrom: string } | null;
  unpricedHours: string; unpricedFrom: string | null; unpricedTo: string | null;
  /** The day before the first priced hours that follow: a rate for the open hours may not reach further. */
  unpricedUntil: string | null;
}
export interface LabourRatePeople { asOf: string; unpricedPeople: number; unpricedHours: string; people: LabourRatePerson[] }
export interface LabourPersonRate extends LabourRate { source: RateSource; pricedHours: string; pricedUntil: string | null }
export interface LabourRateEvent { at: string; actor: string | null; kind: string; effectiveFrom: string | null; effectiveTo: string | null }
export interface LabourPersonRates { person: LabourRatePerson & { email: string | null }; rates: LabourPersonRate[]; changes: LabourRateEvent[] }
export type LabourPersonKey = Pick<LabourRatePerson, 'workerId' | 'profileId'>;

interface PersonJson {
  worker_id: string | null; profile_id: string | null; name: string; code: string | null; has_login: boolean; active: boolean; class_id: string | null; version: string;
  rate: { id: string; source: RateSource; amount: string; basis: RateBasis; class_id: string; role_key: string | null; effective_from: string } | null;
  unpriced_hours: string; unpriced_from: string | null; unpriced_to: string | null; unpriced_until: string | null;
}
interface PeopleJson { as_of: string; unpriced_people: number; unpriced_hours: string; people: PersonJson[] }
interface PersonRatesJson {
  person: PersonJson & { email: string | null };
  rates: { id: string; source: RateSource; subject_kind: RateSubject; worker_id: string | null; person_id: string | null; role_key: string | null; class_id: string; basis: RateBasis;
    amount: string; overtime_multiplier: string; day_hours: string; month_hours: string; effective_from: string; effective_to: string | null; priced_hours: string; priced_until: string | null }[];
  changes: { at: string; actor: string | null; kind: string; effective_from: string | null; effective_to: string | null }[];
}

const toPerson = (p: PersonJson): LabourRatePerson => ({
  workerId: p.worker_id, profileId: p.profile_id, name: p.name, code: p.code, hasLogin: p.has_login, active: p.active, classId: p.class_id ?? p.rate?.class_id ?? null, version: p.version,
  rate: p.rate && { id: p.rate.id, source: p.rate.source, amount: p.rate.amount, basis: p.rate.basis, classId: p.rate.class_id, roleKey: p.rate.role_key, effectiveFrom: p.rate.effective_from },
  unpricedHours: p.unpriced_hours, unpricedFrom: p.unpriced_from, unpricedTo: p.unpriced_to, unpricedUntil: p.unpriced_until,
});

/** The generated types do not describe the JSON these functions answer with, so the shape is named here. */
async function answerOf<T>(call: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw toAppError(error);
  return data as T;
}

/** Everyone PMO can price, with the rate that applies today and the approved hours that have none. */
export async function getLabourRatePeople(): Promise<LabourRatePeople> {
  const d = await answerOf<PeopleJson>(supabase.rpc('labour_rate_people'));
  return { asOf: d.as_of, unpricedPeople: d.unpriced_people, unpricedHours: d.unpriced_hours, people: d.people.map(toPerson) };
}

/** One person's rates with the hours each one priced, and who changed them (never an amount). */
export async function getLabourPersonRates(key: LabourPersonKey): Promise<LabourPersonRates> {
  const d = await answerOf<PersonRatesJson>(supabase.rpc('labour_person_rates', { p_worker: key.workerId as string, p_profile: (key.workerId ? null : key.profileId) as string }));
  return {
    person: { ...toPerson(d.person), email: d.person.email },
    rates: d.rates.map((r) => ({
      id: r.id, source: r.source, subjectKind: r.subject_kind, workerId: r.worker_id, personId: r.person_id, roleKey: r.role_key, classId: r.class_id, basis: r.basis, amount: r.amount,
      overtimeMultiplier: r.overtime_multiplier, dayHours: r.day_hours, monthHours: r.month_hours, effectiveFrom: r.effective_from, effectiveTo: r.effective_to,
      pricedHours: r.priced_hours, pricedUntil: r.priced_until,
    })),
    changes: d.changes.map((c) => ({ at: c.at, actor: c.actor, kind: c.kind, effectiveFrom: c.effective_from, effectiveTo: c.effective_to })),
  };
}

/** Saves one person's own rate. `version` is the one that was on screen; `rateId` edits that rate instead of adding one. */
export async function saveLabourPersonRate(i: LabourRateInput, version: string, rateId?: string): Promise<void> {
  const problem = validateRateInput(i);
  if (problem) throw new AppError(problem, 'validation');
  const { subject_kind: _kind, role_key: _role, person_id: _person, ...values } = rateValues(i);
  await answerOf(supabase.rpc('save_labour_person_rate', {
    p: { ...values, ...(i.workerId ? { worker_id: i.workerId } : { person_id: i.personId }), ...(rateId ? { rate_id: rateId } : {}) }, p_version: version,
  }));
}
