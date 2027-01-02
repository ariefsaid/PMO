import { supabase } from '@/src/lib/supabase/client';
import { assertWriteLanded, toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset, mapBounded } from '@/src/lib/pagedRead';
import type { Tables } from '@/src/lib/supabase/database.types';
import type { TaxTreatment } from '@/src/lib/db/procurementLifecycle';

const ELIGIBILITY_CHUNK = 100;

/**
 * Work-order DAL (#566, over migrations `0193` + `0197`).
 *
 * A work order is the CLIENT's inbound purchase order for a scoped activity inside a project's
 * commitment — REVENUE side. The sum of issued work orders is the DRAWDOWN against
 * `projects.contract_value`, and maximising that drawdown is the PM's job (OD-WO-2 / OD-CR-13).
 *
 * ⛔ THE WRITE TOPOLOGY IS NOT SYMMETRIC, and every asymmetry is a control:
 *
 *   • CREATE is a plain INSERT — but only over the granted column list (`0193 §5`). `status`,
 *     `wo_number` and every witness/stamp column are withheld from the grant AND refused by the
 *     origination guard, so this module never sends them.
 *   • BODY EDIT is a plain UPDATE over a SHORTER list: `0197 §5(a)` REVOKED `order_value`,
 *     `tax_treatment` and `tax_amount` from the client UPDATE grant, because promoting the tax
 *     basis into an input of the over-commit control changed its threat model. Sending any of
 *     them here is a `42501`, and it is meant to be.
 *   • VALUE + BASIS travel TOGETHER through `set_work_order_value` — the sole witnessed writer.
 *     Whoever last moved any part of the figure the drawdown computes from is the person the
 *     issue SoD then asks about.
 *   • STATUS moves only through `transition_work_order`.
 *
 * org_id is NEVER sent from the client: the column default + `stamp_org_id` put the caller's real
 * org on the row, RLS scopes every read, and both definer RPCs re-assert org internally.
 */

export type WorkOrderValueAuthor = Pick<Tables<'profiles'>, 'role' | 'manager_id' | 'status'>;
export type WorkOrderRow = Tables<'work_orders'> & { value_author?: WorkOrderValueAuthor | null; issue_eligibility?: string | null };
export type WorkOrderStatus = WorkOrderRow['status'];

/** Shape of a PostgREST/Postgres error we surface (only the fields we read). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
}

/**
 * Throws an `AppError` preserving the verbatim message AND the Postgres error `code`, so the UI
 * can classify the toast via `classifyMutationError`. The codes this surface actually produces:
 * `42501` (RLS / role gate / SoD refusal / post-Draft freeze), `P0001` (illegal transition, a
 * missing or unwanted over-commit acknowledgement, a missing tax basis), `23514` (a value or tax
 * amount outside its CHECK), `P0002` (row vanished under the caller).
 */
function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/**
 * The create body — exactly the columns `0193 §5`'s INSERT grant admits, minus the ones the
 * origination guard refuses. `currency` is the parent project's (#3175): `stamp_currency` fills an
 * unstated one from the ORG, which `check_work_order_project_currency` refuses for a project in
 * another currency (23514), so the create states it. Omitted, the org's is stamped as before.
 *
 * ⚑ `taxTreatment` and `taxAmount` are REQUIRED, not optional-with-a-default. Both columns are
 * NOT NULL with no DB default precisely so an omission is a hard error rather than a silently
 * wrong basis (`0193 §1`). ⚑ OD-TAX-1 does NOT forbid pre-selection — it rules the org-wide
 * `default_tax_treatment` "pre-selects only", the stored per-row value staying authoritative.
 * Nothing pre-selects today because that column does not exist yet (#548 adds it).
 */
export interface WorkOrderInput {
  title: string;
  clientPoNumber: string | null;
  description: string | null;
  orderValue: number;
  taxTreatment: TaxTreatment;
  taxAmount: number;
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
  orderDate: string | null;
  startDate: string | null;
  endDate: string | null;
  areaId?: string | null;
  groupId?: string | null;
  /** #3952: written through `set_work_order_type_short_name`. `undefined` leaves a column alone, `null` clears it. */
  shortName?: string | null;
  workOrderTypeId?: string | null;
  currency?: string;
}

/**
 * The editable body — `0197 §5(a)`'s UPDATE grant verbatim, minus `tax_rate`/`tax_template`
 * (descriptive, no form collects them yet). Money and its basis are NOT here by design: they move
 * through `setWorkOrderValue`. `0193 §4` freezes every one of these columns the moment the row
 * leaves Draft, so the UI offers this form on Drafts only.
 */
export interface WorkOrderPatch {
  title: string;
  clientPoNumber: string | null;
  description: string | null;
  orderDate: string | null;
  startDate: string | null;
  endDate: string | null;
  areaId?: string | null;
  groupId?: string | null;
  shortName?: string | null;
  workOrderTypeId?: string | null;
}

/** The value + the basis that describes it — always written as one call (`0197 §5`). */
export interface SetWorkOrderValueInput {
  id: string;
  value: number;
  taxTreatment: TaxTreatment;
  taxAmount: number;
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
}

/**
 * `get_project_drawdown`'s row, with the numerics normalised to `number`.
 *
 * `basis` is returned by the RPC rather than inferred: both sides are converted to NET before the
 * comparison, so the figures are basis-independent and the over-commit trigger point is correct in
 * BOTH directions (`0197 §3`). OD-TAX-1 requires the label be rendered, never assumed.
 */
export interface ProjectDrawdown {
  /** Issued + Closed, net of tax. The PM's headline number. */
  committed: number;
  /** Draft only, net of tax — reported separately so drafts never pollute the headline. */
  draft: number;
  /** `projects.contract_value`, net of tax. The ceiling the work orders draw against. */
  ceiling: number;
  currency: string;
  /** The basis every figure above is stated on. `'net'` today. */
  basis: string;
}

/**
 * The legal (from → to) map, mirroring the `v_legal` literal inside `transition_work_order`
 * (`0193 §8`). `Closed` and `Cancelled` are TERMINAL — which is also what makes `issued_at` a
 * once-only stamp. This is a UX projection; the RPC is the authority.
 */
export const LEGAL_WORK_ORDER_TRANSITIONS: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  Draft: ['Issued', 'Cancelled'],
  Issued: ['Closed', 'Cancelled'],
  Closed: [],
  Cancelled: [],
};

/** True when (from → to) is in the map above and is not a no-op. Mirrors the RPC's legality test. */
export function isLegalWorkOrderTransition(from: WorkOrderStatus, to: WorkOrderStatus): boolean {
  if (from === to) return false;
  return LEGAL_WORK_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Does this failure mean "you may do this, but you must say so out loud"?
 *
 * `transition_work_order` refuses an over-ceiling issue with `P0001` and a message that NAMES the
 * candidate total, the ceiling and what is already committed — deliberately, because the fix is a
 * human decision rather than a retry. The UI needs to tell that refusal apart from the other
 * `P0001`s on the same call (an illegal transition; an acknowledgement attached where none is
 * wanted), so it can offer the acknowledgement path instead of a dead-end toast.
 *
 * ⚑ THIS MATCHES ON THE SERVER'S MESSAGE TEXT, and that coupling is deliberate rather than
 * overlooked: the RPC returns one errcode for three distinct refusals, so the text is the only
 * discriminator available without a schema change. The substring chosen is the ruling's own phrase
 * ("must be acknowledged explicitly"), not incidental wording. ⚑ AND THE FAILURE MODE IS
 * DEGRADATION, NOT BREAKAGE: if the message ever changes, this returns false and the caller falls
 * back to showing the server's message verbatim — which itself instructs the reader to re-issue
 * with the acknowledgement. Nothing is auto-retried and nothing is silently swallowed either way.
 */
export function isOverCommitmentRefusal(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : '';
  return code === 'P0001' && message.includes('must be acknowledged explicitly');
}

/** Attach only the caller's advisory issue decision; unreadable decisions fail closed. */
async function issueEligibilityMap(ids: string[], client: typeof supabase = supabase): Promise<Map<string, string>> {
  const decisions = new Map<string, string>();
  if (ids.length === 0) return decisions;
  // Chunked so no response passes db-max-rows; a failed chunk fails closed for its own ids only.
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ELIGIBILITY_CHUNK) chunks.push(ids.slice(i, i + ELIGIBILITY_CHUNK));
  await mapBounded(chunks, 4, async (chunk) => {
    try {
      const { data, error } = await client.rpc('work_order_issue_eligibility', { p_ids: chunk });
      if (!error) for (const item of data ?? []) decisions.set(item.work_order_id, item.reason);
    } catch {
      // Keep the register readable; missing eligibility never enables Issue.
    }
  });
  return decisions;
}

async function attachIssueEligibility(rows: WorkOrderRow[]): Promise<WorkOrderRow[]> {
  const ids = rows.filter((row) => row.status === 'Draft').map((row) => row.id);
  const decisions = await issueEligibilityMap(ids);
  return rows.map((row) => row.status === 'Draft'
    ? { ...row, issue_eligibility: decisions.get(row.id) ?? null }
    : row);
}

/**
 * Every work order on a project, newest first. org_id is NEVER sent — `work_orders_select`
 * (`org_id = auth_org_id() AND is_active_member()`) scopes the rows.
 */
export async function listProjectWorkOrders(projectId: string): Promise<WorkOrderRow[]> {
  // Complete keyset scan, then newest first in memory.
  const rows = await fetchAllRowsByKeyset<WorkOrderRow>(async (afterId, limit) => {
    let q = supabase
      .from('work_orders')
      .select('*, value_author:profiles!work_orders_order_value_set_by_fkey(role,manager_id,status)')
      .eq('project_id', projectId)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return attachIssueEligibility(rows);
}

/** What a screen needs to name an order: its number and title. */
export type WorkOrderName = { id: string; wo_number: string | null; title: string };

/** One project's orders as names only: no money, no author join and no eligibility lookup. Order is not promised. */
export async function listProjectWorkOrderNames(projectId: string): Promise<WorkOrderName[]> {
  return fetchAllRowsByKeyset<WorkOrderName>(async (afterId, limit) => {
    let q = supabase.from('work_orders').select('id, wo_number, title').eq('project_id', projectId).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
}

/** The numbers of the listed orders only. An order the reader may not see is simply missing. */
export async function listWorkOrderNumbersByIds(ids: readonly string[]): Promise<Array<Pick<WorkOrderName, 'id' | 'wo_number'>>> {
  if (ids.length === 0) return [];
  return fetchAllRowsByKeyset<Pick<WorkOrderName, 'id' | 'wo_number'>>(async (afterId, limit) => {
    let q = supabase.from('work_orders').select('id, wo_number').in('id', [...ids]).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
}

/**
 * The status of every work order on several projects, in ONE paged read, for a screen that only needs to know
 * whether a project has an order it can use. Per project, newest first (the order `listProjectWorkOrders` gives).
 * Every asked project has an entry, `[]` when it has no order. RLS scopes the rows.
 */
export async function listWorkOrderStatusesByProject(projectIds: string[]): Promise<Record<string, Array<{ id: string; status: string }>>> {
  type Raw = { id: string; status: string; project_id: string; created_at: string };
  const byProject: Record<string, Array<{ id: string; status: string }>> = Object.fromEntries(projectIds.map((id) => [id, []]));
  if (projectIds.length === 0) return byProject;
  const rows = await fetchAllRowsByKeyset<Raw>(async (afterId, limit) => {
    let q = supabase.from('work_orders').select('id, status, project_id, created_at').in('project_id', projectIds).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  for (const row of rows) byProject[row.project_id]?.push({ id: row.id, status: row.status });
  return byProject;
}

/** A work order as the cross-project list shows it: what to find and open it by, and its value as the record page reads it. */
export interface WorkOrderListRow {
  id: string;
  wo_number: string | null;
  title: string;
  status: WorkOrderStatus;
  project_id: string;
  start_date: string | null;
  end_date: string | null;
  order_value: number | null;
  currency: string;
  project_name: string | null;
}

/**
 * Every work order the reader may see, across projects (the menu's front door). RLS scopes the rows — org_id is NEVER
 * sent. Newest first. A screen shows `order_value` only when `useMaySeePrices` is true, the work-order page's rule.
 */
export async function listAllWorkOrders(client: typeof supabase = supabase): Promise<WorkOrderListRow[]> {
  type Raw = Omit<WorkOrderListRow, 'project_name'> & { created_at: string; project: { name: string } | null };
  const rows = await fetchAllRowsByKeyset<Raw>(async (afterId, limit) => {
    let q = client
      .from('work_orders')
      .select('id, wo_number, title, status, project_id, start_date, end_date, order_value, currency, created_at, project:projects!work_orders_project_id_fkey(name)')
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  });
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return rows.map(({ project, created_at: _created, ...row }) => ({ ...row, project_name: project?.name ?? null }));
}

export async function listOpenWorkOrdersForHome() {
  const { data, error } = await supabase.from('work_orders')
    .select('id, wo_number, title, status')
    .in('status', ['Draft', 'Issued'])
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(5); // bounded: the Home tile shows the newest 5 open orders and always shows a See all link to the full list (WorkOrdersTile)
  if (error) throwWrite(error);
  return data ?? [];
}

/**
 * The record page's own read (#3249): the order, its project, and the three counts its header shows — in ONE request.
 *
 * ⚑ One read feeds what the page would otherwise read separately: the project row (its name, its manager, its client's
 * name), the open-task count and the incident count the Issues tab badge shows, and the open ahead-of-progress material
 * alerts the order's badge shows. Counts arrive as `[{ count }]` aggregates over the SAME rows the lists would return
 * (the filters below are the lists' own), so the number and the list can never disagree.
 */
export interface WorkOrderProject {
  id: string;
  name: string;
  project_manager_id: string | null;
  pm: { full_name: string | null } | null;
  client: { id: string; name: string } | null;
}

export interface WorkOrderCounts {
  /** `listOpenTasksByWorkOrder`: not Done, not archived, not tombstoned. */
  openTasks: number;
  /** `incident.list({ workOrderId })`: every incident on the order, as the Issues tab lists them. */
  openIssues: number;
  /** `getOpenMaterialAlertCount`: issued ahead of progress and unresolved. */
  materialAlerts: number;
}

export type WorkOrderRecord = WorkOrderRow & { type_label?: string | null; project: WorkOrderProject | null; responsible_person: { full_name: string | null; status: string } | null; counts: WorkOrderCounts };

const RECORD_SELECT =
  '*, responsible_person:profiles!work_orders_responsible_person_id_fkey(full_name, status), project:projects!work_orders_project_id_fkey(id, name, project_manager_id, pm:profiles!projects_project_manager_id_fkey(full_name), client:companies!projects_client_id_fkey(id, name)),'
  + ' work_order_type:work_order_types!work_orders_type_same_org(label), tasks(count), incident_reports(count), material_installed_usage_alerts(count)';

interface RecordCountRow { count: number }
interface RecordRow extends WorkOrderRow {
  responsible_person: { full_name: string | null; status: string } | null;
  work_order_type: { label: string } | null;
  project: WorkOrderProject | null;
  tasks: RecordCountRow[] | null;
  incident_reports: RecordCountRow[] | null;
  material_installed_usage_alerts: RecordCountRow[] | null;
}

const countOf = (rows: RecordCountRow[] | null | undefined): number => rows?.[0]?.count ?? 0;

/** The record's own row, with the embeds lifted into the page's shapes so no caller sees a PostgREST detail. */
function toRecord({ project, work_order_type, tasks, incident_reports, material_installed_usage_alerts, ...row }: RecordRow): WorkOrderRecord {
  return {
    ...row,
    type_label: work_order_type?.label ?? null,
    project: project ?? null,
    counts: { openTasks: countOf(tasks), openIssues: countOf(incident_reports), materialAlerts: countOf(material_installed_usage_alerts) },
  };
}

/** One work order by id, or null when not found / not readable. RLS scopes the row and every embedded row. */
export async function getWorkOrder(id: string, client: typeof supabase = supabase): Promise<WorkOrderRecord | null> {
  // Eligibility is used only by the Draft issue action. Wait for the row so an issued,
  // closed, cancelled or unreadable order does not start an unused decision read.
  const row = await client.from('work_orders').select<string, RecordRow>(RECORD_SELECT).eq('id', id)
    // The three counts, each over the rows its own list would return (#3249).
    .neq('tasks.status', 'Done').is('tasks.archived_at', null).is('tasks.tombstoned_at', null)
    .eq('material_installed_usage_alerts.kind', 'issued_ahead').is('material_installed_usage_alerts.resolved_at', null)
    .maybeSingle();
  if (row.error) throwWrite(row.error);
  if (!row.data) return null;
  const record = toRecord(row.data);
  if (record.status !== 'Draft') return record;
  const decisions = await issueEligibilityMap([id], client);
  return { ...record, issue_eligibility: decisions.get(id) ?? null };
}

/**
 * #2668: the area and group are written only through `set_work_order_area_group` (1384; the table's column grants are a
 * pinned SoD surface and name neither). Called after the body write and only when the caller carries one of the two, so a
 * work order created or edited with no lists configured makes no extra call. `undefined` leaves a column alone.
 */
async function setAreaGroup(id: string, v: { areaId?: string | null; groupId?: string | null }): Promise<void> {
  if (v.areaId === undefined && v.groupId === undefined) return;
  const { error } = await supabase.rpc('set_work_order_area_group', {
    p_work_order: id,
    p_area: v.areaId ?? undefined,
    p_group: v.groupId ?? undefined,
    p_set_area: v.areaId !== undefined,
    p_set_group: v.groupId !== undefined,
  });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/** `undefined` leaves a value alone, `null` clears it. */
export interface WorkOrderNameTypeInput { shortName?: string | null; workOrderTypeId?: string | null }

/**
 * #3952: the short name and the type are written only through `set_work_order_type_short_name` (3183), for the same reason as
 * the area and group. A caller that carries neither makes no call. It works at every status, so the work order page calls it
 * alone after issue.
 */
export async function setTypeShortName(id: string, v: WorkOrderNameTypeInput): Promise<void> {
  if (v.shortName === undefined && v.workOrderTypeId === undefined) return;
  const { error } = await supabase.rpc('set_work_order_type_short_name', {
    p_work_order: id,
    p_type: v.workOrderTypeId ?? undefined,
    p_short_name: v.shortName ?? undefined,
    p_set_type: v.workOrderTypeId !== undefined,
    p_set_short_name: v.shortName !== undefined,
  });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/**
 * Mint a Draft work order under a project.
 *
 * ⚑ `status` is NOT sent. The column defaults to `'Draft'` and the origination guard refuses any
 * other origination status by name — sending `'Draft'` explicitly would be harmless today and
 * would quietly become the thing to edit the day someone wants a different origination state.
 * The same reasoning covers `wo_number` (minted at issue) and every stamp column.
 */
export async function createWorkOrder(
  projectId: string,
  input: WorkOrderInput,
): Promise<WorkOrderRow> {
  const { data, error } = await supabase
    .from('work_orders')
    .insert({
      project_id: projectId,
      title: input.title,
      client_po_number: input.clientPoNumber,
      description: input.description,
      order_value: input.orderValue,
      tax_treatment: input.taxTreatment,
      tax_amount: input.taxAmount,
      ...(input.taxRate != null ? { tax_rate: input.taxRate } : {}),
      ...(input.taxBaseNumerator !== undefined ? { tax_base_numerator: input.taxBaseNumerator } : {}),
      ...(input.taxBaseDenominator !== undefined ? { tax_base_denominator: input.taxBaseDenominator } : {}),
      order_date: input.orderDate,
      start_date: input.startDate,
      end_date: input.endDate,
      ...(input.currency ? { currency: input.currency } : {}),
    })
    .select()
    .single();
  if (error) throwWrite(error);
  const created = data as WorkOrderRow;
  await setAreaGroup(created.id, input);
  await setTypeShortName(created.id, input);
  return created;
}

/** One work order of a spreadsheet import (FR-WOI-003). Money and the tax basis arrive with the row, as the create form sends them. */
export interface WorkOrderImportRow {
  title: string;
  clientPoNumber: string | null;
  orderValue: number;
  taxTreatment: TaxTreatment;
  taxAmount: number;
  currency: string | null;
  startDate: string | null;
  endDate: string | null;
  areaId: string | null;
  lines: { boqItemId: string; quantity: number }[];
}

/**
 * Create a project's work orders from an import, all or nothing: one `import_work_orders` call, one transaction. The
 * database runs it under the caller's own policies (the "New work order" rule) and names the row that refused
 * ("IMPORT_ROW 3: …"), in which case nothing was saved.
 */
export async function importWorkOrders(projectId: string, rows: WorkOrderImportRow[]): Promise<{ created: number; lines: number }> {
  const payload = rows.map((r) => ({
    title: r.title, client_po_number: r.clientPoNumber, order_value: r.orderValue, tax_treatment: r.taxTreatment,
    tax_amount: r.taxAmount, currency: r.currency, start_date: r.startDate, end_date: r.endDate, area_id: r.areaId,
    lines: r.lines.map((l) => ({ boq_item_id: l.boqItemId, quantity: l.quantity })),
  }));
  const { data, error } = await supabase.rpc('import_work_orders', { p_project: projectId, p_rows: payload });
  if (error) throwWrite(error);
  const out = data as { created: number; lines: number };
  return { created: out.created, lines: out.lines };
}

/**
 * Edit a Draft work order's body. Deliberately excludes `order_value` / `tax_treatment` /
 * `tax_amount` — `0197 §5(a)` revoked them from the client UPDATE grant, and they move through
 * `setWorkOrderValue` so the witness the issue SoD reads is re-stamped with them.
 */
export async function updateWorkOrder(id: string, patch: WorkOrderPatch): Promise<void> {
  const { data, error } = await supabase
    .from('work_orders')
    .update({
      title: patch.title,
      client_po_number: patch.clientPoNumber,
      description: patch.description,
      order_date: patch.orderDate,
      start_date: patch.startDate,
      end_date: patch.endDate,
    })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Work order not found or you do not have permission to edit it.');
  await setAreaGroup(id, patch);
  await setTypeShortName(id, patch);
}

/**
 * Set a Draft work order's value AND the tax basis that describes it, through the sole witnessed
 * writer (`set_work_order_value`, `0197 §5`). Both tax params are sent unconditionally: the RPC
 * defaults them to NULL and then refuses a NULL with `P0001`, so a `?? undefined` fall-through
 * here would produce a confusing server error instead of a caller-side type error.
 */
export async function setWorkOrderValue(input: SetWorkOrderValueInput): Promise<void> {
  const { error } = await supabase.rpc('set_work_order_value', {
    p_id: input.id,
    p_value: input.value,
    p_tax_treatment: input.taxTreatment,
    p_tax_amount: input.taxAmount,
    ...(input.taxRate != null ? { p_tax_rate: input.taxRate } : {}),
    ...(input.taxBaseNumerator !== undefined ? { p_tax_base_numerator: input.taxBaseNumerator } : {}),
    ...(input.taxBaseDenominator !== undefined ? { p_tax_base_denominator: input.taxBaseDenominator } : {}),
  });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/**
 * Move a work order's status through `transition_work_order` — the single authority for every
 * status change, the `wo_number` mint and the issue SoD.
 *
 * ⚑ `overCommitAck` is sent ONLY when the caller has one to make. The RPC refuses an
 * acknowledgement attached to a non-issue transition, and refuses one when there is nothing to
 * acknowledge (`DD-WO-10`) — so passing `false` unconditionally would turn a Draft→Cancelled into
 * a `P0001`. `undefined` is omitted by PostgREST, which is the "said nothing" the RPC fails closed
 * on.
 */
export async function transitionWorkOrder(
  id: string,
  to: WorkOrderStatus,
  opts?: { overCommitAck?: boolean },
): Promise<void> {
  const { error } = await supabase.rpc('transition_work_order', {
    p_id: id,
    p_to: to,
    p_over_commit_ack: opts?.overCommitAck,
  });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/** Cancel a Draft or Issued work order with a reason (#2898, migration 2680); the transition's own gates still decide. */
export async function cancelWorkOrder(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_work_order', { p_id: id, p_reason: reason });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/** Admin-only audited reopen of a Closed work order without a confirmed final acceptance (#3024, migration 2787). */
export async function reopenWorkOrder(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('reopen_work_order', { p_id: id, p_reason: reason });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/**
 * The project's derived drawdown (`get_project_drawdown`, SECURITY INVOKER — the caller's own RLS
 * is the tenancy boundary).
 *
 * Returns null for a project that is invisible or absent: the RPC yields ZERO ROWS there rather
 * than a fabricated zero row, and collapsing that to `{committed: 0, ceiling: 0}` would render a
 * plausible number in place of an error (#508). Postgres `numeric` arrives as a string over
 * PostgREST in some driver paths, so every figure goes through `Number` once, here.
 */
export async function getProjectDrawdown(projectId: string): Promise<ProjectDrawdown | null> {
  const { data, error } = await supabase.rpc('get_project_drawdown', { p_project_id: projectId });
  if (error) throwWrite(error as PostgrestErrorLike);
  const row = (data ?? [])[0];
  if (!row) return null;
  return {
    committed: Number(row.committed),
    draft: Number(row.draft),
    ceiling: Number(row.ceiling),
    currency: row.currency,
    basis: row.basis,
  };
}

/** Document evidence on the caller-visible T&M claims for one work order. */
export async function listWorkOrderClaimDocuments(workOrderId: string): Promise<string[]> {
  const [rows, evidence] = await Promise.all([
    fetchAllRowsByKeyset<{ id: string; document_id: string | null }>(async (afterId, limit) => {
    let q = supabase.from('tm_claims').select('id, document_id').eq('work_order_id', workOrderId).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  }),
    fetchAllRowsByKeyset<{ id: string; document_id: string }>(async (afterId, limit) => {
    let q = supabase.from('progress_claim_evidence').select('id, document_id, progress_claims!inner(work_order_id)')
      .eq('progress_claims.work_order_id', workOrderId).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit);
  }),
  ]);
  return [...rows.map((row) => row.document_id).filter((id): id is string => Boolean(id)), ...evidence.map((row) => row.document_id)];
}
