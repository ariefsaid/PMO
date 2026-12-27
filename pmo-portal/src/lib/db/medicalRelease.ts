import { likeAny } from '@/src/lib/postgrestLike';
import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import type { Database } from '@/src/lib/supabase/database.types';
import { nullableArg } from './nullableArg';
import { toAppError } from '@/src/lib/appError';

/**
 * Medical release (migrations 1750-1752). The people team opens a release for a person and a date; the person's direct
 * manager approves or defers it; until then the database refuses to roster the person. Every write is an RPC and the
 * database owns the rules. A release carries a decision and a short note, never medical content. org_id is never sent.
 */
const fail = (error: { message: string; code?: string } | null): void => {
  if (error) throw toAppError(error);
};

export type ReleaseStatus = 'Pending' | 'Approved' | 'Deferred';
export type ReleaseState = 'pending' | 'deferred';

export interface MedicalReleaseRow {
  id: string;
  person_id: string;
  person_name: string;
  release_date: string;
  status: ReleaseStatus;
  note: string | null;
  decided_at: string | null;
  decision_note: string | null;
  can_decide: boolean;
  /** The release is the viewer's own (never withdrawn by them). */
  own: boolean;
  /** The decider fixed at opening is still an active member (an Admin reassigns only one who has left). */
  decider_active: boolean;
}
/** A person the people team may open a release for: name plus the staff code and job title the directory already shows. No contact or medical column. */
export interface ReleasePerson { id: string; name: string; code: string | null; job_title: string | null }

export const RELEASE_PEOPLE_PAGE_SIZE = 25;

export async function listMedicalReleases(): Promise<MedicalReleaseRow[]> {
  // The function sorts by state, release date and id, so its own order pages the read.
  return toMedicalReleaseRows(await fetchAllPages((from, to) => supabase.rpc('medical_releases_visible').range(from, to)));
}

type MedicalVisibleRow = Database['public']['Functions']['medical_releases_visible']['Returns'][number];
/** The rows of `medical_releases_visible()` as the screen holds them (also what the Approvals inbox reads once for every kind). */
export function toMedicalReleaseRows(data: MedicalVisibleRow[]): MedicalReleaseRow[] {
  // `returns table` states no nullability: the note and the decision are genuinely absent until given.
  return data.map((r) => ({
    ...r,
    status: r.status as ReleaseStatus,
    note: r.note ?? null,
    decided_at: r.decided_at ?? null,
    decision_note: r.decision_note ?? null,
  }));
}

export async function canEnterMedicalRelease(): Promise<boolean> {
  const { data, error } = await supabase.rpc('medical_release_can_enter');
  fail(error);
  return data === true;
}

/**
 * One bounded, server-searched page of the people a release can be opened for (same active, unarchived scope as before).
 * Read only while the picker is open. Total order name then id, so an OFFSET page cannot repeat or skip a row; one extra row
 * tells `hasMore`. A read error throws and is never an empty page.
 */
export async function searchReleasePeople(input: { query: string; offset: number }): Promise<{ rows: ReleasePerson[]; hasMore: boolean }> {
  const term = input.query.trim();
  let q = supabase.from('people').select('id, name, code, job_title').is('archived_at', null);
  if (term) {
    const pattern = likeAny(term);
    q = q.or(`name.ilike.${pattern},code.ilike.${pattern}`);
  }
  const { data, error } = await q.order('name').order('id').range(input.offset, input.offset + RELEASE_PEOPLE_PAGE_SIZE);
  if (error) throw toAppError(error);
  const rows = (data ?? []) as ReleasePerson[];
  return { rows: rows.slice(0, RELEASE_PEOPLE_PAGE_SIZE), hasMore: rows.length > RELEASE_PEOPLE_PAGE_SIZE };
}

export async function createMedicalRelease(personId: string, date: string, note: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('medical_release_create', { p_person_id: personId, p_date: date, p_note: nullableArg(note) });
  fail(error);
  // The function returns the new release's id or raises; it never resolves null.
  return data as string;
}

/** An Admin or the people team withdraws a release that is not approved, with a reason (1934); the roster block lifts. */
export async function withdrawMedicalRelease(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('medical_release_withdraw', { p_id: id, p_reason: reason });
  fail(error);
}

/** An Admin moves a release to the person's current direct manager once the fixed decider has left (1934). */
export async function reassignMedicalRelease(id: string): Promise<void> {
  const { error } = await supabase.rpc('medical_release_reassign', { p_id: id });
  fail(error);
}

export async function decideMedicalRelease(id: string, decision: 'Approved' | 'Deferred', note: string | null): Promise<void> {
  const { error } = await supabase.rpc('medical_release_decide', { p_id: id, p_decision: decision, p_note: nullableArg(note) });
  fail(error);
}

/** People held from rostering on a date, with the state word only (pending or deferred). */
export async function listReleaseHolds(date: string): Promise<Map<string, ReleaseState>> {
  const data = await fetchAllPages((from, to) => supabase.rpc('medical_release_holds', { p_date: date }).order('person_id').range(from, to));
  return new Map(data.map((h) => [h.person_id, h.state === 'deferred' ? 'deferred' : 'pending'] as const));
}
