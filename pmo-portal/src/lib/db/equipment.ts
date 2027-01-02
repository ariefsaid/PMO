import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import { dispatchDomainCommand } from '@/src/lib/adapterSeam/dispatchClient';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { assertWritableCurrency } from '@/src/lib/currencyWrite';
import { likeAny } from '@/src/lib/postgrestLike';
import type { AdapterOperation, CommandResult } from '@/src/lib/adapterSeam/contract';
import type { HomeProjectImportAnswer, HomeProjectImportRow, HomeProjectRow, MonthlyCostRow } from '@/src/lib/dailyProfit/contract';
import type { Database, Json, Tables } from '@/src/lib/supabase/database.types';

/**
 * Equipment usage DAL (#1519 S5, plan S5.1).
 *
 * Usage, approval and costing move ONLY through the RPCs (migrations 0447/0460/0471): nothing here sends `org_id`, a
 * status, an author or a stamp — the RPCs state them (`save_equipment_usage` sets Draft + author). The thin asset
 * reference is the one table write, and it sends granted columns only (`code`, `name`, `default_unit`, `archived_at`).
 * Lists are bounded at `LIST_LIMIT + 1` so a silently trimmed read can never be read as the whole set (money-path
 * primer bucket 5). Reads never carry an amount an RPC withheld: the server (not this module) decides who sees money.
 */
export type EquipmentAssetRow = Tables<'equipment_assets'>;
/** A machine on a work order (#3097) with the unit's own client facts, read in the same trip. */
export type WorkOrderEquipmentRow = Tables<'work_order_equipment'> & {
  asset: Pick<EquipmentAssetRow, 'code' | 'name' | 'default_unit' | 'client_ref' | 'client_pass_status'> | null;
};
export type EquipmentUsageRow = Tables<'equipment_usage_entries'>;
export type EquipmentUsageWithRejecter = EquipmentUsageRow & { rejecter: { full_name: string } | null };
export type EquipmentCostingRow = Database['public']['Functions']['list_equipment_costing']['Returns'][number];
export type EquipmentAllocationRow = Database['public']['Functions']['list_equipment_allocations']['Returns'][number];
export type EquipmentUsageTotalRow = Database['public']['Functions']['list_equipment_usage_totals']['Returns'][number];
export type UsageStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected';
export interface UsageInput {
  work_order_id?: string | null;
  discipline_id?: string | null;
  id?: string;
  asset_id: string;
  project_id: string;
  work_date: string;
  quantity: number;
  unit: 'hours' | 'days';
  kind: 'work' | 'standby';
  fuel_litres?: number | null;
  trips?: number | null;
  note?: string | null;
}
/** OQ-7: the day's total across projects WARNS (never blocks) — `over_24h` is a message, not a refusal. */
export interface UsageSaveResult { id: string; status: UsageStatus; day_total_hours: number; over_24h: boolean }
export interface CostingDraft {
  setting_key?: string | null;
  expected_version?: number | null;
  asset_id: string;
  basis: 'none' | 'hire_rate' | 'actual_cost';
  work_rate?: number | null;
  standby_rate?: number | null;
  rate_unit?: 'hours' | 'days' | null;
  driver?: 'units' | 'fuel' | 'trips' | null;
  count_standby?: boolean;
  charge_category?: string | null;
  account?: string;
  account_group?: string;
  cost_center?: string | null;
  party_type?: string | null;
  party?: string | null;
  effective_from: string;
  effective_to?: string | null;
}
/** One preview row: `project_id` is null for a pool no approved usage drove, `category` null when the account maps to none. */
export interface CostingPreviewRow {
  project_id: string | null;
  month: string;
  category: string | null;
  basis: string;
  amount: number | null;
  driver_total: number | null;
  entry_count: number;
}
export interface CostingSaveResult { setting_key: string; version: number; changed: boolean }

export const LIST_LIMIT = 200;
export interface Bounded<T> { rows: T[]; truncated: boolean }
const bounded = <T>(rows: T[] | null): Bounded<T> =>
  ({ rows: (rows ?? []).slice(0, LIST_LIMIT), truncated: (rows ?? []).length > LIST_LIMIT });
const fail = (error: { message: string; code?: string } | null): void => { if (error) throw toAppError(error); };

// ── the thin asset reference (OQ-9: hand-made now, adopted to the mirror when #1511/#899 ship) ──────
export async function listAssets(offset = 0): Promise<Bounded<EquipmentAssetRow>> {
  const { data, error } = await supabase.from('equipment_assets').select('*')
    .is('archived_at', null).order('code').order('id').range(offset, offset + LIST_LIMIT);
  fail(error);
  return bounded(data);
}
/** One live machine by id, or null when it is missing, archived or not readable (#3757). The register is not paged for it. */
export async function getAsset(id: string): Promise<EquipmentAssetRow | null> {
  const { data, error } = await supabase.from('equipment_assets').select('*').eq('id', id).is('archived_at', null).maybeSingle();
  fail(error);
  return data ?? null;
}
/** Exact count for the same active-asset filter as the paged register; no asset rows are fetched. */
export async function countAssets(): Promise<number | undefined> {
  const { count, error } = await supabase.from('equipment_assets')
    .select('id', { count: 'exact', head: true }).is('archived_at', null);
  fail(error);
  return count ?? undefined;
}

// ── the server-searched asset picker (ux3551) ─────────────────────────────────────────────────────
/** What an asset picker offers (and what names a saved machine): no client facts, no money. */
export type AssetPickerRow = Pick<EquipmentAssetRow, 'id' | 'code' | 'name' | 'ownership'>;
export type AssetIdentity = Pick<EquipmentAssetRow, 'id' | 'code' | 'name'>;
/** A picker page is small and bounded; one extra row is fetched to know there is a next page. */
export const ASSET_SEARCH_PAGE_SIZE = 25;
const ASSET_PICKER_COLUMNS = 'id,code,name,ownership';

/**
 * The machine register searched on the server for the shared asset picker: typed text narrows by name or code (a plate
 * rides in the code), one bounded page at a time — the same live-asset scope and `code, id` order as `listAssets`, so a
 * picker offers exactly what the register offers, past any page count. `ownership: 'rented'` keeps the rental invoice
 * check's subset of the register. `excludeIds` removes a caller's ineligible machines (the ones already on this work
 * order) BEFORE pagination, so a page never fills up with hidden rows and a picker with more eligible machines beyond
 * the page is never told there are none; the set is the caller's existing eligibility read, deduped and capped at the
 * 200-row bound that read already carries. A plain RLS read: no database function.
 */
export async function searchAssetPickerOptions(
  input: { query: string; offset: number; ownership?: 'rented'; excludeIds?: readonly string[] },
  client: typeof supabase = supabase,
): Promise<{ rows: AssetPickerRow[]; hasMore: boolean }> {
  const term = input.query.trim();
  let q = client.from('equipment_assets').select(ASSET_PICKER_COLUMNS).is('archived_at', null);
  if (input.ownership) q = q.eq('ownership', input.ownership);
  const excluded = [...new Set(input.excludeIds ?? [])].slice(0, LIST_LIMIT);
  if (excluded.length > 0) q = q.not('id', 'in', `(${excluded.join(',')})`);
  if (term) {
    const pattern = likeAny(term);
    q = q.or(`name.ilike.${pattern},code.ilike.${pattern}`);
  }
  const { data, error } = await q.order('code', { ascending: true }).order('id', { ascending: true })
    .range(input.offset, input.offset + ASSET_SEARCH_PAGE_SIZE);
  if (error) throw toAppError(error);
  const rows = (data ?? []) as AssetPickerRow[];
  return { rows: rows.slice(0, ASSET_SEARCH_PAGE_SIZE), hasMore: rows.length > ASSET_SEARCH_PAGE_SIZE };
}

/**
 * Display identities of the named machines only (a saved choice a closed picker must keep named): one `in` read bounded
 * at 100 ids. No archive filter, so a machine archived after it was picked keeps its name; RLS decides readability, and
 * an id the reader cannot read is simply absent from the answer. A read error throws and is never an empty answer.
 */
export async function listAssetIdentitiesByIds(ids: readonly string[], client: typeof supabase = supabase): Promise<AssetIdentity[]> {
  const unique = [...new Set(ids)].slice(0, 100);
  if (unique.length === 0) return [];
  const { data, error } = await client.from('equipment_assets').select('id,code,name').in('id', unique).limit(unique.length);
  if (error) throw toAppError(error);
  return (data ?? []) as AssetIdentity[];
}
export async function createAsset(input: { code: string; name: string; default_unit: 'hours' | 'days' }): Promise<EquipmentAssetRow> {
  const { data, error } = await supabase.from('equipment_assets')
    .insert({ code: input.code, name: input.name, default_unit: input.default_unit })
    .select('*').single();
  fail(error);
  return data as EquipmentAssetRow;
}
export async function updateAsset(
  id: string,
  patch: Partial<Pick<EquipmentAssetRow, 'code' | 'name' | 'default_unit' | 'archived_at' | 'client_ref' | 'client_pass_status'>>,
): Promise<void> {
  const { data, error } = await supabase.from('equipment_assets').update(patch).eq('id', id).select('id');
  fail(error);
  assertWriteLanded(data, 'the asset was not saved: you cannot edit the equipment reference');
}
/** Admin-only hard delete (ADR-0019): a referenced asset FK-blocks (23503 -> "in use"); archive is the normal path. */
export async function deleteAsset(id: string): Promise<void> {
  const { data, error } = await supabase.from('equipment_assets').delete().eq('id', id).select('id');
  fail(error);
  assertWriteLanded(data, 'the asset was not deleted: only an Admin deletes the equipment reference');
}

// ── a machine on a work order (#3097): a record of its own, not a plan figure ─────────────────────
/** The live machines of one work order, each with the unit's client reference and pass status in the same trip. */
export async function listWorkOrderEquipment(workOrderId: string): Promise<Bounded<WorkOrderEquipmentRow>> {
  const { data, error } = await supabase.from('work_order_equipment')
    .select('*, asset:equipment_assets!work_order_equipment_asset_id_fkey(code, name, default_unit, client_ref, client_pass_status)')
    .eq('work_order_id', workOrderId).is('archived_at', null).order('assigned_at').range(0, LIST_LIMIT);
  fail(error);
  return bounded(data as WorkOrderEquipmentRow[] | null);
}
/** Only the two parents: org, assigner and time are the database's (RLS decides who may write). */
export async function assignEquipmentToWorkOrder(input: { work_order_id: string; asset_id: string }): Promise<void> {
  const { data, error } = await supabase.from('work_order_equipment').insert(input).select('id');
  fail(error);
  assertWriteLanded(data, 'the machine was not put on this work order: only an Admin or a Project Manager may assign it');
}
/** Taking a machine off archives the record; the row and its history stay. */
export async function unassignEquipmentFromWorkOrder(id: string): Promise<void> {
  const { data, error } = await supabase.from('work_order_equipment')
    .update({ archived_at: new Date().toISOString() }).eq('id', id).is('archived_at', null).select('id');
  fail(error);
  assertWriteLanded(data, 'the machine was not taken off this work order: only an Admin or a Project Manager may change it');
}

// ── usage (0447): reads over granted columns, every write an RPC ──────────────────────────────────
export async function listUsage(
  range: { from: string; to: string; assetId?: string; projectId?: string; status?: UsageStatus },
): Promise<Bounded<EquipmentUsageWithRejecter>> {
  const rows = await fetchAllPages<EquipmentUsageWithRejecter>((from, to) => {
    let query = supabase.from('equipment_usage_entries').select('*, rejecter:profiles!equipment_usage_entries_rejected_by_fkey(full_name)')
      .gte('work_date', range.from).lte('work_date', range.to).is('archived_at', null);
    if (range.assetId) query = query.eq('asset_id', range.assetId);
    if (range.projectId) query = query.eq('project_id', range.projectId);
    if (range.status) query = query.eq('status', range.status);
    return query.order('work_date', { ascending: false }).order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to);
  });
  return {
    rows: rows.map(row => ({ ...row, decision_notes: row.decision_notes ?? null, rejected_by: row.rejected_by ?? null, rejected_at: row.rejected_at ?? null })),
    truncated: false,
  };
}
export async function saveUsage(input: UsageInput): Promise<UsageSaveResult> {
  const { data, error } = await supabase.rpc('save_equipment_usage', { p_entry: input as unknown as Json });
  fail(error);
  return data as unknown as UsageSaveResult;
}
export async function transitionUsage(id: string, to: UsageStatus, notes?: string): Promise<void> {
  // `p_notes` is nullable in SQL with a default of null; the generated type is optimistic (`?: string`), so "no note" is
  // sent as undefined and the DB default applies (the transition core treats a missing note as none).
  const { error } = await supabase.rpc('transition_equipment_usage', { p_id: id, p_to: to, p_notes: notes ?? undefined });
  fail(error);
}
export async function approveWeek(
  assetId: string, weekStart: string,
): Promise<{ approved: number; skipped_own: number; skipped_not_permitted: number }> {
  const { data, error } = await supabase.rpc('approve_equipment_usage_week', { p_asset_id: assetId, p_week_start: weekStart });
  fail(error);
  return data as { approved: number; skipped_own: number; skipped_not_permitted: number };
}
export async function archiveUsage(id: string): Promise<void> {
  const { error } = await supabase.rpc('archive_equipment_usage', { p_id: id });
  fail(error);
}
/** Approved (and waiting) totals per asset, project and month — an Engineer reads these without any amount (FR-EQU-062). */
export async function listUsageTotals(
  q: { projectId?: string; assetId?: string; from: string; to: string },
): Promise<Bounded<EquipmentUsageTotalRow>> {
  const { data, error } = await supabase.rpc('list_equipment_usage_totals', {
    p_project_id: q.projectId ?? undefined, p_asset_id: q.assetId ?? undefined, p_from: q.from, p_to: q.to,
  });
  fail(error);
  return bounded(data);
}

// ── costing settings (0460/0471): Admin/Finance write; amounts are the server's to withhold ───────
export async function listCosting(includeHistory = false, assetId?: string): Promise<EquipmentCostingRow[]> {
  const call = supabase.rpc('list_equipment_costing', { p_include_history: includeHistory });
  const { data, error } = await (assetId ? call.eq('asset_id', assetId) : call);
  fail(error);
  return data ?? [];
}
export async function saveCosting(draft: CostingDraft): Promise<CostingSaveResult> {
  const { data, error } = await supabase.rpc('save_equipment_costing', { p_setting: draft as unknown as Json });
  fail(error);
  return data as unknown as CostingSaveResult;
}
export async function endCosting(settingKey: string, effectiveTo: string, expectedVersion: number): Promise<void> {
  const { error } = await supabase.rpc('end_equipment_costing', {
    p_setting_key: settingKey, p_effective_to: effectiveTo, p_expected_version: expectedVersion,
  });
  fail(error);
}
/** Preview = save by construction: the draft goes over unchanged and the DB normalises it (same normaliser, conflict
 *  check and charge function the save path uses), so a preview can never promise a different number from the save. */
export async function previewCosting(draft: CostingDraft): Promise<CostingPreviewRow[]> {
  const { data, error } = await supabase.rpc('preview_equipment_costing', { p_setting: draft as unknown as Json });
  fail(error);
  return (data ?? []).map((row) => ({
    project_id: row.project_id ?? null,
    month: row.month,
    category: row.category ?? null,
    basis: row.basis,
    amount: row.amount === null ? null : Number(row.amount),
    driver_total: row.driver_total === null ? null : Number(row.driver_total),
    entry_count: row.entry_count,
  }));
}
/** A costed month per asset and project. `p_project_id` is only sent when given (the RPC defaults it to null). */
export async function listAllocations(
  q: { assetId?: string; projectId?: string; from: string; to: string },
): Promise<Bounded<EquipmentAllocationRow>> {
  const { data, error } = await supabase.rpc('list_equipment_allocations', {
    p_asset_id: (q.assetId ?? null) as string,
    p_from: q.from,
    p_to: q.to,
    ...(q.projectId ? { p_project_id: q.projectId } : {}),
  });
  fail(error);
  return bounded(data);
}

// ── the Odoo register and maintenance data layer (#1511 F5) ─────────────────────────────────────────
//
// Odoo owns the register and maintenance records while the org employs `equipment` (ADR-0094): these reads go over
// the mirror (`external_master_records`, kinds 0795) and these writes go through `adapter-dispatch` on the
// `equipment` domain — nothing here writes `equipment_assets` by hand (0797's restrictive RLS refuses it).
// Reads are bounded like every list in this module; maintenance reports the exact count so the page can say
// "Showing x of y" without reading the whole set.

export type RegisterRow = Pick<Tables<'external_master_records'>,
  'id' | 'kind' | 'external_id' | 'code' | 'name' | 'active' | 'tombstoned_at' | 'attrs' | 'as_of'>;
export type MaintenanceRow = Pick<Tables<'external_master_records'>,
  'id' | 'external_id' | 'code' | 'name' | 'active' | 'attrs' | 'source_write_date' | 'parent_external_id'>;
export type PickerRow = Pick<Tables<'external_master_records'>, 'id' | 'external_id' | 'name' | 'attrs'>;
export type PickerKind = 'vehicle_model' | 'maintenance_stage' | 'service_type';
export type PendingChangeRow = Pick<Tables<'external_command_outbox'>,
  'pmo_record_id' | 'state' | 'idempotency_key' | 'updated_at'>;
export type EquipmentAssetMatchRow = Database['public']['Functions']['list_equipment_asset_matches']['Returns'][number];
export interface AssetMatchPair {
  ref: string;
  action: 'link' | 'add' | 'skip';
  asset_id?: string | null;
  default_unit?: 'hours' | 'days' | null;
}
export interface AssetMatchApplyResult { linked: number; added: number }
export interface MaintenancePage { rows: MaintenanceRow[]; truncated: boolean; total: number | null }
/** A register/maintenance command is created or edited in Odoo — never deleted (archive is `active = false`, D4). */
export type EquipmentCommandOperation = Extract<AdapterOperation, 'create' | 'update'>;
/** Rows shown of a bounded maintenance list; one extra row is fetched to know it is trimmed. */
export const MAINTENANCE_SHOWN = 50;

const REGISTER_COLS = 'id, kind, external_id, code, name, active, tombstoned_at, attrs, as_of';
const MAINTENANCE_COLS = 'id, external_id, code, name, active, attrs, source_write_date, parent_external_id';

/** Every mirrored vehicle and equipment item of the org (linked or not, live or archived) — the register list's source. */
export async function listRegister(): Promise<Bounded<RegisterRow>> {
  const { data, error } = await supabase.from('external_master_records').select(REGISTER_COLS)
    .eq('external_tier', 'odoo').in('kind', ['vehicle', 'equipment'])
    .order('name').limit(LIST_LIMIT + 1);
  fail(error);
  return bounded(data as RegisterRow[] | null);
}

/** An asset's maintenance records newest first — `equipment:<id>` reads requests, `vehicle:<id>` reads service logs. */
export async function listMaintenance(ref: string): Promise<MaintenancePage> {
  const [domain, parentId] = ref.split(':');
  const kind = domain === 'equipment' ? 'maintenance_request' : domain === 'vehicle' ? 'vehicle_service' : null;
  if (!kind || !parentId) throw new AppError('a maintenance list needs an Odoo register reference (equipment:<id> or vehicle:<id>)');
  const { data, error, count } = await supabase.from('external_master_records')
    .select(MAINTENANCE_COLS, { count: 'exact' })
    .eq('external_tier', 'odoo').eq('kind', kind).eq('parent_external_id', parentId)
    .order('source_write_date', { ascending: false }).limit(MAINTENANCE_SHOWN + 1);
  fail(error);
  const rows = (data ?? []) as MaintenanceRow[];
  return { rows: rows.slice(0, MAINTENANCE_SHOWN), truncated: rows.length > MAINTENANCE_SHOWN, total: count };
}

/** The picker sources for the forms: vehicle models, maintenance stages (by sequence), service types. */
export async function listPickers(kind: PickerKind): Promise<Bounded<PickerRow>> {
  const { data, error } = await supabase.from('external_master_records').select('id, external_id, name, attrs')
    .eq('external_tier', 'odoo').eq('kind', kind).eq('active', true).is('tombstoned_at', null)
    .order(kind === 'maintenance_stage' ? 'attrs->sequence' : 'name', { ascending: true })
    .limit(LIST_LIMIT + 1);
  fail(error);
  return bounded(data as PickerRow[] | null);
}

/** The outbox rows still waiting on Odoo (or held for a person) for the handed PMO records — the asset page's strips.
 *  `recordIds` is already page-bounded (≤ 50 rows of one asset's list); the query keeps an explicit ceiling too. */
export async function listPendingChanges(recordIds: string[]): Promise<PendingChangeRow[]> {
  if (recordIds.length === 0) return [];
  const { data, error } = await supabase.from('external_command_outbox')
    .select('pmo_record_id, state, idempotency_key, updated_at')
    .eq('domain', 'equipment')
    .in('state', ['pending', 'committing', 'committed', 'quarantined', 'held'])
    .in('pmo_record_id', recordIds)
    .limit(LIST_LIMIT + 1);
  fail(error);
  return (data ?? []) as PendingChangeRow[];
}

/** The Admin match screen's proposals (0797 `list_equipment_asset_matches`): link or add per unlinked Odoo asset. */
export async function listAssetMatches(): Promise<EquipmentAssetMatchRow[]> {
  // The function sorts by kind and Odoo id, so its own order pages the read.
  return fetchAllPages((from, to) => supabase.rpc('list_equipment_asset_matches').range(from, to));
}

/** Apply the accepted proposals in one server transaction (0797 `accept_equipment_asset_matches`). */
export async function acceptAssetMatches(pairs: AssetMatchPair[]): Promise<AssetMatchApplyResult> {
  const { data, error } = await supabase.rpc('accept_equipment_asset_matches', { p_pairs: pairs as unknown as Json });
  fail(error);
  return data as unknown as AssetMatchApplyResult;
}

/** A register or maintenance write through the outbox (FR-OFM-030/031): Odoo must confirm before PMO shows it. The
 *  caller mints the idempotency key per intent (the served dispatch derives the create key from the record id). */
export function sendEquipmentCommand(
  operation: EquipmentCommandOperation,
  record: { id: string } & Record<string, unknown>,
  idempotencyKey: string,
): Promise<CommandResult> {
  return dispatchDomainCommand('equipment', operation, record satisfies Parameters<typeof dispatchDomainCommand>[2], { idempotencyKey });
}

// ── the home project and the monthly cost of a machine (3275, 3276, 3279) ───────────────────────────
/** A jsonb answer that is a list whose rows all carry these fields. Anything else is a failed read, never an empty list. */
function listWith<T extends object>(data: unknown, ...keys: Array<keyof T & string>): T[] {
  const whole = (v: unknown): v is T[] => Array.isArray(v) && v.every((row: unknown) => typeof row === 'object' && row !== null && keys.every((key) => key in row));
  return whole(data) ? data : malformed();
}
const malformed = (): never => { throw new AppError('The answer of the server is not complete.', 'invalid-answer'); };
export interface AssetHomeProjectInput { assetId: string; projectId: string | null; startsOn: string }
/** `amount` is exact decimal text: a typed amount never passes through a number. */
export interface AssetMonthlyCostInput { assetId: string; startsOn: string; amount: string; currency: string }
/** Newest start first. */
export async function listAssetHomeProjects(assetId: string): Promise<HomeProjectRow[]> {
  const { data, error } = await supabase.rpc('get_equipment_home_projects', { p_asset: assetId });
  fail(error);
  return listWith<HomeProjectRow>(data, 'id', 'projectId', 'projectName', 'startsOn', 'changedBy', 'changedAt');
}
/** A new move: the server refuses a start that is not after the latest row unless the project and start match a saved row. */
export async function saveAssetHomeProject(input: AssetHomeProjectInput): Promise<void> {
  const { error } = await supabase.rpc('save_equipment_home_project', { p: { asset_id: input.assetId, project_id: input.projectId, starts_on: input.startsOn } });
  fail(error);
}
/** Only a move that has not started yet. */
export async function cancelAssetHomeProject(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_equipment_home_project', { p_id: id });
  fail(error);
}
/** Newest start first. A reader without the right to amounts gets no row. */
export async function listAssetMonthlyCosts(assetId: string): Promise<MonthlyCostRow[]> {
  const { data, error } = await supabase.rpc('get_equipment_monthly_costs', { p_asset: assetId });
  fail(error);
  return listWith<MonthlyCostRow>(data, 'id', 'startsOn', 'endsOn', 'amount', 'currency');
}
/** A new row. The cost before it ends the day before `startsOn`, and a day that has a cost already is refused. */
export async function saveAssetMonthlyCost(input: AssetMonthlyCostInput): Promise<void> {
  const { error } = await supabase.rpc('save_equipment_monthly_cost', { p: { asset_id: input.assetId, starts_on: input.startsOn, amount: input.amount, currency: input.currency, id: null } });
  fail(error);
}
/** Ends a monthly cost on its last day. Refuses an end before its start or over the next cost. */
export async function endAssetMonthlyCost(id: string, endsOn: string): Promise<void> {
  const { error } = await supabase.rpc('end_equipment_monthly_cost', { p_id: id, p_ends_on: endsOn });
  fail(error);
}
const importAnswers = (data: unknown) => listWith<HomeProjectImportAnswer>(data, 'index', 'case', 'reason', 'earlier_project', 'ends_on', 'first_allowed');
async function importHomeProjects(call: 'equipment_home_project_check' | 'equipment_home_project_apply', rows: HomeProjectImportRow[]): Promise<HomeProjectImportAnswer[]> {
  const { data, error } = await supabase.rpc(call, { p_rows: rows.map((row) => ({ ...row })) });
  fail(error);
  return importAnswers(data);
}
/** One answer for each row, in the order sent. Writes nothing. At most 500 rows. */
export const checkAssetHomeProjects = (rows: HomeProjectImportRow[]) => importHomeProjects('equipment_home_project_check', rows);
/** Checks again and saves each new or changed row. A row that is already saved comes back as unchanged. */
export const applyAssetHomeProjects = (rows: HomeProjectImportRow[]) => importHomeProjects('equipment_home_project_apply', rows);
/** `rental` holds the first terms of a rented machine; its rate is exact decimal text. Null for an owned machine. */
export interface AssetImportRow {
  code: string; name: string; default_unit: 'hours' | 'days';
  rental: { vendor_id: string; rate: string; basis: 'day' | 'month'; currency: string; rented_from: string; rented_to: string | null } | null;
}
/** One import row with a home project: the new machine and the home project are saved together. A refused home project saves neither, and `id` is null. */
export async function saveAssetImportRow(machine: AssetImportRow, row: HomeProjectImportRow): Promise<{ id: string | null; home: HomeProjectImportAnswer }> {
  if (machine.rental) assertWritableCurrency(machine.rental.currency);
  const { data, error } = await supabase.rpc('equipment_import_row_save', { p_machine: { ...machine }, p_row: { ...row } });
  fail(error);
  const [answer] = listWith<{ id: string | null; home: HomeProjectImportAnswer }>([data], 'id', 'home');
  return { id: answer.id, home: importAnswers([answer.home])[0] };
}
/** How many machines no daily cost counts in a period. `listed`: this reader may open the rows. */
export async function machinesLeftOut(from: string, to: string): Promise<{ count: number; listed: boolean }> {
  const { data, error } = await supabase.rpc('daily_profit_left_out', { p: { from, to } });
  fail(error);
  const one = typeof data === 'object' && data !== null && !Array.isArray(data) ? data : malformed();
  const { machineCount: count, machinesListed: listed } = one;
  return typeof count === 'number' && typeof listed === 'boolean' ? { count, listed } : malformed();
}
