import { AppError } from '@/src/lib/appError';
import { signAttachmentUrl, uploadThenRecord } from '@/src/lib/attachments';
import { FILE_MIME_BY_EXT } from '@/src/lib/fileConstants';
import { answerOf, done, idOf, listOf } from '@/src/lib/paymentRequests/answer';
import { MAX_FILE_BYTES, PAYMENT_LIST_PAGE_SIZE, PAYMENT_REQUEST_FILES_BUCKET, type PaymentRequestRepository } from '@/src/lib/paymentRequests/contract';
import { sanitizeFilename } from '@/src/lib/storageKey';
import { supabase } from '@/src/lib/supabase/client';
import { fileRefusal } from '@/src/lib/validateFile';

/**
 * Payment requests: one call for each database function (migrations 3231, 3239, 3262 and 3267 state who may call it and what it refuses).
 * org_id is never sent. An argument that is left out keeps the default of the function.
 */
type Requests = PaymentRequestRepository;

export const saveSettings: Requests['saveSettings'] = (input) => answerOf(supabase.rpc('set_payment_request_settings', {
  p_enabled: input.enabled, p_number_prefix: input.numberPrefix, p_number_width: input.numberWidth, p_next_number: input.nextNumber,
  p_skip_project_approval: input.skipProjectApproval, p_documents_check_on: input.documentsCheckOn, p_tax_check_on: input.taxCheckOn,
  p_fast_track_enabled: input.fastTrackEnabled,
}), ['enabled']);

export const readSettings: Requests['readSettings'] = () => answerOf(supabase.rpc('payment_request_settings_read'), ['enabled']);

export const saveRequiredDocument: Requests['saveRequiredDocument'] = (input) => idOf(supabase.rpc('payment_required_document_save', {
  p_kind: input.kind, p_name: input.name, p_min_amount: input.minAmount ?? undefined, p_note: input.note, p_tax_document: input.taxDocument, p_sort: input.sort, p_id: input.id,
}));

export const archiveRequiredDocument: Requests['archiveRequiredDocument'] = (id) => done(supabase.rpc('payment_required_document_archive', { p_id: id }));

export const listRequests: Requests['list'] = (filter = {}, cursor = null, limit = PAYMENT_LIST_PAGE_SIZE) => answerOf(
  supabase.rpc('payment_requests_list', { p_filter: filter, p_cursor: cursor ?? undefined, p_limit: limit }), ['rows', 'counts', 'paused']);

export const getRequest: Requests['get'] = (id) => answerOf(
  supabase.rpc('payment_request_detail', { p_request_id: id }), ['request', 'steps', 'documents', 'files', 'events', 'may']);

export const readContext: Requests['context'] = (input) => answerOf(supabase.rpc('payment_request_context', {
  p_procurement_id: input.procurementId ?? undefined, p_project_id: input.projectId ?? undefined, p_doc_kind: input.docKind ?? undefined, p_amount: input.amount ?? undefined,
}), ['required_documents', 'channels', 'paused']);

export const saveDraft: Requests['saveDraft'] = (fields, ids = {}) => answerOf(supabase.rpc('payment_request_save_draft', {
  p_fields: fields, p_request_id: ids.requestId ?? undefined, p_client_request_id: ids.clientRequestId ?? undefined,
}), ['id', 'documents']);

export const attachFile: Requests['attach'] = (input) => idOf(supabase.rpc('payment_request_attach', {
  p_request_id: input.requestId, p_path: input.path, p_name: input.name, p_size: input.size, p_mime: input.mime,
  p_document_ids: input.documentIds ? [...input.documentIds] : undefined, p_replaces_file_id: input.replacesFileId ?? undefined,
}));

/** The object path of a file is {organisation}/{request}/{file}/{name}. The bucket policy and `payment_request_attach` read its first two parts. */
export const uploadFile: Requests['upload'] = async ({ orgId, requestId, file, documentIds, replacesFileId }) => {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  // The type comes first here. Without a limit, the only refusal left is the type.
  if (fileRefusal(file, Infinity)) throw new AppError(`File type not allowed (${extension})`);
  if (file.size > MAX_FILE_BYTES) throw new AppError('PR_FILE_SIZE: the file is above the limit', '23514');
  const mime = FILE_MIME_BY_EXT[extension];
  const path = `${orgId}/${requestId}/${crypto.randomUUID()}/${sanitizeFilename(file.name)}`;
  return uploadThenRecord({
    bucket: PAYMENT_REQUEST_FILES_BUCKET, path, file, contentType: mime,
    record: () => attachFile({ requestId, path, name: file.name, size: file.size, mime, documentIds, replacesFileId }),
  });
};

export const signFileUrl: Requests['fileUrl'] = (path) => signAttachmentUrl(PAYMENT_REQUEST_FILES_BUCKET, path);

export const detachFile: Requests['detach'] = (documentId, fileId) => done(supabase.rpc('payment_request_detach_from_document', { p_document_id: documentId, p_file_id: fileId }));
export const sendRequest: Requests['send'] = (id) => answerOf(supabase.rpc('payment_request_send', { p_request_id: id }), ['id', 'status']);
export const cancelRequest: Requests['cancel'] = (id, reason) => answerOf(supabase.rpc('payment_request_cancel', { p_request_id: id, p_reason: reason ?? undefined }), ['id', 'status']);

export const decideStep: Requests['decide'] = (input) => answerOf(supabase.rpc('payment_request_decide', {
  p_step_id: input.stepId, p_decision: input.decision, p_seen: input.seen, p_comment: input.comment ?? undefined, p_tax_type: input.taxType ?? undefined, p_tax_amount: input.taxAmount ?? undefined,
}), ['request_id', 'status']);

export const recordMatchLines: Requests['recordMatchLines'] = (requestId, lines, seen) => idOf(supabase.rpc('payment_request_record_match_lines', {
  p_request_id: requestId, p_lines: [...lines], p_seen: seen,
}));

export const saveStepPeople: Requests['saveStepPeople'] = (step, userIds, expectedUserIds) => answerOf(supabase.rpc('payment_request_step_people_save', {
  p_step: step, p_user_ids: [...userIds], p_expected_user_ids: expectedUserIds ? [...expectedUserIds] : undefined,
}), ['step', 'user_ids']);

export const refreshHolders: Requests['refreshHolders'] = () => answerOf(supabase.rpc('payment_request_refresh_holders'), ['updated', 'stuck_request_ids']);
export const takeOverRequest: Requests['takeOver'] = (id) => done(supabase.rpc('payment_request_take_over', { p_request_id: id }));
export const linkOrder: Requests['linkOrder'] = (id, procurementId) => answerOf(
  supabase.rpc('payment_request_link_order', { p_request_id: id, p_procurement_id: procurementId }), ['request_id', 'procurement_id']);
export const moveRoute: Requests['moveRoute'] = (id, handling, reason) => answerOf(
  supabase.rpc('payment_request_move_route', { p_request_id: id, p_handling: handling, p_reason: reason }), ['request_id', 'handling']);
export const setFirstPaymentTax: Requests['setFirstPaymentTax'] = (invoiceId, withheldType, withheldAmount) => done(supabase.rpc('payment_request_set_first_payment_tax', {
  p_invoice_id: invoiceId, p_withheld_type: withheldType ?? undefined, p_withheld_amount: withheldAmount,
}));
export const listFastTrackBills: Requests['fastTrackBills'] = () => listOf(supabase.rpc('payment_request_fast_track_bills'));
export const listBillFiles: Requests['billFiles'] = (procurementId) => listOf(supabase.rpc('payment_request_bill_files', { p_procurement_id: procurementId }));
export const readErpBillFacts: Requests['erpBillFacts'] = (id) => answerOf(supabase.rpc('payment_request_erp_bill_facts', { p_request_id: id }), ['request_id', 'procurement_id', 'amount']);

export const previewHistoryImport: Requests['importPreview'] = (rows) => listOf(supabase.rpc('payment_request_import_preview', { p_rows: [...rows] }));
export const saveHistoryImport: Requests['importSave'] = (input) => answerOf(supabase.rpc('payment_request_import_save', {
  p_rows: [...input.rows], p_batch_id: input.batchId ?? undefined, p_allowed_hosts: input.allowedHosts ? [...input.allowedHosts] : undefined,
}), ['batch_id', 'rows']);
export const readHistoryImportResult: Requests['importResult'] = (batchId) => answerOf(
  // NULL is intended: it asks for the last import. The generated type has no nullable argument.
  supabase.rpc('payment_request_import_result', { p_batch_id: batchId as string }), ['batch_id', 'created_at', 'created_by_name', 'rows', 'links', 'totals']);
