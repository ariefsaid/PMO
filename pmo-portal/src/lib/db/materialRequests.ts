import { fetchAllPages, fetchAllRowsByKeyset, PAGE_SCAN_SIZE } from '@/src/lib/pagedRead';
import { likeAny, likeContains } from '@/src/lib/postgrestLike';
import { BY_IDS_CHUNK } from './limits';
import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { toAppError } from '@/src/lib/appError';
import { parseRefusal } from '@/src/lib/refusals';
import type { Json } from '@/src/lib/supabase/database.types';
import type { Role } from '@/src/auth/AuthContext';

/**
 * Material requests against a work order (#2524, migrations 1000 + 1001; spec docs/specs/material-requests.spec.md).
 *
 * The database is the authority for every rule — steps decided in order, the requester never decides, one person
 * decides one step, a stand-in acts only inside their dated window, an over-plan line carries a reason, the
 * cut-off. Every write is one security-definer RPC; this module only carries the call and keeps the refusal's
 * Postgres code. org_id is never sent.
 */

export type MaterialRequestStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'cancelled' | 'fulfilled';
export type StepStatus = 'waiting' | 'open' | 'approved' | 'returned' | 'rejected' | 'superseded';
export type StepDecision = 'approve' | 'return' | 'reject';

export interface MaterialRequestHeader {
  workOrderId: string;
  /** #2576: an optional live section of the work order; editable only while the request is a draft. */
  sectionId?: string | null;
  neededBy: string;
  toWarehouseId: string | null;
  note: string | null;
}

export interface MaterialRequestLineInput {
  itemId: string;
  quantity: number;
  overPlanReason: string | null;
}

export interface MaterialRequestRow {
  id: string;
  number: string;
  workOrderId: string;
  projectId: string;
  sectionId: string | null;
  toWarehouseId: string | null;
  neededBy: string;
  note: string | null;
  status: MaterialRequestStatus;
  round: number;
  createdBy: string;
  createdAt: string;
  submittedAt: string | null;
  transferDocumentId: string | null;
  transferCancelled: boolean;
  /** The carrier's manifest number on the delivery note (#3103). Set by the keeper of the transfer's source. */
  manifestNumber: string | null;
}

export interface MaterialRequestLine {
  id: string;
  lineNo: number;
  itemId: string;
  quantity: number;
  planQty: number | null;
  /** Where the snapshotted plan figure came from (#2577); null on a request submitted before plan sources existed. */
  planSource: PlanSource | null;
  priorQty: number | null;
  overPlanReason: string | null;
  /** The item's code, name and unit, read with the line (null where the reader cannot see the item). */
  itemCode?: string | null;
  itemName?: string | null;
  unitCode?: string | null;
}

export interface MaterialRequestStep {
  id: string;
  round: number;
  position: number;
  role: Role;
  /** roles-that-decide FR-RTD-006: the step's built-in job role, snapshotted at submit; null = the step decides by `role`. */
  jobRole: string | null;
  label: string;
  status: StepStatus;
  decidedBy: string | null;
  actedFor: string | null;
  decidedAt: string | null;
  reason: string | null;
}

export interface MaterialRequestEvent {
  id: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  stepPosition: number | null;
  actorId: string | null;
  actedFor: string | null;
  reason: string | null;
  createdAt: string;
}

export interface MaterialRequestDetail extends MaterialRequestRow {
  /** The names the record shows, read with it (null where the reader cannot see the row). */
  workOrder?: { wo_number: string | null; title: string } | null;
  project?: { name: string; short_name: string | null } | null;
  toWarehouse?: { code: string; name: string } | null;
  /** AC-RSV-009: whether the request takes another work order's reserved stock, per line; null until the request was checked. */
  borrowing?: { borrowing: boolean; lines: { itemId: string; reservedUseQty: string; borrowedQty: string }[] } | null;
  lines: MaterialRequestLine[];
  steps: MaterialRequestStep[];
  events: MaterialRequestEvent[];
}

export interface WaitingStep {
  requestId: string;
  stepPosition: number;
  role: Role;
  /** The job role that decides the step (roles-that-decide); null = the step decides by its access level. */
  jobRole: string | null;
  label: string;
  /** The person this caller stands in for on this step; null when the caller holds the role. */
  actingFor: string | null;
  submittedAt: string;
}

export interface ChainStepInput {
  role: Role;
  /** A job role key (roles-that-decide FR-RTD-004); null = the step decides by `role` as before. With a job role, `role` is its base level. */
  jobRole: string | null;
  label: string;
  onlyOverPlan: boolean;
}

export interface ChainStep extends ChainStepInput {
  id: string;
  position: number;
}

export interface StandIn {
  id: string;
  delegatorId: string;
  standInId: string;
  startsOn: string;
  endsOn: string;
  revokedAt: string | null;
}

/** FR-CUS-012: `standard` (consumable plan, unadjusted), `adjusted`, `allowance` (BoQ allowance fallback), `none`. */
export type PlanSource = 'standard' | 'adjusted' | 'allowance' | 'none';
const PLAN_SOURCES: readonly string[] = ['standard', 'adjusted', 'allowance', 'none'];
const asPlanSource = (v: unknown): PlanSource | null => (typeof v === 'string' && PLAN_SOURCES.includes(v) ? (v as PlanSource) : null);

/** A project's named approver for one chain position (#2598). No row = the step is role-level on that project. */
export interface StepPin {
  position: number;
  role: Role;
  jobRole: string | null;
  approverId: string;
}

/** #2686: the organisation's two usage thresholds, percent of plan; null = off. */
export interface UsageThresholds { pct1: number | null; pct2: number | null }

export interface UsageWarning { slot: 1 | 2; threshold: number; reachedPct: number }

/**
 * #2686 FR-MUT-002: the highest usage threshold a line has reached, or null. Use is prior plus this request's quantity (the
 * FR-MRQ-002 measure); plan 0 with any use crosses every set threshold. Advisory only: it never blocks, the server records the crossing.
 */
export function lineUsageWarning(l: { planQty: number; priorQty: number; quantity: number }, th: UsageThresholds | undefined | null): UsageWarning | null {
  if (!th) return null;
  const use = milli(l.priorQty) + milli(l.quantity);
  const plan = milli(l.planQty);
  const reached = plan > 0 ? Math.round((use * 1000) / plan) / 10 : (use > 0 ? Infinity : 0);
  const hit = (pct: number | null): pct is number => pct !== null && use > 0 && (plan === 0 || use * 100 >= pct * plan);
  const slot: 1 | 2 | null = hit(th.pct2) ? 2 : hit(th.pct1) ? 1 : null;
  if (!slot) return null;
  return { slot, threshold: (slot === 2 ? th.pct2 : th.pct1) as number, reachedPct: reached };
}

/** AC-MUT-008, client side: empty = off; each from 1 to 1000; the second above the first. The server re-checks. */
export function parseUsageThresholds(a: string, b: string): { ok: true; value: UsageThresholds } | { ok: false; error: 'range' | 'order' } {
  const one = (v: string): number | null | undefined => {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 1 && n <= 1000 ? Math.round(n * 100) / 100 : undefined;
  };
  const pct1 = one(a); const pct2 = one(b);
  if (pct1 === undefined || pct2 === undefined) return { ok: false, error: 'range' };
  if (pct1 !== null && pct2 !== null && pct2 <= pct1) return { ok: false, error: 'order' };
  return { ok: true, value: { pct1, pct2 } };
}

export interface LinePlan {
  itemId: string;
  planQty: number;
  priorQty: number;
  planSource: PlanSource | null;
}

// ── pure helpers ──────────────────────────────────────────────────────────────────────────────────────────────

/** Quantities are numeric(14,3) in the database; compare in thousandths so 0.1 + 0.2 is 0.3. */
const milli = (n: number): number => Math.round(n * 1000);

/** FR-MRQ-002: the line's new total and whether it exceeds plan. Advisory: the server re-checks at submit. */
export function linePlanStatus(l: { planQty: number; priorQty: number; quantity: number; sectionPlanQty?: number | null; sectionPriorQty?: number | null }): { newTotal: number; overPlan: boolean } {
  const total = milli(l.priorQty) + milli(l.quantity);
  // #2576 FR-WOS-015: a section's own allocation is a second check beside the work order's; the stricter applies.
  const overSectionPlan = l.sectionPlanQty != null && milli(l.sectionPriorQty ?? 0) + milli(l.quantity) > milli(l.sectionPlanQty);
  return { newTotal: total / 1000, overPlan: total > milli(l.planQty) || overSectionPlan };
}

/** #3098: the figure came from nowhere (no plan line, no allowance), so the line is "no plan yet", not "over plan". The reason is still asked. */
export const hasNoPlan = (source: PlanSource | null | undefined): boolean => source === 'none';

export type DraftLineError = 'quantityRequired' | 'reasonRequired' | 'reasonTooLong';

/** Per-line form errors keyed by line index (AC-MRQ-001): an over-plan line needs a 1–500 character reason. */
export function draftLineErrors(
  lines: Array<MaterialRequestLineInput & { planQty: number; priorQty: number; sectionPlanQty?: number | null; sectionPriorQty?: number | null }>,
): Record<number, DraftLineError> {
  const out: Record<number, DraftLineError> = {};
  lines.forEach((l, i) => {
    const reason = (l.overPlanReason ?? '').trim();
    if (!(l.quantity > 0)) out[i] = 'quantityRequired';
    else if (reason.length > 500) out[i] = 'reasonTooLong';
    else if (linePlanStatus(l).overPlan && reason.length === 0) out[i] = 'reasonRequired';
  });
  return out;
}

export type MaterialRequestRefusal =
  | 'sodAuthor' | 'sodTwice' | 'outOfOrder' | 'notApprover' | 'reasonRequired' | 'overPlanReason' | 'noPlanReason' | 'cutoff'
  | 'neededBy' | 'noChain' | 'sourceRequired' | 'noDestination' | 'notKeeper' | 'notPending' | 'notDraft'
  | 'notAuthor' | 'workOrder' | 'standIn' | 'adminOnly' | 'notPinned' | 'pinForbidden' | 'pinInvalid' | 'notJobRole' | 'jobRoleOff' | 'jobRoleUnknown' | 'invalid' | 'notFound' | 'destination' | 'manyDestinations' | 'section' | 'sectionLocked' | 'unknown';

const REFUSALS: Array<[string, MaterialRequestRefusal]> = [
  ['MRQ_SOD_AUTHOR', 'sodAuthor'], ['MRQ_SOD_TWICE', 'sodTwice'], ['MRQ_OUT_OF_ORDER', 'outOfOrder'],
  ['MRQ_NOT_APPROVER', 'notApprover'], ['MRQ_NOT_JOB_ROLE', 'notJobRole'], ['MRQ_JOB_ROLE_OFF', 'jobRoleOff'], ['MRQ_JOB_ROLE_UNKNOWN', 'jobRoleUnknown'], ['MRQ_REASON_REQUIRED', 'reasonRequired'], ['MRQ_OVER_PLAN_REASON', 'overPlanReason'], ['MRQ_NO_PLAN_REASON', 'noPlanReason'],
  ['MRQ_CUTOFF', 'cutoff'], ['MRQ_NEEDED_BY', 'neededBy'], ['MRQ_NO_CHAIN', 'noChain'], ['MRQ_SOURCE_REQUIRED', 'sourceRequired'],
  ['MRQ_NO_DESTINATION', 'noDestination'], ['MRQ_MANY_DESTINATIONS', 'manyDestinations'], ['STK_NOT_KEEPER', 'notKeeper'], ['MRQ_NOT_PENDING', 'notPending'],
  ['MRQ_NOT_DRAFT', 'notDraft'], ['MRQ_NOT_AUTHOR', 'notAuthor'], ['MRQ_WORK_ORDER', 'workOrder'], ['MRQ_STAND_IN', 'standIn'],
  ['MRQ_ADMIN_ONLY', 'adminOnly'], ['MRQ_NOT_PINNED', 'notPinned'], ['MRQ_PIN_FORBIDDEN', 'pinForbidden'], ['MRQ_PIN_INVALID', 'pinInvalid'],
  ['MRQ_INVALID', 'invalid'], ['MRQ_NOT_FOUND', 'notFound'], ['MRQ_DESTINATION', 'destination'],
  ['MRQ_SECTION_LOCKED', 'sectionLocked'], ['MRQ_SECTION', 'section'],
];

/** Maps a database refusal to a stable key the screen translates. The code the refusal names is the contract, not its wording. */
export function materialRequestRefusal(err: unknown): MaterialRequestRefusal {
  const code = parseRefusal(err)?.code;
  return REFUSALS.find(([known]) => known === code)?.[1] ?? 'unknown';
}

// ── reads ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface RequestDbRow {
  id: string; number: string; work_order_id: string; project_id: string; section_id: string | null; to_warehouse_id: string | null; needed_by: string;
  note: string | null; status: string; round: number; created_by: string; created_at: string; submitted_at: string | null;
  transfer_document_id: string | null; transfer_cancelled: boolean; manifest_number: string | null;
}

const REQUEST_COLUMNS =
  'id, number, work_order_id, project_id, section_id, to_warehouse_id, needed_by, note, status, round, created_by, created_at, submitted_at, transfer_document_id, transfer_cancelled, manifest_number';

const toRow = (r: RequestDbRow): MaterialRequestRow => ({
  id: r.id, number: r.number, workOrderId: r.work_order_id, projectId: r.project_id, sectionId: r.section_id ?? null, toWarehouseId: r.to_warehouse_id,
  neededBy: r.needed_by, note: r.note, status: r.status as MaterialRequestStatus, round: r.round, createdBy: r.created_by,
  createdAt: r.created_at, submittedAt: r.submitted_at, transferDocumentId: r.transfer_document_id, transferCancelled: r.transfer_cancelled, manifestNumber: r.manifest_number ?? null,
});

type DbResult<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>;
const fail = (error: { message: string; code?: string }): never => { throw toAppError(error); };

export const MATERIAL_REQUEST_PAGE_SIZE = 50;

export interface MaterialRequestFilter {
  workOrderId?: string;
  statuses?: MaterialRequestStatus[];
  neededFrom?: string;
  neededTo?: string;
  cursor?: { createdAt: string; id: string } | null;
}

/** The My work list's search is server-side so a later numbered page remains findable. */
export interface MaterialRequestPageFilter extends Omit<MaterialRequestFilter, 'cursor'> {
  search?: string;
}

/** A request with its work order's number and title, read in the same request. */
export type MaterialRequestListRow = MaterialRequestRow & { workOrder: { wo_number: string | null; title: string } | null };

const WORK_ORDER_MATCH_EMBEDS = ', wo_number_match:work_orders(wo_number), wo_title_match:work_orders(title)';
const WORK_ORDER_DISPLAY_EMBED = 'work_order:work_orders(wo_number, title)';

function withListFilters<Q extends {
  eq: (column: string, value: string) => Q;
  in: (column: string, values: string[]) => Q;
  gte: (column: string, value: string) => Q;
  lte: (column: string, value: string) => Q;
}>(q: Q, f: MaterialRequestPageFilter): Q {
  let out = q;
  if (f.workOrderId) out = out.eq('work_order_id', f.workOrderId);
  if (f.statuses?.length) out = out.in('status', f.statuses);
  if (f.neededFrom) out = out.gte('needed_by', f.neededFrom);
  if (f.neededTo) out = out.lte('needed_by', f.neededTo);
  return out;
}

function withSearch<Q extends {
  ilike: (column: string, pattern: string) => Q;
  or: (filter: string) => Q;
}>(q: Q, search?: string): Q {
  const term = search?.trim();
  if (!term) return q;
  const pattern = likeAny(term);
  // Search aliases project only their matching fields while the real work_order embed remains
  // complete for its displayed number and title.
  return q.ilike('wo_number_match.wo_number', likeContains(term))
    .ilike('wo_title_match.title', likeContains(term))
    .or(`number.ilike.${pattern},wo_number_match.not.is.null,wo_title_match.not.is.null`);
}

/** FR-MRQ-019: newest first, stable on (created_at, id), one bounded page plus a keyset cursor. */
export async function listMaterialRequests(f: MaterialRequestFilter): Promise<{ rows: MaterialRequestListRow[]; nextCursor: { createdAt: string; id: string } | null }> {
  let q = supabase.from('material_requests').select(`${REQUEST_COLUMNS}, ${WORK_ORDER_DISPLAY_EMBED}`);
  if (f.workOrderId) q = q.eq('work_order_id', f.workOrderId);
  if (f.statuses?.length) q = q.in('status', f.statuses);
  if (f.neededFrom) q = q.gte('needed_by', f.neededFrom);
  if (f.neededTo) q = q.lte('needed_by', f.neededTo);
  if (f.cursor) q = q.or(`created_at.lt.${f.cursor.createdAt},and(created_at.eq.${f.cursor.createdAt},id.lt.${f.cursor.id})`);
  const { data, error } = await (q.order('created_at', { ascending: false }).order('id', { ascending: false })
    .limit(MATERIAL_REQUEST_PAGE_SIZE + 1) as DbResult<Array<RequestDbRow & { work_order: MaterialRequestListRow['workOrder'] }>>);
  if (error) fail(error);
  const all = (data ?? []).map((r) => ({ ...toRow(r), workOrder: r.work_order ?? null }));
  const rows = all.slice(0, MATERIAL_REQUEST_PAGE_SIZE);
  const last = rows[rows.length - 1];
  return { rows, nextCursor: all.length > MATERIAL_REQUEST_PAGE_SIZE && last ? { createdAt: last.createdAt, id: last.id } : null };
}

/** One numbered page for My work lists; search and filters run before the offset and sentinel. */
export async function listMaterialRequestPage(
  f: MaterialRequestPageFilter,
  page = 1,
  pageSize = MATERIAL_REQUEST_PAGE_SIZE,
): Promise<{ rows: MaterialRequestListRow[]; truncated: boolean }> {
  const offset = (Math.max(1, page) - 1) * pageSize;
  const columns = `${REQUEST_COLUMNS}, ${WORK_ORDER_DISPLAY_EMBED}${f.search?.trim() ? WORK_ORDER_MATCH_EMBEDS : ''}`;
  let q = withListFilters(supabase.from('material_requests').select(columns), f);
  q = withSearch(q, f.search);
  const { data, error } = await (q.order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(offset, offset + pageSize) as DbResult<Array<RequestDbRow & { work_order: MaterialRequestListRow['workOrder'] }>>);
  if (error) fail(error);
  const all = (data ?? []).map((r) => ({ ...toRow(r), workOrder: r.work_order ?? null }));
  return { rows: all.slice(0, pageSize), truncated: all.length > pageSize };
}

/** Exact count for the same filtered result as `listMaterialRequestPage`. */
export async function countMaterialRequests(f: MaterialRequestPageFilter = {}): Promise<number | undefined> {
  const columns = `id${f.search?.trim() ? WORK_ORDER_MATCH_EMBEDS : ''}`;
  let q = withListFilters(supabase.from('material_requests').select(columns, { count: 'exact', head: true }), f);
  q = withSearch(q, f.search);
  const { count, error } = await q;
  if (error) fail(error);
  return count ?? undefined;
}

/** The full filtered result for Export, keyset-scanned so the 1,000-row API cap cannot trim it. */
export async function listAllMaterialRequests(f: MaterialRequestPageFilter = {}): Promise<MaterialRequestListRow[]> {
  const columns = `${REQUEST_COLUMNS}, ${WORK_ORDER_DISPLAY_EMBED}${f.search?.trim() ? WORK_ORDER_MATCH_EMBEDS : ''}`;
  const rows = await fetchAllRowsByKeyset<RequestDbRow & { work_order: MaterialRequestListRow['workOrder'] }>(async (afterId, limit) => {
    let q = withListFilters(supabase.from('material_requests').select(columns), f);
    q = withSearch(q, f.search).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit) as DbResult<Array<RequestDbRow & { work_order: MaterialRequestListRow['workOrder'] }>>;
  });
  return rows
    .map((row) => ({ ...toRow(row), workOrder: row.work_order ?? null }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** A step as the approvals inbox needs it to name who decides next (#3568). */
export type MaterialRequestHeaderStep = Pick<MaterialRequestStep, 'round' | 'position' | 'role' | 'jobRole' | 'label' | 'status'>;
type HeaderStepDbRow = Omit<MaterialRequestHeaderStep, 'jobRole'> & { job_role: string | null };

/** A waiting request's header with its work order's number and title and its steps, as the approvals inbox lists it. */
export type MaterialRequestHeaderRow = MaterialRequestRow & { workOrder: { wo_number: string | null; title: string } | null; steps?: MaterialRequestHeaderStep[] };

/** The headers of many requests in one read per 100 ids (the approvals inbox; one read per row was 4 calls a row). The chunks are
 *  asked for together: a person with 300 waiting requests used to wait for three reads one after another. */
export async function listMaterialRequestHeaders(ids: string[]): Promise<MaterialRequestHeaderRow[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BY_IDS_CHUNK) chunks.push(ids.slice(i, i + BY_IDS_CHUNK));
  const pages = await Promise.all(chunks.map(async (chunk) => {
    const { data, error } = await (supabase.from('material_requests').select(`${REQUEST_COLUMNS}, work_order:work_orders(wo_number, title), `
        + 'steps:material_request_steps!material_request_steps_request_id_fkey(round, position, role, job_role, label, status)')
      .in('id', chunk).limit(BY_IDS_CHUNK) as DbResult<Array<RequestDbRow & { work_order: MaterialRequestHeaderRow['workOrder']; steps?: HeaderStepDbRow[] | null }>>);
    if (error) fail(error);
    return (data ?? []).map((r) => ({
      ...toRow(r), workOrder: r.work_order ?? null,
      steps: (r.steps ?? []).map(({ job_role, ...step }) => ({ ...step, jobRole: job_role ?? null })),
    }));
  }));
  return pages.flat();
}

type LineItemRow = { code: string; name: string; unit: { code: string } | null };
const lineItem = (i: LineItemRow | null | undefined) => ({ itemCode: i?.code ?? null, itemName: i?.name ?? null, unitCode: i?.unit?.code ?? null });

async function completeEmbedded<C>(list: C[] | null | undefined, page: (from: number, to: number) => DbResult<C[]>): Promise<C[]> {
  const rows = list ?? [];
  return rows.length < PAGE_SCAN_SIZE ? rows : fetchAllPages<C>(page);
}

/** One request with its lines, every step of every round and its history, in one read (each embedded table keeps its own RLS). */
export async function getMaterialRequest(id: string): Promise<MaterialRequestDetail | null> {
  const req = await (supabase.from('material_requests').select(`${REQUEST_COLUMNS}, borrowing, reservation_checked, `
      + 'work_order:work_orders!material_requests_work_order_id_fkey(wo_number, title), project:projects!material_requests_project_id_fkey(name, short_name), '
      + 'to_warehouse:stock_warehouses!material_requests_to_warehouse_id_fkey(code, name), '
      + 'lines:material_request_lines!material_request_lines_request_id_fkey(id, line_no, item_id, quantity, plan_qty, plan_source, prior_qty, over_plan_reason, reserved_use_qty, borrowed_qty, '
      + 'item:stock_items!material_request_lines_item_id_fkey(code, name, unit:stock_units!stock_items_unit_id_fkey(code))), '
      + 'steps:material_request_steps!material_request_steps_request_id_fkey(id, round, position, role, job_role, label, status, decided_by, acted_for, decided_at, reason), '
      + 'events:material_request_events!material_request_events_request_id_fkey(id, action, from_status, to_status, step_position, actor_id, acted_for, reason, created_at)')
    .eq('id', id)
    .order('line_no', { referencedTable: 'lines', ascending: true }).limit(200, { referencedTable: 'lines' }) // bounded: line_no is 1 to 200 and unique per request (migration 1000)
    .order('round', { referencedTable: 'steps', ascending: true }).order('position', { referencedTable: 'steps', ascending: true })
    .order('created_at', { referencedTable: 'events', ascending: true }).order('id', { referencedTable: 'events', ascending: true })
    .limit(1) as DbResult<Array<RequestDbRow & Record<'lines' | 'steps' | 'events', Array<Record<string, unknown>> | null> & {
      work_order?: MaterialRequestDetail['workOrder']; project?: MaterialRequestDetail['project']; to_warehouse?: MaterialRequestDetail['toWarehouse'];
      borrowing?: boolean | null; reservation_checked?: boolean | null;
    }>>);
  if (req.error) fail(req.error);
  const head = req.data?.[0];
  if (!head) return null;
  // The row cap also cuts an embedded list. A list that fills the page is read again page by page, so a short one costs no request.
  const steps = await completeEmbedded(head.steps, (from, to) => supabase.from('material_request_steps')
    .select('id, round, position, role, job_role, label, status, decided_by, acted_for, decided_at, reason').eq('request_id', id)
    .order('round', { ascending: true }).order('position', { ascending: true }).range(from, to) as DbResult<Array<Record<string, unknown>>>);
  const events = await completeEmbedded(head.events, (from, to) => supabase.from('material_request_events')
    .select('id, action, from_status, to_status, step_position, actor_id, acted_for, reason, created_at').eq('request_id', id)
    .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to) as DbResult<Array<Record<string, unknown>>>);
  return {
    ...toRow(head),
    workOrder: head.work_order ?? null, project: head.project ?? null, toWarehouse: head.to_warehouse ?? null,
    borrowing: head.reservation_checked === true ? {
      borrowing: head.borrowing === true,
      lines: (head.lines ?? []).map((l) => ({ itemId: String(l.item_id), reservedUseQty: String(l.reserved_use_qty), borrowedQty: String(l.borrowed_qty) })),
    } : null,
    lines: (head.lines ?? []).map((l) => ({
      id: String(l.id), lineNo: Number(l.line_no), itemId: String(l.item_id), quantity: Number(l.quantity),
      planQty: l.plan_qty == null ? null : Number(l.plan_qty), planSource: asPlanSource(l.plan_source), priorQty: l.prior_qty == null ? null : Number(l.prior_qty),
      overPlanReason: (l.over_plan_reason as string | null) ?? null,
      ...lineItem(l.item as LineItemRow | null | undefined),
    })),
    steps: steps.map((s) => ({
      id: String(s.id), round: Number(s.round), position: Number(s.position), role: s.role as Role, jobRole: (s.job_role as string | null) ?? null, label: String(s.label),
      status: s.status as StepStatus, decidedBy: (s.decided_by as string | null) ?? null, actedFor: (s.acted_for as string | null) ?? null,
      decidedAt: (s.decided_at as string | null) ?? null, reason: (s.reason as string | null) ?? null,
    })),
    events: events.map((e) => ({
      id: String(e.id), action: String(e.action), fromStatus: (e.from_status as string | null) ?? null, toStatus: (e.to_status as string | null) ?? null,
      stepPosition: e.step_position == null ? null : Number(e.step_position), actorId: (e.actor_id as string | null) ?? null,
      actedFor: (e.acted_for as string | null) ?? null, reason: (e.reason as string | null) ?? null, createdAt: String(e.created_at),
    })),
  };
}

/** FR-MRQ-017: open steps the caller may decide now (directly or as a stand-in), oldest first. */
export async function listWaitingForMe(): Promise<WaitingStep[]> {
  const { data, error } = await supabase.rpc('mrq_waiting_for_me');
  if (error) fail(error);
  return toWaitingSteps(data ?? []);
}

type WaitingStepRow = { request_id: string; step_position: number; role: string; job_role?: string | null; label: string; acting_for: string | null; submitted_at: string };
/** The rows of `mrq_waiting_for_me()` as the screen holds them, oldest first (also what the Approvals inbox reads once for every kind). */
export function toWaitingSteps(data: WaitingStepRow[]): WaitingStep[] {
  return data
    .map((w) => ({
      requestId: w.request_id, stepPosition: w.step_position, role: w.role as Role, jobRole: w.job_role ?? null, label: w.label,
      actingFor: w.acting_for, submittedAt: w.submitted_at,
    }))
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.requestId.localeCompare(b.requestId));
}

/** FR-MRQ-002: plan and already-requested per item on a work order (the figures submit snapshots). */
export async function getLinePlans(workOrderId: string, itemIds: string[], excludeRequestId?: string | null): Promise<LinePlan[]> {
  if (itemIds.length === 0) return [];
  const { data, error } = await supabase.rpc('mrq_plan_for', {
    p_work_order_id: workOrderId, p_item_ids: itemIds, ...(excludeRequestId ? { p_exclude_request: excludeRequestId } : {}),
  });
  if (error) fail(error);
  return (data ?? []).map((p) => ({ itemId: p.item_id, planQty: Number(p.plan_qty), priorQty: Number(p.prior_qty), planSource: asPlanSource(p.plan_source) }));
}

/** One earlier request that counts toward "already requested" (pending or approved) for an item on a work order. */
export interface PriorRequestLine { requestId: string; number: string; status: MaterialRequestStatus; quantity: number; neededBy: string }

/**
 * The requests behind the "already requested" figure for ONE item on a work order: the pending and approved ones (the same
 * statuses `mrq_prior_quantity` counts), newest first. Reads are RLS-scoped; the figure also includes stock already sent to the
 * work order, which is not a request and is not listed here.
 */
export async function listPriorRequestLines(workOrderId: string, itemId: string, excludeRequestId?: string | null): Promise<PriorRequestLine[]> {
  const rows = await fetchAllPages((from, to) => supabase
    .from('material_request_lines')
    .select('quantity, material_requests!inner(id, number, status, needed_by, work_order_id, created_at)')
    .eq('item_id', itemId)
    .eq('material_requests.work_order_id', workOrderId)
    .in('material_requests.status', ['pending', 'approved'])
    .order('id').range(from, to) as DbResult<Array<{
      quantity: number | string;
      material_requests: { id: string; number: string; status: MaterialRequestStatus; needed_by: string; created_at: string };
    }>>);
  return rows
    .filter((l) => l.material_requests.id !== excludeRequestId)
    .sort((a, b) => b.material_requests.created_at.localeCompare(a.material_requests.created_at))
    .map((l) => ({ requestId: l.material_requests.id, number: l.material_requests.number, status: l.material_requests.status, quantity: Number(l.quantity), neededBy: l.material_requests.needed_by }));
}

export interface RequestPurchaseLine { procurementId: string; number: string; status: string; neededBy: string | null; stockItemId: string; quantity: number; sameWorkOrder: boolean }

/**
 * #3589: purchase lines that order one of a request's items on its project, read through the price-masked views only
 * (`procurement_items_masked`, `procurements_masked`, 2700), so no price or total is read. The views decide who sees a line
 * (an Engineer sees only purchases they asked for). A line that names the request's work order is marked `sameWorkOrder`;
 * a line that names none is kept, because the masked purchase view does not carry the purchase's own work order.
 * A line naming another work order is left out.
 */
export async function listRequestPurchaseLines(projectId: string, workOrderId: string, itemIds: string[]): Promise<RequestPurchaseLine[]> {
  if (itemIds.length === 0) return [];
  const lines = await fetchAllPages((from, to) => supabase
    .from('procurement_items_masked')
    .select('id, procurement_id, stock_item_id, work_order_id, quantity')
    .in('stock_item_id', itemIds).or(`work_order_id.eq.${workOrderId},work_order_id.is.null`)
    .order('id').range(from, to) as DbResult<Array<{ id: string; procurement_id: string; stock_item_id: string; work_order_id: string | null; quantity: number | string }>>);
  const ids = [...new Set(lines.map((l) => l.procurement_id))];
  if (ids.length === 0) return [];
  const heads = new Map<string, { pr_number: string | null; po_number: string | null; title: string | null; status: string; needed_by: string | null }>();
  for (let i = 0; i < ids.length; i += BY_IDS_CHUNK) {
    const { data, error } = await supabase.from('procurements_masked').select('id, pr_number, po_number, title, status, needed_by').eq('project_id', projectId).in('id', ids.slice(i, i + BY_IDS_CHUNK)).limit(BY_IDS_CHUNK);
    if (error) fail(error);
    for (const h of data ?? []) if (h.id) heads.set(h.id, { pr_number: h.pr_number, po_number: h.po_number, title: h.title, status: String(h.status), needed_by: h.needed_by });
  }
  return lines.flatMap((l) => {
    const h = heads.get(l.procurement_id);
    return h ? [{ procurementId: l.procurement_id, number: h.po_number ?? h.pr_number ?? h.title ?? '—', status: h.status, neededBy: h.needed_by, stockItemId: l.stock_item_id, quantity: Number(l.quantity), sameWorkOrder: l.work_order_id === workOrderId }] : [];
  });
}

export async function listApprovalChain(): Promise<ChainStep[]> {
  const { data, error } = await supabase.from('approval_chain_steps').select('id, position, role, job_role, label, only_over_plan')
    .order('position', { ascending: true }).limit(10); // bounded: position is 1 to 10 and unique per organisation (migration 1000)
  if (error) fail(error);
  return (data ?? []).map((s) => ({ id: s.id, position: s.position, role: s.role, jobRole: s.job_role ?? null, label: s.label, onlyOverPlan: s.only_over_plan }));
}

/** Every material-request setting in one read of the org's one row (absent row = defaults); the screens share it through one query. */
export interface MaterialRequestSettings {
  cutoff: string | null;
  /** Days ahead of today the earliest request may be needed (0 = today). */
  minLeadDays: number;
  deliveryNote: DeliveryNoteSettings;
  usageThresholds: UsageThresholds;
  approverInbox: boolean;
  usageInstalledSource: UsageInstalledSource;
}

export async function getMaterialRequestSettings(): Promise<MaterialRequestSettings> {
  const { data, error } = await (supabase.from('material_request_settings')
    .select('cutoff_time, min_lead_days, delivery_note_enabled, delivery_note_signature_blocks, usage_warn_pct_1, usage_warn_pct_2, approver_inbox, usage_installed_source')
    .limit(1) as DbResult<Array<{
      cutoff_time: string | null; min_lead_days: number | null; delivery_note_enabled: boolean | null; delivery_note_signature_blocks: string[] | null;
      usage_warn_pct_1: number | string | null; usage_warn_pct_2: number | string | null; approver_inbox: boolean | null; usage_installed_source: string | null;
    }>>);
  if (error) fail(error);
  const r = data?.[0];
  const n = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
  return {
    cutoff: r?.cutoff_time ?? null,
    minLeadDays: r?.min_lead_days ?? 0,
    deliveryNote: { enabled: Boolean(r?.delivery_note_enabled), signatureBlocks: r?.delivery_note_signature_blocks?.length ? r.delivery_note_signature_blocks : DEFAULT_DELIVERY_NOTE_SIGNATURE_BLOCKS },
    usageThresholds: { pct1: n(r?.usage_warn_pct_1), pct2: n(r?.usage_warn_pct_2) },
    approverInbox: r?.approver_inbox ?? false,
    usageInstalledSource: r?.usage_installed_source === 'stock_issues' ? 'stock_issues' : 'site_reports',
  };
}

export const getMaterialRequestCutoff = async (): Promise<string | null> => (await getMaterialRequestSettings()).cutoff;

export interface DeliveryNoteSettings {
  enabled: boolean;
  signatureBlocks: string[];
}

export const DEFAULT_DELIVERY_NOTE_SIGNATURE_BLOCKS = ['Dispatched by', 'Delivered by', 'Received by'];

export const getDeliveryNoteSettings = async (): Promise<DeliveryNoteSettings> => (await getMaterialRequestSettings()).deliveryNote;

export const getUsageThresholds = async (): Promise<UsageThresholds> => (await getMaterialRequestSettings()).usageThresholds;

export async function listStandIns(): Promise<StandIn[]> {
  const data = await fetchAllPages<Record<string, string | null>>((from, to) => supabase.from('approval_stand_ins').select('id, delegator_id, stand_in_id, starts_on, ends_on, revoked_at')
    .order('starts_on', { ascending: false }).order('id', { ascending: true }).range(from, to) as DbResult<Array<Record<string, string | null>>>);
  return data.map((s) => ({
    id: String(s.id), delegatorId: String(s.delegator_id), standInId: String(s.stand_in_id), startsOn: String(s.starts_on),
    endsOn: String(s.ends_on), revokedAt: s.revoked_at ?? null,
  }));
}

/** #2598: the pins set on one project, by chain position. */
export async function listStepPins(projectId: string): Promise<StepPin[]> {
  const { data, error } = await supabase.from('approval_step_pins').select('position, role, job_role, approver_id').eq('project_id', projectId)
    .order('position', { ascending: true }).limit(10); // bounded: position is 1 to 10 and unique per project (migration 1045)
  if (error) fail(error);
  return (data ?? []).map((p) => ({ position: p.position, role: p.role, jobRole: p.job_role ?? null, approverId: p.approver_id }));
}

// ── writes (one RPC each) ─────────────────────────────────────────────────────────────────────────────────────

const toLinesJson = (lines: MaterialRequestLineInput[]): Json =>
  lines.map((l) => ({ item_id: l.itemId, quantity: l.quantity, over_plan_reason: l.overPlanReason }));

/**
 * FR-MRQ-001/004: create (id null) or edit a draft; a replayed create with the same client id returns the first.
 * `openedLineIds` = the draft's line ids as the form started from them: the database refuses an older copy (SAV_CHANGED, #3797).
 */
export async function saveMaterialRequestDraft(id: string | null, header: MaterialRequestHeader, lines: MaterialRequestLineInput[], clientRequestId?: string, openedLineIds?: readonly string[]): Promise<string> {
  const { data, error } = await supabase.rpc('mrq_save_draft', {
    p_request_id: nullableArg(id),
    p_header: { work_order_id: header.workOrderId, needed_by: nullableArg(header.neededBy), to_warehouse_id: nullableArg(header.toWarehouseId), note: nullableArg(header.note), ...(header.sectionId ? { section_id: header.sectionId } : {}) },
    p_lines: toLinesJson(lines),
    p_client_request_id: nullableArg(clientRequestId ?? null),
    ...(openedLineIds ? { p_expected_line_ids: [...openedLineIds] } : {}),
  });
  if (error) fail(error);
  return String(data);
}

export async function submitMaterialRequest(id: string, clientRequestId?: string): Promise<void> {
  const { error } = await supabase.rpc('mrq_submit', { p_request_id: id, p_client_request_id: clientRequestId });
  if (error) fail(error);
}

export async function decideMaterialRequestStep(
  id: string, stepPosition: number, decision: StepDecision, opts: { reason?: string | null; sourceWarehouseId?: string | null } = {},
): Promise<void> {
  const { error } = await supabase.rpc('mrq_decide_step', {
    p_request_id: id, p_step_position: stepPosition, p_decision: decision,
    p_reason: nullableArg(opts.reason ?? null), p_source_warehouse_id: nullableArg(opts.sourceWarehouseId ?? null),
  });
  if (error) fail(error);
}

export async function cancelMaterialRequest(id: string, reason?: string | null): Promise<void> {
  const { error } = await supabase.rpc('mrq_cancel', { p_request_id: id, p_reason: reason ?? undefined });
  if (error) fail(error);
}

export async function retryMaterialRequestTransfer(id: string, sourceWarehouseId: string): Promise<string> {
  const { data, error } = await supabase.rpc('mrq_retry_transfer', { p_request_id: id, p_source_warehouse_id: sourceWarehouseId });
  if (error) fail(error);
  return String(data);
}

export async function setMaterialRequestManifestNumber(id: string, manifest: string): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_manifest_number', { p_request: id, p_manifest: manifest.trim() });
  if (error) fail(error);
}

/** `openedStepIds` = the chain's step ids as the editor started from them: the database refuses an older copy (SAV_CHANGED, #3797). */
export async function setApprovalChain(steps: ChainStepInput[], openedStepIds?: readonly string[]): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_chain', {
    p_steps: steps.map((s) => (s.jobRole
      ? { job_role: s.jobRole, label: s.label, only_over_plan: s.onlyOverPlan }
      : { role: s.role, label: s.label, only_over_plan: s.onlyOverPlan })),
    ...(openedStepIds ? { p_expected_step_ids: [...openedStepIds] } : {}),
  });
  if (error) fail(error);
}

/** FR-MRI-001: whether open steps notify their approvers and list in the approvals inbox. Absent row = off. */
export const getApproverInboxSetting = async (): Promise<boolean> => (await getMaterialRequestSettings()).approverInbox;

export async function setApproverInboxSetting(on: boolean): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_approver_inbox', { p_on: on });
  if (error) fail(error);
}

export async function setMaterialRequestCutoff(cutoff: string | null): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_cutoff', { p_cutoff: nullableArg(cutoff) });
  if (error) fail(error);
}

export async function setMaterialRequestMinLead(days: number): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_min_lead', { p_days: days });
  if (error) fail(error);
}

export async function setDeliveryNoteSettings(enabled: boolean, signatureBlocks: string[]): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_delivery_note_settings', {
    p_enabled: enabled,
    p_signature_blocks: signatureBlocks,
  });
  if (error) fail(error);
}

export async function setUsageThresholds(th: UsageThresholds): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_usage_thresholds', { p_pct_1: nullableArg(th.pct1), p_pct_2: nullableArg(th.pct2) });
  if (error) fail(error);
}

export async function setStandIn(s: { delegatorId: string; standInId: string; startsOn: string; endsOn: string }): Promise<string> {
  const { data, error } = await supabase.rpc('mrq_set_stand_in', {
    p_delegator_id: s.delegatorId, p_stand_in_id: s.standInId, p_starts_on: s.startsOn, p_ends_on: s.endsOn,
  });
  if (error) fail(error);
  return String(data);
}

export async function revokeStandIn(id: string): Promise<void> {
  const { error } = await supabase.rpc('mrq_revoke_stand_in', { p_id: id });
  if (error) fail(error);
}

/** #2598: pin one chain step on a project to a named person, or clear it with a null approver. */
export async function setStepPin(projectId: string, position: number, approverId: string | null): Promise<void> {
  const { error } = await supabase.rpc('mrq_set_step_pin', {
    p_project_id: projectId, p_position: position, p_approver_id: approverId as string,
  });
  if (error) fail(error);
}

/** What counts as installed for the usage warning (1861): validated site reports, or storekeeper issues to the work order. */
export type UsageInstalledSource = 'site_reports' | 'stock_issues';
export const getUsageInstalledSource = async (): Promise<UsageInstalledSource> => (await getMaterialRequestSettings()).usageInstalledSource;
export async function setUsageInstalledSource(source: UsageInstalledSource): Promise<void> {
  const { error } = await supabase.rpc('set_usage_installed_source', { p_source: source });
  if (error) fail(error);
}

/** The installed-material warnings recorded on a work order, for its card (spec FR-UW-006). */
export interface InstalledUsageWarning { itemId: string; itemName: string; unit: string; installedQty: number; planQty: number; threshold: number }
export async function listInstalledUsageWarnings(workOrderId: string): Promise<InstalledUsageWarning[]> {
  const data = await fetchAllPages((from, to) => supabase.from('material_installed_usage_alerts')
    .select('item_id, installed_qty, plan_qty, pct, stock_items(name, stock_units(code))').eq('work_order_id', workOrderId).eq('kind', 'installed_usage').order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
  return data.map((r) => ({
    itemId: r.item_id, itemName: r.stock_items?.name ?? '', unit: r.stock_items?.stock_units?.code ?? '',
    installedQty: Number(r.installed_qty), planQty: Number(r.plan_qty), threshold: Number(r.pct),
  }));
}
