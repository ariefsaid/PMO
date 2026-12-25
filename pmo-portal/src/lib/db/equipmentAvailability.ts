import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { assertWritableCurrency } from '@/src/lib/currencyWrite';
import type { EquipmentStatus } from '@/src/lib/equipmentMetrics';

/**
 * Equipment availability DAL (#2526, migrations 0985-0986). Everything moves through RPCs; nothing here sends `org_id`,
 * an actor or a stamp. The RPC types are in the generated `database.types.ts`, but the rate and amount arguments go on the wire as
 * exact decimal TEXT, which the generated `number` cannot state: `rpc` below is the one cast, for that reason.
 */
type RpcResult = { data: unknown; error: { message: string; code?: string } | null };
const rpc = (name: string, args?: Record<string, unknown>): Promise<RpcResult> =>
  (supabase.rpc as unknown as (n: string, a?: Record<string, unknown>) => Promise<RpcResult>)(name, args);
const call = async (name: string, args?: Record<string, unknown>): Promise<unknown> => {
  const { data, error } = await rpc(name, args);
  if (error) throw toAppError(error);
  return data;
};

export interface StatusDayRow { asset_id: string; status_date: string; status: EquipmentStatus; note: string | null }
export interface MetricsRow {
  asset_id: string; bucket_start: string; in_service_days: number; available_days: number; unrecorded_days: number;
  work_hours: number; availability_pct: number | null; utilisation_pct: number | null; pending_usage_entries: number;
}
export interface DowntimeFlag { asset_id: string; period_start: string; down_days: number }
export interface RentalTermInput {
  asset_id: string; vendor_id: string; rate: string; basis: 'hour' | 'day' | 'month'; currency: string; rented_from: string; rented_to?: string | null;
}

/**
 * Latest recorded state per machine, including previous months. One row per machine is read, newest first inside each asset
 * (every active member who reads a status day also reads the asset, so the embed hides nothing), instead of the status history
 * of the whole page until each machine is found (#3757).
 */
export async function listLatestStatusDays(assetIds: string[], asOf: string): Promise<StatusDayRow[]> {
  if (!assetIds.length) return [];
  const found: StatusDayRow[] = [];
  const CHUNK = 200;
  for (let at = 0; at < assetIds.length; at += CHUNK) {
    const ids = assetIds.slice(at, at + CHUNK);
    const { data, error } = await supabase.from('equipment_assets').select('id, equipment_status_days(status_date, status, note)')
      .in('id', ids).lte('equipment_status_days.status_date', asOf)
      .order('status_date', { ascending: false, referencedTable: 'equipment_status_days' }).limit(1, { referencedTable: 'equipment_status_days' })
      .order('id').range(0, ids.length - 1);
    if (error) throw toAppError(error);
    for (const asset of (data ?? []) as unknown as Array<{ id: string; equipment_status_days: Array<Omit<StatusDayRow, 'asset_id'>> | null }>) {
      const latest = asset.equipment_status_days?.[0];
      if (latest) found.push({ asset_id: asset.id, status_date: latest.status_date, status: latest.status, note: latest.note });
    }
  }
  return found;
}
export interface EquipmentProofState { asset_id: string; proven: boolean }
export async function listEquipmentProofs(assetIds: string[], date: string): Promise<EquipmentProofState[]> {
  return ((await call('list_equipment_proofs', { p_asset_ids: assetIds, p_on: date })) ?? []) as EquipmentProofState[];
}
export type RentedAssetInput = Omit<RentalTermInput, 'asset_id'> & { code: string; name: string; default_unit: 'hours' | 'days' };
export async function createRentedAsset(input: RentedAssetInput): Promise<string> {
  assertWritableCurrency(input.currency);
  return (await call('create_rented_equipment_asset', { p_code: input.code, p_name: input.name, p_unit: input.default_unit,
    p_vendor: input.vendor_id, p_rate: input.rate, p_basis: input.basis, p_currency: input.currency,
    p_from: input.rented_from, p_to: input.rented_to ?? null })) as string;
}
export async function setStatusBulk(date: string, items: { asset_id: string; status: EquipmentStatus; note?: string }[]): Promise<number> {
  return (await call('set_equipment_status_bulk', { p_date: date, p_items: items })) as number;
}
export async function setStatus(assetId: string, date: string, status: EquipmentStatus, note?: string): Promise<void> {
  await call('set_equipment_status', { p_asset: assetId, p_date: date, p_status: status, p_note: note ?? null });
}
export async function addProof(assetId: string, proofDate: string, fileName: string, note?: string): Promise<{ id: string; path: string }> {
  return (await call('add_equipment_downtime_proof', { p_asset: assetId, p_proof_date: proofDate, p_file_name: fileName, p_note: note ?? null })) as { id: string; path: string };
}
/** Uploads the file to the private bucket at the path the proof row returned (RLS: status roles only). */
export async function uploadProof(path: string, file: File): Promise<void> {
  const { error } = await supabase.storage.from('equipment-proof').upload(path, file, { upsert: false });
  if (error) throw toAppError(error);
}
export async function getMetrics(assetIds: string[], from: string, to: string, grain: 'day' | 'week' | 'month'): Promise<MetricsRow[]> {
  return ((await call('equipment_metrics', { p_asset_ids: assetIds, p_from: from, p_to: to, p_grain: grain })) ?? []) as MetricsRow[];
}
export async function listDowntimeFlags(): Promise<DowntimeFlag[]> {
  return ((await call('list_equipment_downtime_flags')) ?? []) as DowntimeFlag[];
}
export async function setOwnership(assetId: string, ownership: 'owned' | 'rented', inServiceOn: string | null): Promise<void> {
  await call('set_equipment_ownership', { p_asset: assetId, p_ownership: ownership, p_in_service_on: inServiceOn });
}
export interface RentalTermRow { id: string; vendor_id: string; rate: number; basis: 'hour' | 'day' | 'month'; currency: string; rented_from: string; rented_to: string | null }
export async function listRentalTerms(assetId: string): Promise<RentalTermRow[]> {
  const rows: RentalTermRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from('equipment_rental_terms').select('id, vendor_id, rate, basis, currency, rented_from, rented_to').eq('asset_id', assetId).order('rented_from', { ascending: false }).range(offset, offset + 999);
    if (error) throw toAppError(error);
    const page = (data ?? []) as RentalTermRow[];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
export async function saveRentalTerm(term: RentalTermInput): Promise<string> {
  assertWritableCurrency(term.currency);
  return (await call('save_equipment_rental_term', { p_term: term })) as string;
}
export async function endRentalTerm(termId: string, date: string): Promise<void> {
  const { error } = await supabase.rpc('end_equipment_rental_term', { p_id: termId, p_to: date });
  if (error) throw toAppError(error);
}
export async function changeRentalRate(assetId: string, effectiveOn: string, newRate: string): Promise<string> {
  return (await call('change_equipment_rental_rate', { p_asset: assetId, p_effective_on: effectiveOn, p_new_rate: newRate })) as string;
}

export async function setWorkingHours(hours: string): Promise<void> {
  await call('set_equipment_working_hours', { p_hours: hours });
}

export interface EquipmentTargets { availability_target_pct: number | null; utilisation_target_pct: number | null; escalation_down_days: number }
export const DEFAULT_EQUIPMENT_TARGETS: EquipmentTargets = { availability_target_pct: null, utilisation_target_pct: null, escalation_down_days: 2 };
export async function getTargets(): Promise<EquipmentTargets> {
  const rows = (await call('get_equipment_targets')) as EquipmentTargets[] | null;
  return rows?.[0] ?? DEFAULT_EQUIPMENT_TARGETS;
}
export async function setTargets(t: { availability: string | null; utilisation: string | null; escalationDays: string }): Promise<void> {
  await call('set_equipment_targets', { p_availability: t.availability, p_utilisation: t.utilisation, p_escalation_days: t.escalationDays });
}

export interface RentalCheckDay { date: string; status: EquipmentStatus; proven: boolean; deducted: boolean; proofs: { id: string; file_name: string; file_path: string }[] }
export interface RentalCheckResult { currency: string | null; rental_amount: string; deduction: string; expected_amount: string; difference: string | null; days: RentalCheckDay[]; unproven_days: string[]; included_unproven_reason: string | null }
export async function rentalCheck(assetId: string, from: string, to: string, invoiceAmount?: string | null, includeUnprovenReason?: string | null): Promise<RentalCheckResult> {
  return (await call('equipment_rental_check', { p_asset: assetId, p_from: from, p_to: to, p_invoice_amount: invoiceAmount ?? null, p_include_unproven_reason: includeUnprovenReason ?? null })) as RentalCheckResult;
}
export async function proofUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('equipment-proof').createSignedUrl(path, 60);
  if (error) throw toAppError(error);
  if (!data?.signedUrl) throw new AppError('Proof link is unavailable');
  return data.signedUrl;
}

export interface HourlyRentalInput {
  assetId: string; from: string; to: string; contractedHours: string; invoiceHours: string;
  broken: { date: string; hours: string }[]; state: 'checked' | 'disputed' | null;
  invoiceId?: string; note?: string;
}
export interface HourlyRentalResult {
  contracted_hours: string; broken_hours: string; billable_hours: string; invoice_hours: string;
  rate: string; currency: string; deduction: string; expected_amount: string;
  state: 'checked' | 'disputed' | null;
  days: { date: string; hours: number; proven: boolean; proofs: { id: string; file_name: string; file_path: string }[] }[];
}
export async function hourlyRentalCheck(v: HourlyRentalInput): Promise<HourlyRentalResult> {
  return await call('check_hourly_rental', { p_asset: v.assetId, p_from: v.from, p_to: v.to,
    p_contracted: v.contractedHours, p_invoice: v.invoiceHours, p_broken: v.broken, p_state: v.state,
    p_invoice_id: v.invoiceId ?? null, p_note: v.note ?? null }) as HourlyRentalResult;
}
export interface SavedRentalCheck {
  id: string; state: 'checked' | 'disputed'; note: string | null; invoice_number: string | null;
  period_from: string; period_to: string; created_at: string; author: string | null;
}
export async function savedRentalChecks(assetId?: string, procurementId?: string): Promise<SavedRentalCheck[]> {
  return await call('get_hourly_rental_checks', { p_asset: assetId ?? null, p_procurement: procurementId ?? null }) as SavedRentalCheck[];
}
export async function rentalInvoiceChoices(assetId: string): Promise<{ id: string; label: string }[]> {
  return await call('hourly_rental_invoice_choices', { p_asset: assetId }) as { id: string; label: string }[];
}
