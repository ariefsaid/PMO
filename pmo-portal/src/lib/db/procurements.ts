import { toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';
import { maskSelection, priceFn, priceSource, waitForPriceVisibility } from '@/src/lib/priceReadPath';
import type { Tables } from '@/src/lib/supabase/database.types';
import { fetchAllRowsByKeyset, fetchAllRowsByKeysetRanges } from '@/src/lib/pagedRead';
import { attachApprovalRoutes, readRoutesBesideRows } from './approvalRoutes';
import type { ApprovalRoute } from '@/src/lib/procurement/approvalRoute';

export type ProcurementRow = Tables<'procurements'>;

/** A procurement row with project/vendor/requester names resolved in SQL (kills render-time .find()). */
export type ProcurementWithRefs = ProcurementRow & {
  linkedPurchaseDocuments?: import('../procurement/rowDerivations').ProcurementErpDocument[];
  project: { name: string; short_name?: string | null; code: string | null; pmo_project_number?: string | null; project_manager_id?: string | null; status?: string | null } | null;
  vendor: { name: string } | null;
  requested_by: { full_name: string } | null;
  /** #803: present only on a Requested row whose route was read (see attachApprovalRoutes). */
  approvalRoute?: ApprovalRoute;
  /** #769: the parent group's numbers on this case's PR / PO / vendor-invoice records (search + export). */
  pr_refs?: { external_ref: string | null }[];
  po_refs?: { external_ref: string | null }[];
  vi_refs?: { external_ref: string | null }[];
  /** FR-PFE-037: the server's open commitment (SQL `procurement_open_commitment`); the list sums this, not total_value. */
  open_commitment?: number | null;
  /** Project-detail stage dates, loaded in one embedded query rather than one detail request per row. */
  status_events?: Pick<Tables<'procurement_status_events'>, 'to_status' | 'created_at'>[];
  /** Shared procurement list calculation inputs, fetched in the same query (no row-by-row detail reads). */
  purchase_requests?: Pick<Tables<'purchase_requests'>, 'amount' | 'date' | 'created_at' | 'external_ref'>[];
  purchase_orders?: Pick<Tables<'purchase_orders'>, 'amount' | 'date' | 'created_at' | 'external_ref'>[];
  receipts?: Pick<Tables<'procurement_receipts'>, 'receipt_date' | 'created_at'>[];
  procurement_invoices?: (Pick<Tables<'procurement_invoices'>, 'amount' | 'invoice_date' | 'created_at' | 'erp_outstanding_amount' | 'external_ref'>
    & Partial<Pick<Tables<'procurement_invoices'>, 'tax_treatment' | 'tax_amount' | 'withheld_amount' | 'deduction_amount' | 'erp_docstatus' | 'erp_cancelled_at'>> & { id?: string; currency?: string | null; voided_at?: string | null; status?: Tables<'procurement_invoices'>['status'] | null })[];
  payments?: (Pick<Tables<'payments'>, 'amount' | 'date' | 'created_at' | 'status'> & Partial<Pick<Tables<'payments'>, 'erp_docstatus' | 'erp_cancelled_at'>> & { invoice_id?: string | null; currency?: string | null })[];
};

/** Every non-empty external reference on a case's PR / PO / vendor-invoice records, in that order. */
export function externalRefsOf(p: ProcurementWithRefs): string[] {
  // PERF-1130: the company list does not read the three reference embeds; the nested PR / PO / invoice rows it already reads carry the same field.
  return [...(p.pr_refs ?? p.purchase_requests ?? []), ...(p.po_refs ?? p.purchase_orders ?? []), ...(p.vi_refs ?? p.procurement_invoices ?? [])]
    .map((r) => r.external_ref)
    .filter((v): v is string => !!v);
}

/** #3635: no list embeds the per-row `procurement_open_commitment` (about 4.6 ms a row, measured in migration 0723). The lists that carry
 *  `open_commitment` read it through `attachOpenCommitments`, one set-based call per 1,000 rows. */
const SELECT =
  '*, project:projects(name,short_name,code), vendor:companies(name), requested_by:profiles!procurements_requested_by_id_fkey(full_name)';

const SELECT_SHARED_LIST =
  '*, project:projects(name,short_name,code,project_manager_id), vendor:companies(name), requested_by:profiles!procurements_requested_by_id_fkey(full_name)';

/** What a screen needs to work out the open amount of a bill (`supplierUnpaid`). */
const BILL_MONEY = 'id,amount,tax_treatment,tax_amount,withheld_amount,deduction_amount,erp_docstatus,erp_cancelled_at';
const PAYMENT_MONEY = 'invoice_id,amount,erp_docstatus,erp_cancelled_at';

const PROCUREMENT_LIST_DETAILS = [
  'status_events:procurement_status_events(to_status,created_at)',
  'purchase_requests(amount,date,created_at,external_ref)',
  'purchase_orders(amount,date,created_at,external_ref)',
  'receipts:procurement_receipts(receipt_date,created_at)',
  `procurement_invoices(${BILL_MONEY},currency,invoice_date,created_at,erp_outstanding_amount,external_ref,voided_at,status)`,
  `payments(${PAYMENT_MONEY},currency,date,created_at,status)`,
].join(', ');

/** Procurement index select: references for search plus the shared list's money/stage inputs.
 *  Approvals, dashboards and every other `listProcurements` caller keep the lean `SELECT`. */
const SELECT_WITH_REFS =
  `${SELECT}, pr_refs:purchase_requests(external_ref), po_refs:purchase_orders(external_ref), vi_refs:procurement_invoices(external_ref)`;

/** PERF-DASH-1: the dashboards' list. The shared list's money/stage inputs without the SQL open commitment (a
 *  per-row function, most of the read's cost) and the search-only record-reference embeds, which no dashboard shows. */
const LEAN_DETAILS = PROCUREMENT_LIST_DETAILS.split(', ')
  // The dashboards derive money, ageing and the supplier balance only; stage age and stage dates (stage-event and receipt rows) are read by the shared list alone.
  .filter((embed) => !embed.includes('procurement_status_events') && !embed.includes('procurement_receipts'))
  .join(', ');
const SELECT_LEAN_DETAILS =
  `*, project:projects(name,short_name,code,project_manager_id), vendor:companies(name), requested_by:profiles!procurements_requested_by_id_fkey(full_name), ${LEAN_DETAILS}`;

/** Home's ready-to-pay table: no project, request, order, route or header-detail payload. */
const SELECT_HOME_READY_TO_PAY = `id,title,status,currency,vendor:companies(name),procurement_invoices(${BILL_MONEY},invoice_date,voided_at),payments(${PAYMENT_MONEY},status)`;

/** Record search and the link dialog read only these columns: no commitments, no approval routes, no money. */
const NARROW_SELECT = { search: 'id,title,code,pr_number', link: 'id,title,status,currency,project_id,vendor:companies(name)' } as const;

const SELECT_WITH_SHARED_DETAILS =
  `${SELECT_SHARED_LIST}, ${PROCUREMENT_LIST_DETAILS}, pr_refs:purchase_requests(external_ref), po_refs:purchase_orders(external_ref), vi_refs:procurement_invoices(external_ref)`;

/**
 * PERF-1130: the company procurement list (table, board, grouped view, KPI tiles, export, drawer) reads exactly these
 * columns of a purchase; the other 26 are null on most rows and were ~60% of every page. The record page reads its own
 * detail. The PR / PO / invoice references come from the nested rows below, not from three more embeds of the same tables.
 */
const COMPANY_LIST_COLUMNS = 'id,title,code,pr_number,status,currency,total_value,created_at,updated_at,project_id,vendor_id,requested_by_id,budget_category';
const COMPANY_LIST_SELECT = `${COMPANY_LIST_COLUMNS}, ${SELECT_SHARED_LIST.replace(/^\*, /, '')}, ${PROCUREMENT_LIST_DETAILS}`;

/** The shared project list carries the same finance and stage inputs as the company-wide list. */
const PROJECT_DETAIL_SELECT = `${SELECT_WITH_SHARED_DETAILS}`;

/**
 * Committed-spend statuses (OD-BUDGET-2): Ordered / Received / Vendor Invoiced / Paid. The spend
 * basis itself is SQL `project_committed_spend` (0361; per currency since 0373): Σ open commitment
 * (`procurement_open_commitment`) over purchases in these statuses. In an org that reads its
 * ledger from the ERP, a purchase contributes its total minus the amounts the ledger already
 * holds (floored at 0) — NOT a full case total; when no ledger is read, it contributes its order
 * total minus what is paid pre-tax (0560 `procurement_open_commitment`). Dashboards label the
 * DD-MONEY-1 actual separately ("Recorded spending"): mapped ledger cost when the org reads its
 * ledger, else paid purchases before tax plus the internal hire charge (`project_pmo_spent_position`,
 * 0700) — not this committed basis. The Budget tab's per-category comparison reads the same figure
 * (`project_pmo_paid_by_category`, 0897).
 * org_id is NEVER sent — RLS scopes by org. See getProjectCommittedSpend below (the RPC caller).
 */
export const COMMITTED_STATUSES: ProcurementRow['status'][] = [
  'Ordered',
  'Received',
  'Vendor Invoiced',
  'Paid',
];

/** Committed spend for one project: the figure in the project's currency, and each other currency kept apart. */
export interface ProjectCommittedSpend {
  /** Open commitment in the project's currency. */
  amount: number;
  /** Open commitments in other currencies — never added to `amount` and never shown as the project currency. */
  otherCurrencies: Array<{ currency: string; amount: number }>;
}

/**
 * Committed spend for ONE project — SINGLE DEFINITION is SQL `project_committed_spend` (0361, FR-PFE-037; per currency
 * since 0373): Σ open commitment over Ordered..Paid purchases; in an ERP-ledger org an invoice already on the ledger is
 * not counted again (ADR-0093). No conversion: a purchase in another currency is its own position.
 */
export async function getProjectCommittedSpend(projectId: string): Promise<ProjectCommittedSpend> {
  const { data, error } = await supabase.rpc(priceFn('project_committed_spend') as 'project_committed_spend', { p_project_id: projectId });
  if (error) throw toAppError(error);
  return parseCommittedSpend(data ?? []);
}

/** Maps `project_committed_spend` rows; shared by the per-endpoint read and the Overview read-model. */
export function parseCommittedSpend(rows: Array<{ currency: string; amount: number | string; is_project_currency: boolean }>): ProjectCommittedSpend {
  const own = rows.find((row) => row.is_project_currency);
  return {
    amount: Number(own?.amount ?? 0),
    otherCurrencies: rows.filter((row) => !row.is_project_currency)
      .map((row) => ({ currency: row.currency, amount: Number(row.amount) })),
  };
}

/**
 * Reserved-spend basis for ONE project (ADR-0034): Σ procurement total_value where status ∈
 * {Approved, Vendor Quoted, Quote Selected} — approved-but-not-yet-ordered demand ("encumbrance").
 * DISTINCT from Committed (which is Ordered..Paid) — RESERVED_STATUSES and COMMITTED_STATUSES are
 * disjoint. org_id is NEVER sent — RLS scopes by org. Returns 0 when the project has none.
 */
export const RESERVED_STATUSES: ProcurementRow['status'][] = [
  'Approved',
  'Vendor Quoted',
  'Quote Selected',
];

export interface ProjectReservedSpend {
  amount: number;
  projectCurrency: string | null;
  budgetCurrency: string | null;
  otherCurrencies: Array<{ currency: string | null; amount: number }>;
}

/** One currency's supplier balances waiting for payment, summed by the server (2814) with the browser's own rule. */
export interface SupplierPayablesTotal {
  currency: string;
  invoiceCount: number;
  unknownCount: number;
  knownCount: number;
  knownTotal: number;
  notDueCount: number;
  notDueTotal: number;
  overdueKnownCount: number;
  overdueTotal: number;
  overdueCount: number;
  oldestDays: number | null;
}

/** Home's supplier figures: a few rows per currency instead of every purchase with its bills and payments. RLS scopes the rows. */
export async function getSupplierPayablesTotals(today: string): Promise<SupplierPayablesTotal[]> {
  const { data, error } = await supabase.rpc('get_supplier_payables_totals', { p_today: today });
  if (error) throw toAppError(error);
  return (data ?? []).map((row) => ({
    currency: row.currency,
    invoiceCount: row.invoice_count,
    unknownCount: row.unknown_count,
    knownCount: row.known_count,
    knownTotal: Number(row.known_total),
    notDueCount: row.not_due_count,
    notDueTotal: Number(row.not_due_total),
    overdueKnownCount: row.overdue_known_count,
    overdueTotal: Number(row.overdue_total),
    overdueCount: row.overdue_count,
    oldestDays: row.oldest_days ?? null,
  }));
}

export async function getProjectReservedSpend(projectId: string): Promise<ProjectReservedSpend> {
  const { data, error } = await supabase.rpc('project_reserved_position', { p_project_id: projectId });
  if (error) throw toAppError(error);
  if (!data?.length) throw new Error('Project budget position unavailable');
  const { project_currency: projectCurrency, budget_currency: budgetCurrency, positions } = data[0];
  if (!Array.isArray(positions)) throw new Error('Project budget position unavailable');
  const amounts = positions.map((position) => {
    if (!position || typeof position !== 'object' || Array.isArray(position) ||
        !(typeof position.currency === 'string' || position.currency === null) ||
        !['string', 'number'].includes(typeof position.amount) || !Number.isFinite(Number(position.amount)) ||
        Math.abs(Number(position.amount)) >= 2 ** 46) {
      throw new Error('Project budget position unavailable');
    }
    return { currency: position.currency, amount: Number(position.amount) };
  });
  const own = projectCurrency ? amounts.find((row) => row.currency === projectCurrency) : undefined;
  return {
    amount: own?.amount ?? 0, projectCurrency, budgetCurrency,
    otherCurrencies: amounts.filter((row) => (!projectCurrency || row.currency !== projectCurrency) && row.amount !== 0),
  };
}

const OPEN_COMMITMENT_CHUNK = 1000;

/** One page's open commitments (≤ OPEN_COMMITMENT_CHUNK ids, one RPC). SECURITY INVOKER: RLS decides which ids exist. */
async function readOpenCommitments(ids: string[], client: typeof supabase = supabase): Promise<Map<string, number | null>> {
  const { data, error } = await client.rpc(priceFn('procurement_open_commitments') as 'procurement_open_commitments', { p_ids: ids });
  if (error) throw toAppError(error);
  return new Map((data ?? []).map((r) => [r.procurement_id, r.amount == null ? null : Number(r.amount)]));
}

const withOpenCommitments = <T extends { id: string }>(rows: T[], byId: Map<string, number | null>): (T & { open_commitment?: number | null })[] =>
  rows.map((r) => (byId.has(r.id) ? { ...r, open_commitment: byId.get(r.id) } : r));

/** FR-PFE-037: each row's `open_commitment`, one RPC per 1,000 rows. A failed read throws: a silent fallback to
 *  `total_value` would show a different committed figure. */
async function attachOpenCommitments<T extends { id: string }>(rows: T[], client: typeof supabase = supabase): Promise<(T & { open_commitment?: number | null })[]> {
  if (rows.length === 0) return rows;
  const chunks: string[][] = [];
  for (let i = 0; i < rows.length; i += OPEN_COMMITMENT_CHUNK) chunks.push(rows.slice(i, i + OPEN_COMMITMENT_CHUNK).map((r) => r.id));
  const byId = new Map<string, number | null>();
  for (const part of await Promise.all(chunks.map((ids) => readOpenCommitments(ids, client)))) for (const [id, amount] of part) byId.set(id, amount);
  return withOpenCommitments(rows, byId);
}

/**
 * Open commitments and approval routes both need only the row ids, so they start together: one round trip, not two
 * in a row. A failed commitments read still throws (as `attachOpenCommitments` does); a failed routes read still
 * leaves rows unrouted (as `attachApprovalRoutes` does). Each row gets exactly the fields the two helpers gave it in sequence.
 */
async function attachCommitmentsAndRoutes<T extends { id: string; status: string }>(rows: T[], client: typeof supabase = supabase) {
  const [committed, routed] = await Promise.all([attachOpenCommitments(rows, client), attachApprovalRoutes(rows, client)]);
  const routeById = new Map(routed.flatMap((r) => (r.approvalRoute ? [[r.id, r.approvalRoute] as const] : [])));
  return committed.map((r) => (routeById.has(r.id) ? { ...r, approvalRoute: routeById.get(r.id) } : r)) as (T & { open_commitment?: number | null; approvalRoute?: ApprovalRoute })[];
}

const MAX_SCOPE_PROJECTS = 100;

/**
 * Server-side form of the list's Project Manager view: requests the person raised plus purchases on the
 * projects they manage. The browser applies the same predicate to what it receives, and RLS stays the
 * authority on what is readable. Returns null (no narrowing; the browser filter still applies) when the
 * person manages more projects than fit a request URL.
 */
async function ownAndManagedFilter(userId: string, client: typeof supabase = supabase): Promise<string | null> {
  const { data, error } = await client.from('projects').select('id').eq('project_manager_id', userId).limit(MAX_SCOPE_PROJECTS + 1);
  if (error) throw toAppError(error);
  const ids = (data ?? []).map((p) => p.id);
  if (ids.length > MAX_SCOPE_PROJECTS) return null;
  return ids.length ? `requested_by_id.eq.${userId},project_id.in.(${ids.join(',')})` : `requested_by_id.eq.${userId}`;
}

/**
 * List procurements for the caller's org. org_id is NEVER sent — RLS (org_id = auth_org_id())
 * scopes rows (FR-DAL-PROC-001). Reads every page by keyset (ordered by id) so the list is never cut at the row cap: the ⌘K CommandPalette record search indexes
 * the full cached list. `status` filters server-side (the approvals queue reads only `Requested`).
 */
const HEADLINE_VISIBILITY_WAIT_MS = 3_000;

/** The unfiltered list header, using the same RLS-scoped source as the full list. */
export async function getProcurementHeadline(client: typeof supabase = supabase, signal?: AbortSignal): Promise<{ total: number; approval: number }> {
  // #3617: a late price-visibility answer must not hold the counts. After 3 s the read uses the masked view (same rows, prices hidden).
  const answered = await waitForPriceVisibility(signal, true, HEADLINE_VISIBILITY_WAIT_MS);
  const source = (answered ? priceSource('procurements') : 'procurements_masked') as 'procurements';
  signal?.throwIfAborted();
  const total = client.from(source).select('id', { count: 'exact', head: true });
  const pending = client.from(source).select('id', { count: 'exact', head: true }).eq('status', 'Requested');
  const [all, requested] = await Promise.all([
    signal ? total.abortSignal(signal) : total,
    signal ? pending.abortSignal(signal) : pending,
  ]);
  signal?.throwIfAborted();
  if (all.error) throw toAppError(all.error);
  if (requested.error) throw toAppError(requested.error);
  if (all.count === null || requested.count === null) throw new Error('Procurement counts unavailable');
  return { total: all.count, approval: requested.count };
}

export async function listProcurements(
  opts?: { signal?: AbortSignal; narrow?: 'search' | 'link'; withRefs?: boolean; withSharedDetails?: boolean; lean?: boolean; payable?: boolean; homeReadyToPay?: boolean; status?: ProcurementRow['status']; scope?: { userId: string } },
  client: typeof supabase = supabase,
): Promise<ProcurementWithRefs[]> {
  opts?.signal?.throwIfAborted();
  const scopeFilter = opts?.scope ? await ownAndManagedFilter(opts.scope.userId, client) : null;
  const selection = opts?.narrow ? NARROW_SELECT[opts.narrow] : opts?.homeReadyToPay ? SELECT_HOME_READY_TO_PAY : opts?.lean ? SELECT_LEAN_DETAILS : opts?.withSharedDetails ? COMPANY_LIST_SELECT : opts?.withRefs ? SELECT_WITH_REFS : SELECT;
  const filtered = <Q extends { eq: (c: string, v: string) => Q; or: (f: string) => Q }>(query: Q): Q => {
    let q = query;
    if (opts?.status) q = q.eq('status', opts.status);
    if (scopeFilter) q = q.or(scopeFilter);
    return q;
  };
  type Page = { data: ProcurementWithRefs[] | null; error: { message: string; code?: string } | null; count?: number | null };
  // The database decides which purchases wait for payment; amounts follow the price setting, as in the masked view.
  if (opts?.payable || opts?.homeReadyToPay) return fetchAllRowsByKeyset((afterId, limit) => {
    const query = client.rpc('supplier_payables').select(maskSelection(selection)).order('id', { ascending: true }).limit(limit);
    return (afterId === null ? query : query.gt('id', afterId)).overrideTypes<ProcurementWithRefs[], { merge: false }>();
  }, undefined, opts.signal);
  const data = await fetchAllRowsByKeysetRanges(
    (afterId, limit, upToId, withCount) => {
      // The company list can be much larger than the planner's estimate. An exact count lets
      // the keyset reader split it into ranges instead of waiting for every page in sequence.
      let query = filtered(client.from(priceSource('procurements') as 'procurements').select(maskSelection(selection), withCount ? { count: opts?.withSharedDetails ? 'exact' : 'planned' } : undefined)).order('id', { ascending: true }).limit(limit);
      if (afterId !== null) query = query.gt('id', afterId);
      if (upToId !== null) query = query.lte('id', upToId);
      return query as PromiseLike<Page>;
    },
    // The same filters as the pages: RLS and the scope decide which rows exist for the probe, exactly as they do for a page.
    (offset) => filtered(client.from(priceSource('procurements') as 'procurements').select('id')).order('id', { ascending: true }).range(offset, offset),
    undefined, opts?.signal,
  );
  // PERF-1130: the company, dashboard and home lists never carried `open_commitment`. #3635: the lists that did keep it,
  // from the set read beside the approval routes instead of the per-row embed.
  if (opts?.narrow) return data;
  return selection === SELECT || selection === SELECT_WITH_REFS ? attachCommitmentsAndRoutes(data, client) : attachApprovalRoutes(data, client);
}

/**
 * List procurements for ONE project (project detail Overview + Procurement tabs). Filters
 * server-side with `.eq('project_id', …)` instead of loading the org's whole list and filtering in
 * the browser; same row shape as `listProcurements` (refs + approval routes). org_id is NEVER sent —
 * RLS scopes rows.
 */
export async function listProcurementsByProject(projectId: string, signal?: AbortSignal, opts?: { openCommitments?: boolean }): Promise<ProcurementWithRefs[]> {
  // The rows-first read: a list that shows no commitment figure need not wait for them, and its approval routes start
  // from the request ids alone, so they arrive with the rows instead of one round trip after them.
  const rowsFirst = opts?.openCommitments === false;
  const routes = rowsFirst
    ? readRoutesBesideRows(fetchAllRowsByKeyset((afterId, limit) => {
      let query = supabase.from(priceSource('procurements') as 'procurements').select('id').eq('project_id', projectId).eq('status', 'Requested').order('id', { ascending: true }).limit(limit);
      if (afterId !== null) query = query.gt('id', afterId);
      return query;
    }, undefined, signal).then((rows) => ({ data: rows, error: null }), (error: unknown) => ({ data: null, error })))
    : undefined;
  const data = await fetchAllRowsByKeyset((afterId, limit) => {
    let query = supabase.from(priceSource('procurements') as 'procurements').select(maskSelection(PROJECT_DETAIL_SELECT))
      .eq('project_id', projectId).order('id', { ascending: true }).limit(limit);
    if (afterId !== null) query = query.gt('id', afterId);
    return query as PromiseLike<{ data: ProcurementWithRefs[] | null; error: { message: string; code?: string } | null }>;
  }, undefined, signal);
  return rowsFirst ? attachApprovalRoutes(data, supabase, routes) : attachCommitmentsAndRoutes(data);
}

/**
 * List procurements for a given vendor company (AC-IFW-COMPANY-01). Returns all PRs where
 * `vendor_id = vendorId` so the company record shows the full procurement history. org_id is
 * NEVER sent — RLS (procurements select: org_id = auth_org_id()) scopes rows. No new RLS.
 *
 * ⚑ #1774 — a vendor's history has no natural ceiling, so this pages by KEYSET (like
 * `listProcurements` / `listProcurementsByProject` beside it): PostgREST's 1,000-row cap would
 * otherwise cut the company record's procurement history short with no error.
 */
export async function listProcurementsByVendor(vendorId: string, signal?: AbortSignal): Promise<ProcurementWithRefs[]> {
  const data = await fetchAllRowsByKeyset((afterId, limit) => {
    let query = supabase.from(priceSource('procurements') as 'procurements').select(maskSelection(SELECT))
      .eq('vendor_id', vendorId).order('id', { ascending: true }).limit(limit);
    if (afterId !== null) query = query.gt('id', afterId);
    return query as PromiseLike<{ data: ProcurementWithRefs[] | null; error: { message: string; code?: string } | null }>;
  }, undefined, signal);
  return attachOpenCommitments(data);
}
