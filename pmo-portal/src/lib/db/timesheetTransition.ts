import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import type { Tables } from '@/src/lib/supabase/database.types';
import type { TimesheetRow, TimesheetWithEntries } from './timesheets';

// ---------------------------------------------------------------------------
// Type contract (plan §1.6)
// ---------------------------------------------------------------------------

export type TimesheetStatus = TimesheetRow['status'];

/** Roles used by the approval authority predicate (mirrors transition_timesheet). */
export type TimesheetApprovalViewerRole = Tables<'profiles'>['role'];

/** A timesheet in the approval queue: joined to owner identity and manager. */
export type TimesheetAwaitingApproval = TimesheetWithEntries & {
  owner: { full_name: string; manager_id: string | null } | null;
};

// ---------------------------------------------------------------------------
// Transition map — ENFORCED by the security-definer RPC transition_timesheet
// (0180 body, map literal from 0161). The owning acceptance proof is pgTAP —
// supabase/tests/timesheet_transition_map.test.sql (AC-900, FR-TS-001).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Cosmetic action-gate helper (AC-901, FR-TS-004/005)
// The RPC is the real authority — this gates the UI affordances only.
// ---------------------------------------------------------------------------

/**
 * Returns the set of actions available to a user viewing a timesheet.
 * isOwner = caller is the timesheet's user_id owner.
 * isApprover = caller has manager/admin authority for this sheet (RPC decides authoritatively).
 */
export function timesheetActions(
  status: TimesheetStatus,
  isOwner: boolean,
  isApprover: boolean,
): { submit: boolean; approve: boolean; reject: boolean; reopen: boolean } {
  const submit = status === 'Draft' && isOwner;
  // SoD: owner can never approve/reject their own sheet (even if they are technically an approver)
  const approve = status === 'Submitted' && isApprover && !isOwner;
  const reject = status === 'Submitted' && isApprover && !isOwner;
  // Slice A (FR-TSC-020/021): an APPROVER (never the owner — SoD) may re-open an Approved sheet.
  // UX-only: the security-definer RPC re-derives authority AND the race-safe precondition (no live
  // ERP doc / no in-flight push) server-side. The owner is excluded even if they are an approver.
  const reopen = status === 'Approved' && isApprover && !isOwner;
  return { submit, approve, reject, reopen };
}

// ---------------------------------------------------------------------------
// DAL writes — thin RPC wrappers (AC-902, FR-TS-002/010)
// org_id is NEVER sent; the security-definer RPC re-asserts org from auth context.
// ---------------------------------------------------------------------------

/**
 * Transitions a timesheet to 'Submitted'. Throws and surfaces any RPC error.
 * org_id is NEVER sent (AC-902, FR-TS-009/010).
 */
export async function submitTimesheet(id: string): Promise<void> {
  const { error } = await supabase.rpc('transition_timesheet', {
    p_timesheet_id: id,
    p_to: 'Submitted',

  });
  if (error) throw toAppError(error);
}

/**
 * Transitions a timesheet to 'Approved'. Throws and surfaces any RPC error.
 * org_id is NEVER sent (AC-902, FR-TS-009/010).
 */
export async function approveTimesheet(id: string, notes?: string): Promise<void> {
  const { error } = await supabase.rpc('transition_timesheet', {
    p_timesheet_id: id,
    p_to: 'Approved',
    p_notes: notes,
  });
  if (error) throw toAppError(error);
}

/**
 * Transitions a timesheet to 'Rejected'. Throws and surfaces any RPC error.
 * org_id is NEVER sent (AC-902, FR-TS-009/010).
 */
export async function rejectTimesheet(id: string, notes?: string): Promise<void> {
  const { error } = await supabase.rpc('transition_timesheet', {
    p_timesheet_id: id,
    p_to: 'Rejected',
    // Regenerated RPC arg types encode optionals as `string | undefined` — omit, never null.
    p_notes: notes,
  });
  if (error) throw toAppError(error);
}

/**
 * Reopens a Rejected timesheet back to Draft (AC-W3-B1; the RPC's Rejected→Draft map edge).
 * Single-click routine reversible step — no confirm dialog (OD-UX-1).
 * org_id is NEVER sent (AC-902, FR-TS-009/010).
 */
export async function reopenTimesheet(id: string): Promise<void> {
  const { error } = await supabase.rpc('transition_timesheet', {
    p_timesheet_id: id,
    p_to: 'Draft',
  });
  if (error) throw toAppError(error);
}

/**
 * Slice A (AC-TSC-R12, FR-TSC-060 — Luna FU-1a round-12 SHOULD-FIX 1) — the product's route out of a
 * post-submit ERP unknown. A thin wrapper over the Admin-only, reason-required, audited
 * `attest_timesheet_no_erp_document` RPC (migrations 0157 §5 / 0159): the Admin certifies "ERPNext
 * holds no Timesheet for this week", which clears the unknown-outcome witness AND releases the `held`
 * mirror to `failed`, so the re-open is admitted. It touches NO external system.
 *
 * org_id is NEVER sent — the security-definer RPC re-asserts org + Admin + active membership from auth
 * context (`can('manage','pushHold')` is the UX gate at the call-site; the RPC is the authority,
 * ADR-0016). A refusal (42501 not-authorized / P0001 nothing-to-attest) is surfaced to the caller.
 */
export async function attestTimesheetNoErpDocument(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('attest_timesheet_no_erp_document', {
    p_timesheet_id: id,
    p_reason: reason,
  });
  if (error) throw toAppError(error);
}

// ---------------------------------------------------------------------------
// DAL read — timesheets awaiting approval (AC-903, FR-TS-011)
// ---------------------------------------------------------------------------

function canDecideTimesheet(sheet: TimesheetAwaitingApproval, selfId: string, role: TimesheetApprovalViewerRole | null): boolean {
  return sheet.user_id !== selfId && sheet.owner !== null && (
    sheet.owner.manager_id === selfId || role === 'Admin' ||
    (role === 'Executive' && sheet.owner.manager_id === null)
  );
}

const AWAITING_SELECT =
  '*, owner:profiles!timesheets_user_id_fkey!inner(full_name,manager_id), entries:timesheet_entries(*, project:projects(name,short_name,code), work_order:work_orders(wo_number,title))';

/**
 * Returns Submitted timesheets visible to the caller (via RLS) excluding their own (SoD).
 * selfId is the signed-in user's id (supplied by the hook, asserted by neq; RLS is the real scope).
 * org_id is NEVER sent — RLS scopes via auth_org_id() (AC-903, FR-TS-011).
 */
export async function listTimesheetsAwaitingApproval(
  selfId: string,
  viewerRole: TimesheetApprovalViewerRole | null,
): Promise<TimesheetAwaitingApproval[]> {
  // Complete keyset scan: the manager/role filter is applied server-side (inner owner embed), and the
  // scan is unbounded by db-max-rows so no eligible sheet is hidden behind a capped first response.
  const data = await fetchAllRowsByKeyset<TimesheetAwaitingApproval>(async (afterId, limit) => {
    let query = supabase
      .from('timesheets')
      .select(AWAITING_SELECT)
      .eq('status', 'Submitted')
      .neq('user_id', selfId)
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    if (viewerRole === 'Executive') query = query.or(`manager_id.eq.${selfId},manager_id.is.null`, { referencedTable: 'owner' });
    else if (viewerRole !== 'Admin') query = query.eq('owner.manager_id', selfId);
    const res = await query.limit(limit);
    return { data: res.data as unknown as TimesheetAwaitingApproval[] | null, error: res.error };
  });
  return finishAwaitingApproval(data, selfId, viewerRole);
}

/**
 * What the manager queue does with the rows it read: newest week first, only the sheets the viewer may decide, hours as numbers.
 * Shared with the Approvals inbox (`approvals_inbox()`), which reads the same rows in one request.
 */
export function finishAwaitingApproval(
  data: TimesheetAwaitingApproval[],
  selfId: string,
  viewerRole: TimesheetApprovalViewerRole | null,
): TimesheetAwaitingApproval[] {
  data.sort((a, b) => b.week_start_date.localeCompare(a.week_start_date) || a.id.localeCompare(b.id));
  // Mirror the RPC's approve authority locally so the queue never advertises an action the server
  // will reject. A missing owner join fails closed rather than being treated as a null manager.
  const approvable = data.filter(sheet =>
    canDecideTimesheet(sheet, selfId, viewerRole)
  );
  // Normalise entry hours to number at the data boundary (mirrors listTimesheets).
  return approvable.map(sheet => ({
    ...sheet,
    entries: sheet.entries.map(e => ({ ...e, hours: Number(e.hours) })),
  }));
}

/**
 * "Is there anything for me to decide?" for the rail and phone bar: the existence twin of the awaiting-approval and
 * re-openable reads, one id per half and no entries, projects or outbox state. The same status, self-exclusion and
 * owner/manager filter as those reads (their local `canDecideTimesheet` pass is that filter again), so the answer
 * agrees with the queue (#2111). The full lists stay for the approvals page.
 */
export async function hasTimesheetApprovalWork(
  selfId: string,
  viewerRole: TimesheetApprovalViewerRole | null,
): Promise<boolean> {
  const windowStart = new Date(Date.now() - REOPENABLE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const scopeToApprover = <Q extends { or: (filter: string, options: { referencedTable: string }) => Q; eq: (column: string, value: string) => Q }>(query: Q): Q =>
    viewerRole === 'Executive'
      ? query.or(`manager_id.eq.${selfId},manager_id.is.null`, { referencedTable: 'owner' })
      : viewerRole !== 'Admin' ? query.eq('owner.manager_id', selfId) : query;
  const columns = 'id, owner:profiles!timesheets_user_id_fkey!inner(manager_id)';
  const [awaiting, approved] = await Promise.all([
    scopeToApprover(supabase.from('timesheets').select(columns).eq('status', 'Submitted').neq('user_id', selfId)).limit(1),
    scopeToApprover(supabase.from('timesheets').select(columns).eq('status', 'Approved').neq('user_id', selfId).gte('week_start_date', windowStart)).limit(1),
  ]);
  if (awaiting.error) throw new Error(awaiting.error.message);
  if (approved.error) throw new Error(approved.error.message);
  return (awaiting.data?.length ?? 0) > 0 || (approved.data?.length ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Slice A — re-openable Approved timesheets (AC-TSC-R3 / F5 surface honesty)
// ---------------------------------------------------------------------------

/** The ERP mirror slice the re-open surface reads (null when the sheet was never pushed). */
export type ReopenableTimesheetMirror = {
  ts_number: string | null;
  push_state: string | null;
  erp_cancelled_at: string | null;
  /**
   * ⚑ Luna FU-1a round-8 BLOCK — when PMO lost track of what ERPNext holds for this week (migration
   * 0157). Deliberately independent of `push_state`: a `command-held` outcome whose hold an Admin has
   * since RELEASED reads as an ordinary terminal `failed` here, because a release re-queues a command
   * and establishes nothing about ERP. The server refuses the re-open while this is set, so the surface
   * must classify on it too or it renders a button that can only fail.
   */
  post_submit_unknown_at: string | null;
};

/**
 * ⚑ S4 (Luna FU-1a round-8) — the correction window this surface offers, in days.
 *
 * The query used to be unbounded: every Approved sheet in the org that isn't the viewer's, forever, with
 * entries + mirror joined and every id then fed into a PostgREST `in` list. Approved sheets only
 * accumulate (and Admin/Exec/PM/Finance see all of them), so the page cost grew with the org's whole
 * history and the `in` list grew with it. A correction window is both the fix and the honest product
 * statement: this section is for correcting a RECENT week, not for browsing years of approvals.
 */
export const REOPENABLE_WINDOW_DAYS = 90;

/** The page bound. Also what bounds the `in` list of the second query, by construction. */
export const REOPENABLE_PAGE_LIMIT = 100;

/**
 * ⚑ The outbox states that mean "a push command for this sheet is NOT settled" — byte-for-byte the
 * predicate `transition_timesheet`'s Approved→Draft arm refuses on (migration 0151 §A). `failed` and
 * `confirmed` are terminal there and so are absent here: Slice A ADMITS a re-open over a rejected push
 * (it minted no ERP document), and a `confirmed` row has already written its mirror.
 */
export const NON_TERMINAL_PUSH_COMMAND_STATES = [
  'pending', 'committing', 'committed', 'quarantined', 'held',
] as const;

/** A re-openable Approved timesheet: joined to owner + entries + its ERP mirror (null = un-pushed). */
export type ReopenableApprovedTimesheet = TimesheetAwaitingApproval & {
  mirror: ReopenableTimesheetMirror | null;
  /**
   * The sheet's non-terminal push-command state, or `null` when no push is in flight.
   *
   * SHOULD-FIX 4 (Luna code review): the mirror row is written by `adapter-dispatch` AFTER the ERP call
   * settles, so a genuinely in-flight push (a queued `pending` row, a `committing` POST, a `committed`
   * row whose mirror finalize has not run) shows up as `mirror: null` — which the surface used to read
   * as "re-openable" and render an active button the server then refuses. This is the same evidence the
   * server's own precondition uses, so the surface and the RPC agree.
   */
  pushCommandState: string | null;
};

const REOPENABLE_SELECT =
  '*, owner:profiles!timesheets_user_id_fkey!inner(full_name,manager_id), entries:timesheet_entries(*, project:projects(name,short_name,code)), mirror:timesheet_erp_mirror!timesheet_erp_mirror_timesheet_id_fkey(ts_number, push_state, erp_cancelled_at, post_submit_unknown_at)';

/**
 * Slice A (FR-TSC-060 / F5) — the Approved sheets an approver may consider re-opening: other users'
 * Approved sheets, joined to their ERP mirror so the surface can tell an UN-PUSHED sheet (re-openable
 * now) from a PUSHED one (honest "already in ERP — correction path coming" note). `timesheets_select`
 * RLS (0007 A2 manager-of clause) + `timesheet_erp_mirror_select` RLS (0136) scope both halves.
 * The query narrows those reads to the same record-level authority as the transition RPC. org_id
 * is NEVER sent.
 */
export async function listReopenableApprovedTimesheets(
  selfId: string,
  viewerRole: TimesheetApprovalViewerRole | null,
): Promise<ReopenableApprovedTimesheet[]> {
  // ⚑ S4 — BOUNDED. The window is served by `timesheets_org_status_week_idx` (status + week_start_date
  // DESC), so this is an index range scan rather than a growing seq scan, and the page limit caps both
  // the payload and the `in` list built from it below. A week older than the window is not offered here;
  // it is not lost (the RPC still governs), it is simply out of the correction surface's scope.
  const windowStart = new Date(Date.now() - REOPENABLE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  let query = supabase
    .from('timesheets')
    .select(REOPENABLE_SELECT)
    .eq('status', 'Approved')
    .neq('user_id', selfId)
    .gte('week_start_date', windowStart)
    .order('week_start_date', { ascending: false })
    .limit(REOPENABLE_PAGE_LIMIT);
  if (viewerRole === 'Executive') query = query.or(`manager_id.eq.${selfId},manager_id.is.null`, { referencedTable: 'owner' });
  else if (viewerRole !== 'Admin') query = query.eq('owner.manager_id', selfId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const sheets = ((data ?? []) as unknown as ReopenableApprovedTimesheet[]).filter(sheet => canDecideTimesheet(sheet, selfId, viewerRole));
  if (sheets.length === 0) return [];

  // The in-flight half. `external_command_outbox_select` (0096) already grants an active org member
  // this read — NO RLS is widened for the surface; org scoping is that policy's, so no org_id is sent.
  // An error here FAILS the whole query on purpose: a surface that cannot see push state must not
  // report every sheet as re-openable (that is the exact lie SHOULD-FIX 4 is about).
  const { data: commands, error: commandError } = await supabase
    .from('external_command_outbox')
    .select('pmo_record_id, state')
    .eq('domain', 'timesheets')
    .in('pmo_record_id', sheets.map(s => s.id))
    .in('state', NON_TERMINAL_PUSH_COMMAND_STATES);
  if (commandError) throw new Error(commandError.message);
  const stateById = new Map(
    ((commands ?? []) as Array<{ pmo_record_id: string; state: string }>).map(c => [c.pmo_record_id, c.state]),
  );

  return sheets.map(sheet => ({
    ...sheet,
    entries: sheet.entries.map(e => ({ ...e, hours: Number(e.hours) })),
    pushCommandState: stateById.get(sheet.id) ?? null,
  }));
}

/**
 * The Approvals inbox's form of the same read: the rows and each sheet's in-flight push state arrive together
 * (`push_command_state`), so only the viewer's own record-level filter and the shape remain.
 */
export function finishReopenableApproved(
  rows: Array<ReopenableApprovedTimesheet & { push_command_state?: string | null }>,
  selfId: string,
  viewerRole: TimesheetApprovalViewerRole | null,
): ReopenableApprovedTimesheet[] {
  return rows
    .filter(sheet => canDecideTimesheet(sheet, selfId, viewerRole))
    .map(({ push_command_state: pushState, ...sheet }) => ({
      ...sheet,
      entries: sheet.entries.map(e => ({ ...e, hours: Number(e.hours) })),
      pushCommandState: pushState ?? null,
    }));
}
