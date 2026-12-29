import { parseRoute } from './parseRoute';
import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { assertWriteLanded, toAppError } from '@/src/lib/appError';
import { fetchAllPages, fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import { likeAny, likeContains } from '@/src/lib/postgrestLike';
import { invokeWithTimeout } from '@/src/lib/supabase/invokeWithTimeout';
import { throwInvokeError } from '@/src/lib/repositories/repositoryErrors';
import type { Database, Tables, TablesInsert } from '@/src/lib/supabase/database.types';

/**
 * Site imprest DAL (#1515, migrations 0422-0424). Floats, changes, replenishments and counts move only through RPCs;
 * plan headers and lines are table writes over granted columns (author, Draft/Rejected). Never sends org_id (a column default stamps it; hence
 * `as never` on the insert bodies), status, number, amount or a stamp. The lists of one float are read whole; the posting states stay bounded at LIST_LIMIT + 1 sentinel and the page says so.
 */
export type ImprestFloatRow = Tables<'imprest_floats'>;
export type ImprestPlanRow = Tables<'imprest_plans'>;
export type ImprestPlanLineRow = Tables<'imprest_plan_lines'>;
export type ImprestReplenishmentRow = Tables<'imprest_replenishments'>;
export type ImprestFloatChangeRow = Tables<'imprest_float_changes'>;
export type ImprestCountRow = Tables<'imprest_cash_counts'>;
export type BudgetCategory = Database['public']['Enums']['budget_category'];
export type ImprestPosition = Database['public']['Functions']['get_imprest_position']['Returns'][number];
export type ImprestPlanUsageRow = Database['public']['Functions']['get_imprest_plan_usage']['Returns'][number];
export type ImprestOpenRequestRow = Database['public']['Functions']['get_imprest_open_requests']['Returns'][number];
export type ImprestFloatChoice = Database['public']['Functions']['imprest_float_choices']['Returns'][number];

export const LIST_LIMIT = 200;
export interface Bounded<T> { rows: T[]; truncated: boolean }
/** A list of one float, read in pages to the last row, so it is never cut. */
const whole = async <T>(read: Promise<T[]>): Promise<Bounded<T>> => ({ rows: await read, truncated: false });
const fail = (error: { message: string; code?: string } | null): void => { if (error) throw toAppError(error); };

/** The Site cash list's page (#843, NFR-PAGE-002): 50 rows per read plus one sentinel row that only signals a further page. */
export const FLOAT_PAGE_SIZE = 50;
/** The list's own columns (FR-PAGE-004): exactly what the Site cash screen reads. */
const FLOAT_LIST_COLUMNS = 'id, currency, float_amount, created_at, project:projects(name), custodian:profiles!imprest_floats_custodian_id_fkey(full_name)';
const FLOAT_SEARCH_RELATIONS = 'project_match:projects(name), custodian_match:profiles!imprest_floats_custodian_id_fkey(full_name)';
const FLOAT_SEARCH_COLUMNS = `${FLOAT_LIST_COLUMNS}, ${FLOAT_SEARCH_RELATIONS}`;
export type ImprestFloatListRow = Pick<ImprestFloatRow, 'id' | 'currency' | 'float_amount' | 'created_at'>
  & { project: { name: string } | null; custodian: { full_name: string } | null };
export interface ImprestFloatFilters {
  search?: string;
  projectId?: string;
  custodianId?: string;
}

function applyFloatFilters<Q extends {
  is: (column: string, value: null) => Q;
  eq: (column: string, value: string) => Q;
  ilike: (column: string, pattern: string) => Q;
  or: (filter: string) => Q;
}>(q: Q, filters: ImprestFloatFilters): Q {
  let out = q.is('archived_at', null);
  if (filters.projectId) out = out.eq('project_id', filters.projectId);
  if (filters.custodianId) out = out.eq('custodian_id', filters.custodianId);
  const term = filters.search?.trim();
  if (term) {
    const pattern = likeContains(term);
    // The aliased relation projections carry the fields used by the search, while the displayed
    // project/custodian embeds keep their independent names and the same row shape.
    out = out.ilike('project_match.name', pattern)
      .ilike('custodian_match.full_name', pattern)
      .or('project_match.not.is.null,custodian_match.not.is.null');
  }
  return out;
}

const floatSelect = (search?: string) => search?.trim() ? FLOAT_SEARCH_COLUMNS : FLOAT_LIST_COLUMNS;
/** One numbered page (1-based) of active floats, newest first (#843); no argument is page 1. */
export async function listFloats(page = 1, filters: ImprestFloatFilters = {}, pageSize = FLOAT_PAGE_SIZE): Promise<Bounded<ImprestFloatListRow>> {
  const offset = (Math.max(1, page) - 1) * pageSize;
  const { data, error } = await applyFloatFilters(supabase.from('imprest_floats')
    .select(floatSelect(filters.search)), filters)
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(offset, offset + pageSize)
    .overrideTypes<ImprestFloatListRow[], { merge: false }>();
  fail(error);
  const rows = data ?? [];
  return { rows: rows.slice(0, pageSize), truncated: rows.length > pageSize };
}
/** Exact count of active floats — the "of y" in "Showing x of y" (#843). A head count: no rows are fetched. */
export async function countFloats(filters: ImprestFloatFilters = {}): Promise<number | undefined> {
  const columns = filters.search?.trim()
    ? `id, ${FLOAT_SEARCH_RELATIONS}`
    : 'id';
  const { count, error } = await applyFloatFilters(
    supabase.from('imprest_floats').select(columns, { count: 'exact', head: true }),
    filters,
  );
  fail(error);
  return count ?? undefined;
}

/** Complete filtered set for the list's Export button; keyset on id avoids repeats/skips during a concurrent insert. */
export async function listAllFloats(filters: ImprestFloatFilters = {}): Promise<ImprestFloatListRow[]> {
  const rows = await fetchAllRowsByKeyset<ImprestFloatListRow>(async (afterId, limit) => {
    let q = applyFloatFilters(supabase.from('imprest_floats')
      .select(floatSelect(filters.search)), filters)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit).overrideTypes<ImprestFloatListRow[], { merge: false }>();
  });
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}
export async function getFloat(floatId: string): Promise<(ImprestFloatRow & { project: { name: string } | null; custodian: { full_name: string } | null }) | null> {
  const { data, error } = await supabase.from('imprest_floats')
    .select('*, project:projects(name), custodian:profiles!imprest_floats_custodian_id_fkey(full_name)')
    .eq('id', floatId).maybeSingle();
  fail(error);
  return data;
}
export async function getPosition(floatId: string): Promise<ImprestPosition | null> {
  const { data, error } = await supabase.rpc('get_imprest_position', { p_float: floatId });
  fail(error);
  return data?.[0] ?? null;
}
/**
 * Every requested float's position in ONE read (#2106, AC-PERF-2106-1). The batched twin of `get_imprest_position`,
 * SECURITY INVOKER on the same rows: one row per visible float in request order, and an id the caller may not see is
 * simply absent. The server refuses more than 200 ids.
 */
export async function getPositions(floatIds: readonly string[]): Promise<ImprestPosition[]> {
  if (floatIds.length === 0) return [];
  const { data, error } = await supabase.rpc('get_imprest_positions', { p_float_ids: [...floatIds] });
  fail(error);
  return data ?? [];
}
export async function getPlanUsage(floatId: string, month: string): Promise<ImprestPlanUsageRow[]> {
  const { data, error } = await supabase.rpc('get_imprest_plan_usage', { p_float: floatId, p_month: month });
  fail(error);
  return data ?? [];
}
export const FLOAT_CHOICE_PAGE_SIZE = 25;
type FloatChoiceRead = { query: string; offset: number } | { floatId: string };

/** Search and identity reads use the claimant-facing RPC so its project and custodian rules govern both. */
export async function floatChoices(projectId: string, category: BudgetCategory | null, read?: FloatChoiceRead): Promise<ImprestFloatChoice[]> {
  const choices = supabase.rpc('imprest_float_choices', { p_project: projectId, p_category: category ?? undefined });
  if (read && 'floatId' in read) {
    choices.eq('float_id', read.floatId).limit(1);
  } else if (read) {
    const term = read.query.trim();
    if (term) {
      const pattern = likeAny(term);
      choices.or(`project_name.ilike.${pattern},custodian_name.ilike.${pattern}`);
    }
    choices.order('custodian_name').order('float_id').range(read.offset, read.offset + FLOAT_CHOICE_PAGE_SIZE);
  }
  const { data, error } = await choices;
  fail(error);
  return data ?? [];
}
export async function listPlans(floatId: string): Promise<Bounded<ImprestPlanRow>> {
  return whole(fetchAllPages((from, to) => supabase.from('imprest_plans').select('*').eq('float_id', floatId)
    .order('month', { ascending: false }).order('id', { ascending: false }).range(from, to)));
}
export async function listPlanLines(planId: string): Promise<ImprestPlanLineRow[]> {
  const { data, error } = await supabase.from('imprest_plan_lines').select('*').eq('plan_id', planId).order('budget_category');
  fail(error);
  return data ?? [];
}
/** The open purchase requests of the float's project (read-only suggestion for a plan; RLS-scoped like the purchase list). The read is bounded at 501 rows: `truncated` says there are more. */
export const OPEN_REQUEST_LIMIT = 500;
export async function getOpenRequests(floatId: string): Promise<Bounded<ImprestOpenRequestRow>> {
  const { data, error } = await supabase.rpc('get_imprest_open_requests', { p_float: floatId });
  fail(error);
  const rows = data ?? [];
  return { rows: rows.slice(0, OPEN_REQUEST_LIMIT), truncated: rows.length > OPEN_REQUEST_LIMIT };
}
export type ImprestReplenishmentWithRejecter = ImprestReplenishmentRow & { rejecter: { full_name: string } | null };
export async function listReplenishments(floatId: string): Promise<Bounded<ImprestReplenishmentWithRejecter>> {
  const list = await whole(fetchAllPages((from, to) => supabase.from('imprest_replenishments').select('*, rejecter:profiles!imprest_replenishments_rejected_by_fkey(full_name)').eq('float_id', floatId)
    .order('requested_at', { ascending: false }).order('id', { ascending: false }).range(from, to)));
  return { ...list, rows: list.rows.map(row => ({ ...row, decided_notes: row.decided_notes ?? null, rejected_by: row.rejected_by ?? null, rejected_at: row.rejected_at ?? null })) };
}
export type ImprestFloatChangeListRow = ImprestFloatChangeRow & { proposer: { full_name: string } | null; decider: { full_name: string } | null };
export async function listFloatChanges(floatId: string): Promise<Bounded<ImprestFloatChangeListRow>> {
  return whole(fetchAllPages((from, to) => supabase.from('imprest_float_changes')
    .select('*, proposer:profiles!imprest_float_changes_proposed_by_fkey(full_name), decider:profiles!imprest_float_changes_decided_by_fkey(full_name)')
    .eq('float_id', floatId)
    .order('proposed_at', { ascending: false }).order('id', { ascending: false }).range(from, to)));
}
/** #1568 — the record kinds the requester who-next read answers for. */
export type ImprestRequesterRouteKind = 'plan' | 'limit_change' | 'replenishment';
export type ImprestRequesterRouteShape = 'named' | 'flat' | 'admin' | 'finance_admin' | 'unavailable';
export type ImprestRequesterAction = 'approve' | 'pay';
export interface ImprestRequesterApprover { id: string; name: string; role: string }
export interface ImprestRequesterRoute {
  route_kind: ImprestRequesterRouteShape;
  approvers: ImprestRequesterApprover[];
  action: ImprestRequesterAction | null;
  /** True only when a distinct, SoD-eligible Admin can break-glass a `named` route (never a fabricated Admin). */
  admin_breakglass: boolean;
}
const ROUTE_SHAPES: readonly ImprestRequesterRouteShape[] = ['named', 'flat', 'admin', 'finance_admin', 'unavailable'];
/**
 * The RPC returns json; narrow it at the seam instead of trusting a cast. An unrecognised or internally
 * inconsistent shape (a `named` route or a `pay` step with nobody named) reads as no answer, so the screen can
 * never invent a decider or render an approval answer in a payment slot.
 */
export function parseImprestRequesterRoute(data: unknown): ImprestRequesterRoute | null {
  const route = parseRoute(data, ROUTE_SHAPES, { mode: 'strings' });
  if (!route) return null;
  const { routeKind: kind, approvers, fields } = route;
  const rawAction = fields.action;
  const action: ImprestRequesterAction | null = rawAction === 'approve' || rawAction === 'pay' ? rawAction : null;
  if ((kind === 'named' || action === 'pay') && approvers.length === 0) return null;
  return {
    route_kind: kind,
    approvers,
    action,
    admin_breakglass: fields.admin_breakglass === true,
  };
}
/**
 * #1568 — who the database computes as the next decision actor for one site-cash record. Names only: the RPC never
 * returns an amount, a category or per-line routing detail. Integration dependency: the generated `database.types.ts`
 * entry (Args `{ p_kind, p_record_id }`, Returns `Json`) is supplied by the field-types worker; the call is typed
 * against it and is never papered over with `as any`.
 */
export async function getImprestRequesterRoute(kind: ImprestRequesterRouteKind, recordId: string): Promise<ImprestRequesterRoute | null> {
  const { data, error } = await supabase.rpc('get_imprest_requester_route', { p_kind: kind, p_record_id: recordId });
  fail(error);
  return parseImprestRequesterRoute(data);
}
/** N9 — one record the page asks the batch read about. */
export interface ImprestRouteAsk { kind: ImprestRequesterRouteKind; id: string }
/**
 * N9 — every waiting line's route in one call: the database wraps the single read per (kind, id) pair, so each answer
 * is exactly what `getImprestRequesterRoute` gives for that record. Keyed by record id (a uuid, unique across kinds).
 */
export async function getImprestRequesterRoutes(asks: readonly ImprestRouteAsk[]): Promise<Record<string, ImprestRequesterRoute | null>> {
  const { data, error } = await supabase.rpc('get_imprest_requester_routes', {
    p_kinds: asks.map((a) => a.kind), p_ids: asks.map((a) => a.id),
  });
  fail(error);
  const out: Record<string, ImprestRequesterRoute | null> = {};
  for (const row of data ?? []) out[row.record_id] = parseImprestRequesterRoute(row.route);
  return out;
}
export async function listCounts(floatId: string): Promise<Bounded<ImprestCountRow>> {
  return whole(fetchAllPages((from, to) => supabase.from('imprest_cash_counts').select('*').eq('float_id', floatId)
    .order('counted_at', { ascending: false }).order('id', { ascending: false }).range(from, to)));
}
/** The float's charged records (claims and advances), newest first: the screen derives Receipts waiting from them. */
export async function listFloatClaims(floatId: string): Promise<Bounded<Tables<'expense_claims'>>> {
  return whole(fetchAllPages((from, to) => supabase.from('expense_claims').select('*').eq('imprest_float_id', floatId)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to)));
}
/** The org's procurement limit (FR-IMP-024 hint); null when none is set. Readable by any active member (RLS). */
export async function getProcurementLimit(): Promise<number | null> {
  const { data, error } = await supabase.from('org_imprest_settings').select('procurement_limit').maybeSingle();
  fail(error);
  return data ? Number(data.procurement_limit) : null;
}
/** Charge a just-saved Draft claim to a float. The capture RPC does not carry the float; `imprest_float_id` is a granted column and the trigger re-checks project, category and advance. */
export async function setClaimFloat(claimId: string, floatId: string | null): Promise<void> {
  const { data, error } = await supabase.from('expense_claims').update({ imprest_float_id: floatId }).eq('id', claimId).select('id');
  fail(error);
  assertWriteLanded(data, 'the claim was not charged to the float: it can no longer be edited');
}
export type AwaitingPlan = ImprestPlanRow & { float: { custodian_id: string; currency: string; project: { name: string } | null } | null };
export type AwaitingReplenishment = ImprestReplenishmentRow & { float: { custodian_id: string; currency: string; project: { name: string } | null } | null };
const FLOAT_EMBED = 'float:imprest_floats(custodian_id, currency, project:projects(name))';
/** What waits on a decision, org-wide under RLS: Submitted plans and Requested/Approved replenishments (FR-IMP-073). */
export async function listAwaitingImprest(): Promise<{ plans: AwaitingPlan[]; replenishments: AwaitingReplenishment[] }> {
  const [plans, reps] = await Promise.all([
    fetchAllPages((from, to) => supabase.from('imprest_plans').select(`*, ${FLOAT_EMBED}`).eq('status', 'Submitted').order('submitted_at').order('id').range(from, to)),
    fetchAllPages((from, to) => supabase.from('imprest_replenishments').select(`*, ${FLOAT_EMBED}`).in('status', ['Requested', 'Approved']).order('requested_at').order('id').range(from, to)),
  ]);
  return { plans: plans as AwaitingPlan[], replenishments: reps as AwaitingReplenishment[] };
}
export async function createPlan(floatId: string, month: string): Promise<string> {
  const { data, error } = await supabase.from('imprest_plans').insert({ float_id: floatId, month } as TablesInsert<'imprest_plans'>).select('id').single();
  fail(error);
  return data!.id;
}
export async function savePlanLine(planId: string, budgetCategory: BudgetCategory, plannedAmount: number): Promise<void> {
  const { data, error } = await supabase.from('imprest_plan_lines')
    .upsert({ plan_id: planId, budget_category: budgetCategory, planned_amount: plannedAmount } as TablesInsert<'imprest_plan_lines'>, { onConflict: 'plan_id,budget_category' })
    .select('id');
  fail(error);
  assertWriteLanded(data, 'the plan line was not saved: the plan is no longer a Draft you authored');
}
export async function deletePlanLine(lineId: string): Promise<void> {
  const { data, error } = await supabase.from('imprest_plan_lines').delete().eq('id', lineId).select('id');
  fail(error);
  assertWriteLanded(data, 'the plan line was not removed: the plan is no longer a Draft you authored');
}
const rpcData = async <T>(call: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<T> => {
  const { data, error } = await call;
  fail(error);
  return data;
};
export const setProcurementLimit = (amount: number) => rpcData(supabase.rpc('set_imprest_procurement_limit', { p_amount: amount }));
export const establishFloat = (projectId: string, custodianId: string, amount: number) =>
  rpcData(supabase.rpc('establish_imprest_float', { p_project: projectId, p_custodian: custodianId, p_amount: amount })) as Promise<string>;
export const proposeFloatAmount = (floatId: string, amount: number) =>
  rpcData(supabase.rpc('propose_imprest_float_amount', { p_float: floatId, p_amount: amount })) as Promise<string>;
export const decideFloatChange = (changeId: string, approve: boolean, notes?: string) =>
  rpcData(supabase.rpc('decide_imprest_float_change', { p_change: changeId, p_approve: approve, p_notes: nullableArg(notes ?? null) }));
export const transitionPlan = (planId: string, to: 'Submitted' | 'Approved' | 'Rejected' | 'Cancelled' | 'Draft', notes?: string) =>
  rpcData(supabase.rpc('transition_imprest_plan', { p_id: planId, p_to: to, p_notes: nullableArg(notes ?? null) }));
export const requestReplenishment = (floatId: string, kind: 'replenishment' | 'funding' = 'replenishment') =>
  rpcData(supabase.rpc('request_imprest_replenishment', { p_float: floatId, p_kind: kind })) as Promise<string>;
export const transitionReplenishment = (id: string, to: 'Approved' | 'Rejected' | 'Paid' | 'Cancelled',
                                        opts: { notes?: string; paymentReference?: string } = {}) =>
  rpcData(supabase.rpc('transition_imprest_replenishment', { p_id: id, p_to: to, p_notes: nullableArg(opts.notes ?? null),
                                            p_payment_reference: nullableArg(to === 'Paid' ? (opts.paymentReference ?? null) : null) }));
export const recordCount = (floatId: string, counted: number, note?: string) =>
  rpcData(supabase.rpc('record_imprest_count', { p_float: floatId, p_counted: counted, p_note: nullableArg(note ?? null) })) as Promise<string>;

/** NFR-IMP-008: a movement whose ERP posting is not done. `held` and a posting cancelled in the ERP read as uncertain. */
export type PostingState = 'pending' | 'failed' | 'uncertain';
export interface ImprestPostingStateRow { movementId: string; kind: 'replenishment' | 'record'; state: PostingState }
const NOT_DONE = 'push_state.neq.pushed,erp_cancelled_at.not.is.null';
type MirrorRow = { push_state: string; erp_cancelled_at: string | null };
const postingState = (r: MirrorRow): PostingState | null =>
  r.push_state === 'pending' || r.push_state === 'failed' ? r.push_state : r.push_state === 'pushed' && !r.erp_cancelled_at ? null : 'uncertain';
/** The float's replenishments and charged records whose posting is pending, failed or uncertain (both mirrors are RLS-scoped, bounded 200 + 1 each, deterministically ordered). One movement can carry several not-done mirror rows (e.g. approval + claim-payment at once), so rows fold to the WORST state per movement — a failed journal is never masked by a later pending one. */
export async function listPostingStates(floatId: string): Promise<Bounded<ImprestPostingStateRow>> {
  const reps = await supabase.from('imprest_posting_erp_mirror')
    .select('replenishment_id, push_state, erp_cancelled_at, imprest_replenishments!inner(float_id)')
    .eq('imprest_replenishments.float_id', floatId).or(NOT_DONE).order('created_at').order('id').limit(LIST_LIMIT + 1);
  fail(reps.error);
  const recs = await supabase.from('expense_posting_erp_mirror')
    .select('claim_id, push_state, erp_cancelled_at, expense_claims!inner(imprest_float_id)')
    .eq('expense_claims.imprest_float_id', floatId).or(NOT_DONE).order('created_at').order('id').limit(LIST_LIMIT + 1);
  fail(recs.error);
  type MirrorRec = MirrorRow & { replenishment_id?: string; claim_id?: string };
  const WORST: Record<PostingState, number> = { pending: 1, uncertain: 2, failed: 3 };
  const foldWorst = (kind: ImprestPostingStateRow['kind'], idKey: 'replenishment_id' | 'claim_id', rows: MirrorRec[]): ImprestPostingStateRow[] => {
    const worst = new Map<string, ImprestPostingStateRow>();
    for (const r of rows) {
      const state = postingState(r);
      if (!state) continue;
      const id = r[idKey]!;
      const prev = worst.get(id);
      if (!prev || WORST[state] > WORST[prev.state]) worst.set(id, { movementId: id, kind, state });
    }
    return [...worst.values()];
  };
  const rows = [
    ...foldWorst('replenishment', 'replenishment_id', (reps.data ?? []) as MirrorRec[]),
    ...foldWorst('record', 'claim_id', (recs.data ?? []) as MirrorRec[]),
  ];
  // truncated covers the combined list: either read hit its bound, or the folded movements past the cap would be sliced off.
  return { rows: rows.slice(0, LIST_LIMIT), truncated: (reps.data ?? []).length > LIST_LIMIT || (recs.data ?? []).length > LIST_LIMIT || rows.length > LIST_LIMIT };
}

/** Bind the float's ERP cash account (Finance/Admin). The edge function validates it against the ERP and refuses a rebind, a moved float or an account another float uses. */
export async function setCashAccount(floatId: string, account: string): Promise<void> {
  const { error } = await invokeWithTimeout(supabase.functions.invoke('imprest-cash-account', { body: { floatId, account } }));
  if (error) await throwInvokeError(error);
}
