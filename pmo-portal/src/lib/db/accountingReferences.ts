import { answerOf, done, listOf } from '@/src/lib/paymentRequests/answer';
import type { AccountingReferenceRepository } from '@/src/lib/paymentRequests/contract';
import { supabase } from '@/src/lib/supabase/client';

/** Accounting references, the export and the counts: one call for each function of migration 3257. org_id is never sent. */
type References = AccountingReferenceRepository;

export const setReference: References['set'] = (entity, entityId, reference) => done(
  supabase.rpc('accounting_reference_set', { p_entity_type: entity, p_entity_id: entityId, p_reference: reference }));
export const previewReferenceImport: References['importPreview'] = (rows) => listOf(supabase.rpc('accounting_reference_import_preview', { p_rows: [...rows] }));
export const saveReferenceImport: References['importSave'] = (rows) => listOf(supabase.rpc('accounting_reference_import_save', { p_rows: [...rows] }));
export const listExportRows: References['exportRows'] = (from, to, cursor) => answerOf(
  supabase.rpc('payment_export_rows', { p_from: from, p_to: to, p_cursor: cursor ?? undefined }), ['rows']);
export const readCounts: References['krCounts'] = (month) => answerOf(supabase.rpc('payment_request_kr_counts', { p_month: month }), ['month', 'from_request', 'direct', 'direct_payments']);
