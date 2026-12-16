import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { type AttachmentRefusal, attachmentRefusal, signAttachmentUrl, uploadThenRecord } from '@/src/lib/attachments';
import { sanitizeFilename } from '@/src/lib/storageKey';
import type { Tables } from '@/src/lib/supabase/database.types';
import { assertAmountFitsColumn, assertWritableCurrency } from '@/src/lib/currencyWrite';
import { nullableArg } from './nullableArg';
import { fetchAllPages } from '@/src/lib/pagedRead';

/**
 * Third-party inspections (#2580, migrations 1130-1134). One row per external test of a work order. Every write is an RPC
 * (the table has no client write grant) and every state rule is a database trigger: this module only calls them. The cost read
 * returns null amounts to a caller outside Admin/Executive/Finance/Project Manager (server-side), so the screen is not the fence.
 */
export type InspectionRow = Tables<'third_party_inspections'>;
/** What the list read returns: the planning estimate and its currency are not client-readable (money roles read them
 * through `tpi_costs`), so the projection is the row without them rather than a full `InspectionRow`. */
export type InspectionListRow = Omit<InspectionRow, 'estimate' | 'estimate_currency'>;
export type InspectionFileRow = Tables<'third_party_inspection_files'>;
export type InspectionStatus = 'requested' | 'purchase_raised' | 'invited' | 'executed' | 'reported' | 'cancelled';
export type InspectionResult = 'pending' | 'pass' | 'fail' | 'conditional';
export type InspectionGate = 'readiness' | 'billing';

export const INSPECTION_FILE_MAX_COUNT = 10;
export const INSPECTION_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const INSPECTION_FILE_ALLOWED_MIME = [
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;

export type InspectionFileRefusal = AttachmentRefusal;

/** FR-TPI-013: why a report file may not be attached (null = fine). Mirrors the bucket and the database cap. */
export function inspectionFileRefusal(file: { size: number; type: string }, liveCount: number): InspectionFileRefusal | null {
  return attachmentRefusal(file, liveCount, { maxCount: INSPECTION_FILE_MAX_COUNT, maxBytes: INSPECTION_FILE_MAX_BYTES, allowedMime: INSPECTION_FILE_ALLOWED_MIME });
}

/**
 * The one meaning of "complete" (FR-TPI-016, OD-TPI-2): reported with pass or conditional, or waived. `fail` and `pending` are
 * not complete; a cancelled inspection is never complete. Mirrors `tpi_is_complete` in the database, which decides.
 */
export function isInspectionComplete(row: Pick<InspectionRow, 'status' | 'result' | 'waived_at'>): boolean {
  if (row.status === 'cancelled') return false;
  if (row.waived_at) return true;
  return row.status === 'reported' && (row.result === 'pass' || row.result === 'conditional');
}

/** A required inspection that is not complete blocks its gate. */
export function isInspectionBlocking(row: Pick<InspectionRow, 'status' | 'result' | 'waived_at' | 'required_for'>): boolean {
  return row.status !== 'cancelled' && row.required_for.length > 0 && !isInspectionComplete(row);
}

/** Overdue: past its planned calendar date and not reported or cancelled (compared as dates, never as instants). */
export function isInspectionOverdue(row: Pick<InspectionRow, 'status' | 'planned_date'>, today: string): boolean {
  return row.status !== 'reported' && row.status !== 'cancelled' && row.planned_date < today;
}

export interface InspectionCostRow {
  inspection_id: string;
  currency: string | null;
  committed: number | null;
  billed: number | null;
  estimate: number | null;
  estimate_currency: string | null;
}

export interface InspectionPrerequisite {
  id: string;
  title: string;
  status: InspectionStatus;
  result: InspectionResult;
  waived_at: string | null;
  waiver_reason: string | null;
  complete: boolean;
}
export interface InspectionPrerequisites { complete: boolean; inspections: InspectionPrerequisite[] }

export interface InspectionInput {
  workOrderId: string;
  title: string;
  testKind: string | null;
  plannedDate: string;
  vendorId: string | null;
  estimate: number | null;
  estimateCurrency: string | null;
  note: string | null;
  requiredFor: InspectionGate[];
}

// Everything but the planning estimate: that column is not readable by the client (money roles read it through tpi_costs).
const COLUMNS = 'id, org_id, work_order_id, project_id, title, test_kind, planned_date, vendor_id, note, required_for, section_id, status, result, procurement_id, purchase_raised_at, purchase_raised_by, invited_on, invited_who, invited_how, invited_by, executed_on, executed_by, reported_at, reported_by, waived_at, waived_by, waiver_reason, cancelled_at, cancelled_by, cancel_reason, overdue_notified_at, created_by, created_at, updated_at';
const LIST_LIMIT = 200;

/** The inspections of one work order, oldest first. RLS scopes rows to the caller's organisation. */
export async function listWorkOrderInspections(workOrderId: string): Promise<InspectionListRow[]> {
  const { data, error } = await supabase
    .from('third_party_inspections')
    .select(COLUMNS)
    .eq('work_order_id', workOrderId)
    .order('created_at', { ascending: true })
    .limit(LIST_LIMIT);
  if (error) throw toAppError(error);
  return data ?? [];
}

export async function getInspectionCosts(workOrderId: string): Promise<InspectionCostRow[]> {
  const { data, error } = await supabase.rpc('tpi_costs', { p_work_order_id: workOrderId });
  if (error) throw toAppError(error);
  return (data ?? []) as InspectionCostRow[];
}

export async function getInspectionPrerequisites(workOrderId: string, gate: InspectionGate): Promise<InspectionPrerequisites> {
  const { data, error } = await supabase.rpc('work_order_inspection_prerequisites', {
    p_work_order_id: workOrderId, p_section_id: nullableArg(null as string | null), p_gate: gate,
  });
  if (error) throw toAppError(error);
  // `work_order_inspection_prerequisites` is declared `returns jsonb`, so the generated type is `Json` and the
  // shape below is stated here, not by the compiler (see scripts/check-typed-dals.mjs).
  return data as unknown as InspectionPrerequisites;
}

async function call<T>(p: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>): Promise<T | null> {
  const { data, error } = await p;
  if (error) throw toAppError(error);
  return data;
}

export async function createInspection(input: InspectionInput): Promise<string> {
  // The planning estimate is optional; when present it needs a real currency and an amount the column holds exactly (a blank is null, zero is zero).
  if ((input.estimate === null) !== (input.estimateCurrency === null)) throw new AppError('An estimate needs its currency', '23514', 'estimate-currency-pair');
  if (input.estimate !== null) { assertAmountFitsColumn(input.estimate, 'estimate-invalid'); assertWritableCurrency(input.estimateCurrency); }
  const id = await call(supabase.rpc('tpi_create', {
    p_work_order_id: input.workOrderId, p_title: input.title, p_test_kind: nullableArg(input.testKind),
    p_planned_date: input.plannedDate, p_vendor_id: nullableArg(input.vendorId),
    p_estimate: nullableArg(input.estimate), p_estimate_currency: nullableArg(input.estimateCurrency),
    p_note: nullableArg(input.note), p_required_for: input.requiredFor,
  }));
  return id as string;
}

export const raiseInspectionPurchase = (id: string, procurementId?: string | null) =>
  call(supabase.rpc('tpi_raise_purchase', { p_id: id, p_procurement_id: nullableArg(procurementId ?? null) })).then((v) => v as string);
export const recordInspectionInvitation = (id: string, on: string, who: string | null, how: string | null) =>
  call(supabase.rpc('tpi_record_invitation', { p_id: id, p_invited_on: on, p_invited_who: nullableArg(who), p_invited_how: nullableArg(how) })).then(() => undefined);
export const recordInspectionExecution = (id: string, on: string) =>
  call(supabase.rpc('tpi_record_execution', { p_id: id, p_executed_on: on })).then(() => undefined);
export const recordInspectionReport = (id: string, result: InspectionResult) =>
  call(supabase.rpc('tpi_record_report', { p_id: id, p_result: result })).then(() => undefined);
export const waiveInspection = (id: string, reason: string) =>
  call(supabase.rpc('tpi_waive', { p_id: id, p_reason: reason })).then(() => undefined);
export const cancelInspection = (id: string, reason: string) =>
  call(supabase.rpc('tpi_cancel', { p_id: id, p_reason: reason })).then(() => undefined);

export function buildInspectionFilePath(orgId: string, inspectionId: string, fileId: string, filename: string): string {
  return `${orgId}/${inspectionId}/${fileId}/${sanitizeFilename(filename)}`;
}

/** Live files for a section, newest first within each inspection, with the same per-inspection cap. */
export async function listInspectionFilesBatch(inspectionIds: readonly string[]): Promise<InspectionFileRow[]> {
  const ids = [...new Set(inspectionIds)];
  const out: InspectionFileRow[] = [];
  const counts = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await fetchAllPages<InspectionFileRow>((from, to) => supabase
      .from('third_party_inspection_files').select('*')
      .in('inspection_id', ids.slice(i, i + 100)).is('archived_at', null)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to));
    for (const row of rows) {
      const count = counts.get(row.inspection_id) ?? 0;
      if (count < INSPECTION_FILE_MAX_COUNT) out.push(row);
      counts.set(row.inspection_id, count + 1);
    }
  }
  return out;
}

/** Upload the object, then record it. The org segment comes from the inspection row, never from the caller. */
export async function addInspectionFile(inspection: Pick<InspectionRow, 'id' | 'org_id'>, file: File, liveCount: number): Promise<InspectionFileRow> {
  const refusal = inspectionFileRefusal(file, liveCount);
  if (refusal) throw new AppError(`report file refused: ${refusal}`, 'inspection-file-' + refusal);
  const fileId = crypto.randomUUID();
  const path = buildInspectionFilePath(inspection.org_id, inspection.id, fileId, file.name);
  return uploadThenRecord({
    bucket: 'inspection-reports', path, file,
    record: async () => {
      const { data, error } = await supabase
        .from('third_party_inspection_files')
        .insert({ id: fileId, inspection_id: inspection.id, file_path: path, title: file.name })
        .select()
        .single();
      if (error) throw toAppError(error);
      return data as InspectionFileRow;
    },
  });
}

export async function getInspectionFileUrl(path: string): Promise<string> {
  return signAttachmentUrl('inspection-reports', path);
}
