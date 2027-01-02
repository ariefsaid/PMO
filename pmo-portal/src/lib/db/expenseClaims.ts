import { supabase } from '@/src/lib/supabase/client';
import { assertWriteLanded, toAppError } from '@/src/lib/appError';
import { fetchAllByIds, fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import { likeAny, likeContains } from '@/src/lib/postgrestLike';
import { priceSource } from '@/src/lib/priceReadPath';
import type { Database, Tables, TablesInsert, TablesUpdate } from '@/src/lib/supabase/database.types';
import type { ApprovalRoute } from '@/src/lib/procurement/approvalRoute';
import { compareInstants, compareText } from '@/src/lib/sortOrder';

/**
 * Expense claims + cash advances DAL (#775, migration 0247, ADR-0078).
 *
 * The write topology is asymmetric on purpose:
 *  • header create/edit are table writes over GRANTED columns only. A claim's `amount` is the sum of its lines
 *    (a server trigger), so it is sent only for an advance; `org_id`, claimant, status, number, currency and every
 *    stamp are server-owned and never sent.
 *  • lines are plain writes, allowed only to the claimant while Draft/Rejected (RLS).
 *  • status moves only through `transition_expense_claim`; a cash return only through
 *    `record_expense_advance_return`.
 * Lists are bounded and report truncation — never a silently trimmed money list (money-path primer bucket 5).
 */

export type ExpenseClaimRow = Tables<'expense_claims'>;
export type ExpenseClaimLineRow = Tables<'expense_claim_lines'>;
export type ExpenseClaimStatus = Database['public']['Enums']['expense_claim_status'];
export type ExpenseKind = Database['public']['Enums']['expense_kind'];
export type ExpenseType = Database['public']['Enums']['expense_type'];
export type BudgetCategory = Database['public']['Enums']['budget_category'];

export type ExpenseClaimWithRefs = ExpenseClaimRow & {
  claimant: { full_name: string } | null;
  rejecter: { full_name: string } | null;
  project: { name: string; short_name?: string | null } | null;
  /** The site float it is charged to (#1635); its currency governs how the amount is shown. */
  /** `custodian_id` rides with the embed so the Pay rule needs no second read of the float. */
  float?: { currency: string; custodian_id?: string } | null;
};

export interface ExpenseClaimFilters {
  status?: ExpenseClaimStatus;
  kind?: ExpenseKind;
  budgetCategory?: BudgetCategory;
  projectId?: string;
  /** The claimant's own records only. */
  claimantId?: string;
  /**
   * The list's search (#3287): a claim's number or its title. Applied on the SERVER, before the page
   * window, so a match on page 4 is found and the "of N" total is the searched total.
   */
  search?: string;
}

export interface ExpenseClaimInput {
  kind: ExpenseKind;
  title: string;
  purpose: string | null;
  projectId: string | null;
  budgetCategory: BudgetCategory | null;
  /** Advances only. */
  amount?: number;
  /** Claims only — one of the claimant's own paid advances (DD-EXP-6). */
  advanceId?: string | null;
  /** Charge the claim or advance to a site float (#1515). Omitted on a patch = leave the link unchanged; null = release it. */
  imprestFloatId?: string | null;
}
export type ExpenseClaimPatch = Omit<ExpenseClaimInput, 'kind'>;

export interface ExpenseLineInput {
  expenseDate: string;
  expenseType: ExpenseType;
  description: string;
  amount: number;
  /** The purchase that the line paid (migration 3280), so daily profit counts the spending once. Omitted = not written; null = taken away. */
  procurementId?: string | null;
}

/** A purchase as the claim form and the claim name it: no price. */
export interface ClaimPurchase { id: string; number: string | null; title: string }

/** `isException` (0426): a Submitted float record above the month's plan; its route is already the senior one. */
export type ExpenseClaimRoute = Omit<ApprovalRoute, 'procurementId'> & { claimId: string; isException: boolean };

export type AgingBucket = '0-30' | '31-60' | '61-90' | '90+';
export interface ExpenseAdvanceAgingRow {
  advanceId: string;
  claimNumber: string | null;
  claimantId: string;
  claimantName: string | null;
  projectId: string | null;
  projectName: string | null;
  currency: string;
  amount: number;
  settled: number;
  returned: number;
  outstanding: number;
  paidOn: string | null;
  ageDays: number | null;
  bucket: AgingBucket;
}

export const EXPENSE_LIST_LIMIT = 200;
/** The Expenses list's page (#843, NFR-PAGE-002). */
export const EXPENSE_PAGE_SIZE = 50;
export const AGING_LIMIT = 500;

const SELECT = '*, rejecter:profiles!expense_claims_rejected_by_fkey(full_name), claimant:profiles!expense_claims_claimant_id_fkey(full_name), project:projects(name,short_name), float:imprest_floats(currency,custodian_id)';

/** The Expenses screen's own columns (FR-PAGE-004): its table cells. */
const LIST_COLUMNS = 'id, claim_number, kind, title, budget_category, amount, currency, status, created_at, claimant:profiles!expense_claims_claimant_id_fkey(full_name), project:projects(name,short_name)';
export type ExpenseClaimListRow = Pick<ExpenseClaimRow, 'id' | 'claim_number' | 'kind' | 'title'
  | 'budget_category' | 'amount' | 'currency' | 'status' | 'created_at'>
  & { claimant: { full_name: string } | null; project: { name: string; short_name?: string | null } | null };

interface PostgrestErrorLike { message: string; code?: string }
function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

function normalizeDecision(row: ExpenseClaimWithRefs): ExpenseClaimWithRefs {
  return { ...row, rejection_notes: row.rejection_notes ?? null, rejected_by: row.rejected_by ?? null, rejected_at: row.rejected_at ?? null };
}

function applyFilters<Q extends { eq: (column: string, value: string) => Q; or: (filter: string) => Q }>(q: Q, filters: ExpenseClaimFilters): Q {
  let out = q;
  if (filters.status) out = out.eq('status', filters.status);
  if (filters.kind) out = out.eq('kind', filters.kind);
  if (filters.budgetCategory) out = out.eq('budget_category', filters.budgetCategory);
  if (filters.projectId) out = out.eq('project_id', filters.projectId);
  if (filters.claimantId) out = out.eq('claimant_id', filters.claimantId);
  const term = filters.search?.trim();
  if (term) {
    const pattern = likeAny(term);
    out = out.or(`claim_number.ilike.${pattern},title.ilike.${pattern}`);
  }
  return out;
}

/** The non-paged list (inbox, Engineer home): the newest 200 with a truncation flag. */
export async function listExpenseClaims(
  filters: ExpenseClaimFilters = {},
): Promise<{ rows: ExpenseClaimWithRefs[]; truncated: boolean }> {
  // range is inclusive: 0..LIMIT reads LIMIT + 1 rows, the extra one only to detect truncation.
  const { data, error } = await applyFilters(supabase.from('expense_claims').select(SELECT), filters)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(0, EXPENSE_LIST_LIMIT);
  if (error) throwWrite(error);
  const rows = ((data ?? []) as ExpenseClaimWithRefs[]).map(normalizeDecision);
  return { rows: rows.slice(0, EXPENSE_LIST_LIMIT), truncated: rows.length > EXPENSE_LIST_LIMIT };
}

/**
 * One numbered page (1-based) of the Expenses screen, newest first (#843): 50 rows (NFR-PAGE-002) over the
 * list's own columns (FR-PAGE-004). `truncated` means a further page exists.
 */
export async function listExpenseClaimsPage(
  filters: ExpenseClaimFilters = {},
  page = 1,
  client: typeof supabase = supabase,
  pageSize = EXPENSE_PAGE_SIZE,
): Promise<{ rows: ExpenseClaimListRow[]; truncated: boolean }> {
  const offset = (Math.max(1, page) - 1) * pageSize;
  const { data, error } = await applyFilters(client.from('expense_claims').select(LIST_COLUMNS), filters)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + pageSize);
  if (error) throwWrite(error);
  const rows = (data ?? []) as ExpenseClaimListRow[];
  return { rows: rows.slice(0, pageSize), truncated: rows.length > pageSize };
}

/** Exact count for the same filters as the list — the "of y" in "Showing x of y" (#843). A head count: no rows. */
export async function countExpenseClaims(filters: ExpenseClaimFilters = {}): Promise<number | undefined> {
  const { count, error } = await applyFilters(supabase.from('expense_claims').select('id', { count: 'exact', head: true }), filters);
  if (error) throwWrite(error);
  return count ?? undefined;
}

/**
 * Every claim of a filter, with the columns of `listExpenseClaims` (the approvals read needs the same rows). The newest-200 list stops
 * there and the approver could not reach the oldest waiting claim (REQ-21, #3803); this one reads every page, then newest first.
 */
export async function listEveryExpenseClaim(filters: ExpenseClaimFilters = {}): Promise<ExpenseClaimWithRefs[]> {
  const rows = await fetchAllRowsByKeyset<ExpenseClaimWithRefs>(async (afterId, limit) => {
    let q = applyFilters(supabase.from('expense_claims').select(SELECT), filters).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.map(normalizeDecision).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

/** Complete filtered list for Export; an id keyset prevents the REST cap or a concurrent insert from trimming it. */
export async function listAllExpenseClaimRows(filters: ExpenseClaimFilters = {}): Promise<ExpenseClaimListRow[]> {
  const rows = await fetchAllRowsByKeyset<ExpenseClaimListRow>(async (afterId, limit) => {
    let q = applyFilters(supabase.from('expense_claims').select(LIST_COLUMNS), filters)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

export async function getExpenseClaim(id: string): Promise<ExpenseClaimWithRefs | null> {
  const { data, error } = await supabase.from('expense_claims').select(SELECT).eq('id', id).maybeSingle();
  if (error) throwWrite(error);
  return data ? normalizeDecision(data as ExpenseClaimWithRefs) : null;
}

/**
 * The claim line order the detail view reads in: EXPENSE DATE ascending (an ISO `date`, so the string
 * compares as the date), then the actual instant of `created_at` ascending (never a textual timestamp
 * compare — offsets and microseconds both matter), then `id` ascending so equal rows are stable.
 */
function compareClaimLines(a: ExpenseClaimLineRow, b: ExpenseClaimLineRow): number {
  return compareText(a.expense_date, b.expense_date) || compareInstants(a.created_at, b.created_at) || compareText(a.id, b.id);
}

/**
 * EVERY line of one claim. A one-shot read is capped by PostgREST (`db-max-rows`) with no error, so a claim
 * with more lines than one response would show a silently short money detail; the scan is keyed on the
 * unique `id` (see `pagedRead`), then the visible order is restored in memory.
 */
export async function listExpenseClaimLines(claimId: string): Promise<ExpenseClaimLineRow[]> {
  const rows = await fetchAllRowsByKeyset<ExpenseClaimLineRow>(async (afterId, limit) => {
    let query = supabase
      .from('expense_claim_lines')
      .select('*')
      .eq('claim_id', claimId)
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    const { data, error } = await query.limit(limit);
    return { data, error };
  });
  return rows.sort(compareClaimLines);
}

export async function createExpenseClaim(input: ExpenseClaimInput): Promise<ExpenseClaimWithRefs> {
  const body: TablesInsert<'expense_claims'> = {
    kind: input.kind,
    title: input.title,
    purpose: input.purpose,
    project_id: input.projectId,
    budget_category: input.budgetCategory,
  };
  if (input.kind === 'advance') body.amount = input.amount ?? 0;
  if (input.kind === 'claim' && input.advanceId) body.advance_id = input.advanceId;
  if (input.imprestFloatId) body.imprest_float_id = input.imprestFloatId;
  const { data, error } = await supabase.from('expense_claims').insert(body).select(SELECT).single();
  if (error) throwWrite(error);
  return data as ExpenseClaimWithRefs;
}

export async function updateExpenseClaim(id: string, kind: ExpenseKind, patch: ExpenseClaimPatch): Promise<void> {
  const body: TablesUpdate<'expense_claims'> = {
    title: patch.title,
    purpose: patch.purpose,
    project_id: patch.projectId,
    budget_category: patch.budgetCategory,
  };
  if (kind === 'advance') body.amount = patch.amount ?? 0;
  else body.advance_id = patch.advanceId ?? null;
  if (patch.imprestFloatId !== undefined) body.imprest_float_id = patch.imprestFloatId;
  const { data, error } = await supabase.from('expense_claims').update(body).eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Expense claim not found, or it can no longer be edited.');
}

const purchaseColumn = (input: ExpenseLineInput) => (input.procurementId === undefined ? {} : { procurement_id: input.procurementId });

const CLAIM_PURCHASE_COLUMNS = 'id, po_number, pr_number, code, title';
const claimPurchase = (r: { id: string; po_number: string | null; pr_number: string | null; code: string | null; title: string }): ClaimPurchase =>
  ({ id: r.id, number: r.po_number ?? r.pr_number ?? r.code, title: r.title });
export const CLAIM_PURCHASE_PAGE = 25;

/** One page of the purchases of a project that the person can read, newest first. The server filters by number or title. */
export async function searchClaimPurchases(projectId: string, term: string, offset: number): Promise<{ rows: ClaimPurchase[]; hasMore: boolean }> {
  let query = supabase.from(priceSource('procurements') as 'procurements').select(CLAIM_PURCHASE_COLUMNS).eq('project_id', projectId);
  if (term) query = query.or(['title', 'po_number', 'pr_number', 'code'].map((column) => `${column}.ilike.${likeAny(term)}`).join(','));
  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + CLAIM_PURCHASE_PAGE);
  if (error) throwWrite(error);
  const rows = data ?? [];
  return { rows: rows.slice(0, CLAIM_PURCHASE_PAGE).map(claimPurchase), hasMore: rows.length > CLAIM_PURCHASE_PAGE };
}

/** The named purchases of a claim. A purchase that the person cannot read is absent. */
export async function listClaimPurchases(ids: string[]): Promise<ClaimPurchase[]> {
  const rows = await fetchAllByIds(ids, (group) => supabase.from(priceSource('procurements') as 'procurements').select(CLAIM_PURCHASE_COLUMNS).in('id', group));
  return rows.map(claimPurchase);
}

export async function addExpenseLine(claimId: string, input: ExpenseLineInput): Promise<ExpenseClaimLineRow> {
  const { data, error } = await supabase
    .from('expense_claim_lines')
    .insert({ claim_id: claimId, expense_date: input.expenseDate, expense_type: input.expenseType, description: input.description, amount: input.amount, ...purchaseColumn(input) })
    .select()
    .single();
  if (error) throwWrite(error);
  return data as ExpenseClaimLineRow;
}

export async function updateExpenseLine(id: string, input: ExpenseLineInput): Promise<void> {
  const { data, error } = await supabase
    .from('expense_claim_lines')
    .update({ expense_date: input.expenseDate, expense_type: input.expenseType, description: input.description, amount: input.amount, ...purchaseColumn(input) })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Line not found, or the claim can no longer be edited.');
}

export async function removeExpenseLine(id: string): Promise<void> {
  const { data, error } = await supabase.from('expense_claim_lines').delete().eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Line not found, or the claim can no longer be edited.');
}

export async function transitionExpenseClaim(
  id: string,
  to: ExpenseClaimStatus,
  opts?: { notes?: string | null; paymentReference?: string | null },
): Promise<void> {
  const { error } = await supabase.rpc('transition_expense_claim', {
    p_id: id,
    p_to: to,
    ...(opts?.notes ? { p_notes: opts.notes } : {}),
    ...(opts?.paymentReference ? { p_payment_reference: opts.paymentReference } : {}),
  });
  if (error) throwWrite(error);
}

export async function recordExpenseAdvanceReturn(id: string, amount: number, reference: string | null): Promise<void> {
  const { error } = await supabase.rpc('record_expense_advance_return', {
    p_id: id,
    p_amount: amount,
    ...(reference ? { p_reference: reference } : {}),
  });
  if (error) throwWrite(error);
}

export async function getExpenseAdvanceOutstanding(advanceId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('expense_advance_outstanding', { p_id: advanceId });
  if (error) throwWrite(error);
  return data == null ? null : Number(data);
}

interface RouteRpcRow {
  claim_id: string; route: string; reason: string; approvers: { id: string; full_name: string; for_name?: string | null }[] | null;
  request_amount: number | string; line_budget: number | string | null; line_used: number | string | null;
  is_exception: boolean | null;
}

export async function getExpenseClaimRoutes(ids: string[]): Promise<ExpenseClaimRoute[]> {
  const data = await fetchAllByIds(ids, (group) => supabase.rpc('get_expense_claim_approval_routes', { p_ids: group }));
  return (data as RouteRpcRow[]).map(toExpenseClaimRoute);
}

function toExpenseClaimRoute(r: RouteRpcRow): ExpenseClaimRoute {
  return {
    claimId: r.claim_id,
    route: r.route as ExpenseClaimRoute['route'],
    reason: r.reason as ExpenseClaimRoute['reason'],
    approvers: (r.approvers ?? []).map((a) => ({ id: a.id, fullName: a.full_name, forName: a.for_name ?? null })),
    requestAmount: Number(r.request_amount),
    lineBudget: r.line_budget == null ? null : Number(r.line_budget),
    lineUsed: r.line_used == null ? null : Number(r.line_used),
    isException: r.is_exception === true,
  };
}

/** The Approvals inbox's form of the awaiting-decision read: the claims and their route rows arrive together (`approvals_inbox()`). */
export function expenseClaimsAwaitingFromRaw(rawClaims: unknown[], rawRoutes: unknown[]): { claim: ExpenseClaimWithRefs; route: ExpenseClaimRoute | null }[] {
  const byId = new Map((rawRoutes as RouteRpcRow[]).map((r) => [r.claim_id, toExpenseClaimRoute(r)]));
  return (rawClaims as ExpenseClaimWithRefs[]).map(normalizeDecision).map((claim) => ({ claim, route: byId.get(claim.id) ?? null }));
}

interface AgingRpcRow {
  advance_id: string; claim_number: string | null; claimant_id: string; claimant_name: string | null;
  project_id: string | null; project_name: string | null; currency: string; amount: number | string;
  settled: number | string; returned: number | string; outstanding: number | string; paid_on: string | null;
  age_days: number | null; bucket: AgingBucket;
}

/** `claimantId` narrows on the server BEFORE the page cap, so one person's advances are never crowded out by an
 *  org-wide list longer than AGING_LIMIT (the claim form's "settle against" choices). */
export async function getExpenseAdvanceAging(
  opts: { claimantId?: string } = {},
): Promise<{ rows: ExpenseAdvanceAgingRow[]; truncated: boolean }> {
  const base = supabase.rpc('get_expense_advance_aging');
  const { data, error } = await (opts.claimantId ? base.eq('claimant_id', opts.claimantId) : base).range(0, AGING_LIMIT);
  if (error) throwWrite(error);
  const raw = (data ?? []) as AgingRpcRow[];
  return {
    truncated: raw.length > AGING_LIMIT,
    rows: raw.slice(0, AGING_LIMIT).map((r) => ({
      advanceId: r.advance_id,
      claimNumber: r.claim_number,
      claimantId: r.claimant_id,
      claimantName: r.claimant_name,
      projectId: r.project_id,
      projectName: r.project_name,
      currency: r.currency,
      amount: Number(r.amount),
      settled: Number(r.settled),
      returned: Number(r.returned),
      outstanding: Number(r.outstanding),
      paidOn: r.paid_on,
      ageDays: r.age_days,
      bucket: r.bucket,
    })),
  };
}

/** One page of an advance search: the claimant's own unsettled advances. */
export const ADVANCE_SEARCH_PAGE = 25;
const FLOAT_LOOKUP_CHUNK = 100;
export type OwnAdvanceChoice = ExpenseAdvanceAgingRow & { floatId: string | null };

/** The imprest float each of the claimant's own advances is charged to (`null` = off-float), read from the advance
 *  records themselves. An id that comes back with no row is simply absent from the map: the caller must treat
 *  that as UNKNOWN, never as off-float. Claimant-scoped; chunked so a long list cannot overrun the request line. */
export async function getOwnAdvanceFloatIds(claimantId: string, advanceIds: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (let i = 0; i < advanceIds.length; i += FLOAT_LOOKUP_CHUNK) {
    const { data, error } = await supabase.from('expense_claims').select('id, imprest_float_id')
      .eq('kind', 'advance').eq('claimant_id', claimantId).in('id', advanceIds.slice(i, i + FLOAT_LOOKUP_CHUNK)).limit(FLOAT_LOOKUP_CHUNK); // bounded: a chunk of ids as long as the limit, one row per id
    if (error) throwWrite(error);
    for (const r of (data ?? []) as { id: string; imprest_float_id: string | null }[]) out.set(r.id, r.imprest_float_id);
  }
  return out;
}

/** Search the claimant's own unsettled advances by claim number, past the AGING_LIMIT cap. The RPC's rows are narrowed
 *  on the server (claimant, then claim number) before the page is cut, and each row carries its authoritative float.
 *  A row whose float cannot be read fails the whole page, so an advance is never offered on a guess. */
export async function searchOwnExpenseAdvances(
  opts: { claimantId: string; query: string; offset: number },
): Promise<{ rows: OwnAdvanceChoice[]; hasMore: boolean }> {
  const term = opts.query.trim();
  const base = supabase.rpc('get_expense_advance_aging').eq('claimant_id', opts.claimantId);
  const { data, error } = await (term ? base.ilike('claim_number', likeContains(term)) : base).range(opts.offset, opts.offset + ADVANCE_SEARCH_PAGE);
  if (error) throwWrite(error);
  const raw = (data ?? []) as AgingRpcRow[];
  const page = raw.slice(0, ADVANCE_SEARCH_PAGE);
  const floats = await getOwnAdvanceFloatIds(opts.claimantId, page.map((r) => r.advance_id));
  return {
    hasMore: raw.length > ADVANCE_SEARCH_PAGE,
    rows: page.map((r) => {
      if (!floats.has(r.advance_id)) throw toAppError({ message: 'The float of an advance could not be read' });
      return {
        advanceId: r.advance_id, claimNumber: r.claim_number, claimantId: r.claimant_id, claimantName: r.claimant_name,
        projectId: r.project_id, projectName: r.project_name, currency: r.currency, amount: Number(r.amount),
        settled: Number(r.settled), returned: Number(r.returned), outstanding: Number(r.outstanding),
        paidOn: r.paid_on, ageDays: r.age_days, bucket: r.bucket, floatId: floats.get(r.advance_id) ?? null,
      };
    }),
  };
}

interface AgingTotalsRpcRow { currency: string; bucket: AgingBucket; outstanding: number | string; advance_count: number }

/** Bucket totals per currency over EVERY advance the caller can see (not the AGING_LIMIT page the list shows). */
export async function getExpenseAdvanceAgingTotals(): Promise<Record<string, Record<AgingBucket, number>>> {
  const { data, error } = await supabase.rpc('get_expense_advance_aging_totals');
  if (error) throwWrite(error);
  const totals: Record<string, Record<AgingBucket, number>> = {};
  for (const r of (data ?? []) as AgingTotalsRpcRow[]) {
    totals[r.currency] ??= { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    totals[r.currency][r.bucket] = Number(r.outstanding);
  }
  return totals;
}
