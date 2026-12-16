import { toStorageAppError } from '@/src/lib/storageError';
import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import type { Tables, TablesInsert } from '@/src/lib/supabase/database.types';
import { assertMicrosoftReference, type MicrosoftReferenceInput } from '@/src/lib/m365/reference';
import { issueMicrosoftDocument } from '@/src/lib/m365/graphClient';
import { fetchAllPages } from '@/src/lib/pagedRead';

/**
 * project_documents DAL — per-project document register and upload helpers.
 *
 * A project-register entry can be a PMO-held upload, a linked Microsoft file, a
 * reference-only Microsoft folder, or have no attached source yet. File upload is
 * supported by prepareUpload/confirmUpload below; metadata create/edit writes do not
 * set `file_path`.
 *
 * org_id is NEVER sent from the client — the column default + the `project_documents_write`
 * RLS policy (org_id = auth_org_id() AND the 4 write-roles AND the parent project is in-org)
 * are the authority. Every write throws an `AppError` preserving the Postgres `code` so the UI
 * can classify the toast via `classifyMutationError`.
 */

export type ProjectDocumentRow = Tables<'project_documents'>;
export type DocStatus = ProjectDocumentRow['status'];

/** The category a caller picked from the categories they may see (#2579). Wins over the name; org_id is never sent. */
export interface DocumentCategoryRef {
  category_id?: string;
}

/** The metadata fields a create/edit form supplies. org_id / author_id / status are NOT here. */
export interface ProjectDocumentInput extends DocumentCategoryRef {
  code: string;
  /** The category's name. Sent only when `category_id` is absent (a caller that knows no id); the server resolves the name. */
  category: string;
  title: string;
  revision: string;
  doc_date: string;
  source?: 'onedrive';
  microsoft?: MicrosoftReferenceInput;
}

/** Shape of a PostgREST/Postgres error we surface (only the fields we read). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
  details?: string;
}

/**
 * Throws an `AppError` preserving the verbatim message AND the Postgres error `code`
 * (e.g. `42501` RLS-rejected) so the UI can classify the toast.
 */
function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/** Empty optional text → null (so a blank input never writes an empty string). */
const nullable = (v: string): string | null => {
  const t = v.trim();
  return t === '' ? null : t;
};

/** The category columns of a write: the reference when the caller has one, else the name for the server to resolve (FR-DCV-007/008). */
const categoryColumns = (input: Pick<ProjectDocumentInput, 'category' | 'category_id'>) =>
  input.category_id ? { category_id: input.category_id } : { category: input.category.trim() };

export interface DocumentRegisterPageOptions {
  page: number;
  pageSize: number;
  search: string;
  category: string;
  status: string;
  source: string;
  sortKey: string;
  sortDirection: 'asc' | 'desc';
  grouped: boolean;
  drawerId?: string | null;
  categoryLabels?: Record<string, string>;
  statusLabels?: Record<string, string>;
  revisionLabel?: string;
}

export interface DocumentRegisterPage {
  rows: ProjectDocumentRow[];
  total: number;
  registerTotal: number;
  categories: string[];
  folders: ProjectDocumentRow[];
  lineage: ProjectDocumentRow[];
  drawer: ProjectDocumentRow | null;
  missing: number;
  expired: number;
}

export async function listDocumentRegisterPage(projectId: string, options: DocumentRegisterPageOptions): Promise<DocumentRegisterPage> {
  const { data, error } = await supabase.rpc('project_document_register_page', { p_project_id: projectId, p_options: { ...options } });
  if (error) throwWrite(error);
  if (!data) throw new AppError('Document register returned no result');
  // The function returns jsonb: check the shape the screen relies on before trusting the interface above.
  const page = data as unknown as DocumentRegisterPage;
  if (!Array.isArray(page.rows) || typeof page.total !== 'number') throw new AppError('Document register returned an unexpected result');
  return page;
}

/**
 * List the document register for a project (AC-DOC-001). org_id is NEVER sent — RLS
 * (project_documents_select: org_id = auth_org_id()) scopes rows. Ordered by code (nulls
 * last via the DB default), then created_at and id, for a stable, scannable list. Throws an
 * `AppError` (code preserved) on failure.
 */
export async function listProjectDocuments(projectId: string): Promise<ProjectDocumentRow[]> {
  return fetchAllPages(async (from, to) => {
    const result = await supabase
    .from('project_documents')
    .select('*')
    .eq('project_id', projectId)
    .order('code', { nullsFirst: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to);
    if (result.error) throwWrite(result.error);
    return result;
  });
}

/**
 * The slice of a project's document register that one work order's record page shows: the documents filed
 * on the work order itself, plus the named linked documents (acceptance and claim documents, which may carry no
 * work-order id). Same table, same project filter, same order and RLS as `listProjectDocuments`, but the
 * database narrows the rows instead of the page reading the whole register and filtering it. Ids are
 * restricted to uuid shape before they reach the filter string.
 */
export async function listWorkOrderDocuments(projectId: string, workOrderId: string, linkedIds: string[]): Promise<ProjectDocumentRow[]> {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ids = [...new Set(linkedIds)].filter((id) => uuid.test(id));
  const scope = ids.length > 0
    ? `work_order_id.eq.${workOrderId},id.in.(${ids.join(',')})`
    : `work_order_id.eq.${workOrderId}`;
  return fetchAllPages(async (from, to) => {
    const result = await supabase
      .from('project_documents')
      .select('*')
      .eq('project_id', projectId)
      .or(scope)
      .order('code', { nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (result.error) throwWrite(result.error);
    return result;
  });
}

/**
 * Fetch a single document by id (AC-DOC-002), or null when not found / not readable.
 * org_id is NEVER sent — RLS scopes the row. Throws an `AppError` on a genuine query error.
 */
export async function getProjectDocument(id: string): Promise<ProjectDocumentRow | null> {
  const { data, error } = await supabase
    .from('project_documents')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throwWrite(error);
  return data ?? null;
}

/** Validate a Microsoft reference and map it to the `project_documents` columns it is stored in. */
function referenceColumns(reference: MicrosoftReferenceInput, failure = 'Cannot link this item.') {
  try {
    assertMicrosoftReference(reference);
  } catch {
    throw new AppError(failure, '23514', 'm365-reference-invalid');
  }
  return {
    source: 'onedrive' as const,
    ms_drive_id: reference.drive_id,
    ms_item_id: reference.item_id,
    ms_web_url: reference.web_url,
    ms_item_name: reference.name,
    ms_item_kind: reference.item_kind,
  };
}

/**
 * Create a document register entry (AC-DOC-003). org_id is NEVER sent — the column default +
 * the `project_documents_write` WITH CHECK are the authority. `author_id` is stamped from the
 * current user id (passed by the hook) for the approver-≠-author SoD; `status` defaults to
 * `Draft` server-side. This metadata insert leaves `file_path` unset; uploads are supported
 * separately through prepareUpload/confirmUpload below. Returns the new row.
 * Throws an `AppError` (code preserved, e.g. `42501`) on failure.
 */
export async function createProjectDocument(
  projectId: string,
  input: ProjectDocumentInput,
  authorId: string | null,
  workOrderId?: string | null,
): Promise<ProjectDocumentRow> {
  if ((input.source === 'onedrive') !== Boolean(input.microsoft)) {
    throw new AppError('Cannot link this item.', '23514', 'm365-reference-invalid');
  }
  const reference = input.microsoft ? referenceColumns(input.microsoft) : {};
  // `category_id` is resolved from the category text by the resolve_project_document_category trigger (migration 1165),
  // which introspection cannot see, so the generated Insert type requires what the legacy text path never sends.
  const row = {
    project_id: projectId,
    code: nullable(input.code),
    ...categoryColumns(input),
    title: input.title.trim(),
    revision: nullable(input.revision),
    doc_date: nullable(input.doc_date),
    author_id: authorId,
    ...(workOrderId ? { work_order_id: workOrderId } : {}),
    ...reference,
  } satisfies Omit<TablesInsert<'project_documents'>, 'category_id'>;
  const { data, error } = await supabase
    .from('project_documents')
    .insert(row as TablesInsert<'project_documents'>)
    .select()
    .single();
  if (error) throwWrite(error);
  return data as ProjectDocumentRow;
}

/**
 * Update a document's metadata fields by id (AC-DOC-004). org_id is NEVER sent — RLS scopes the
 * update. The status workflow (transitionProjectDocument) and `author_id` (server-stamped) are
 * intentionally NOT touched here — a metadata edit never moves the workflow or rewrites authorship.
 * Throws an `AppError` (code preserved) on failure.
 */
export async function linkMicrosoftDocument(
  id: string,
  reference: MicrosoftReferenceInput,
): Promise<void> {
  const columns = referenceColumns(reference);
  const { data, error } = await supabase
    .from('project_documents')
    .update(columns)
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Document not found or you do not have permission to edit it.');
}

/**
 * Attach a file already stored in SharePoint (by the custody upload) to a Draft document, replacing any
 * private upload on the row in the SAME statement (`source: upload -> onedrive`, `file_path -> null`). One
 * UPDATE, so a refused write leaves the previous attachment untouched; migration 0409's guard and the
 * source check are the authority (Draft, author or Admin).
 */
export async function attachMicrosoftUpload(
  id: string,
  reference: MicrosoftReferenceInput,
): Promise<void> {
  const columns = referenceColumns(reference, 'Cannot attach this file.');
  const { data, error } = await supabase
    .from('project_documents')
    .update({ ...columns, file_path: null, ms_item_kind: 'file' })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Document not found or you do not have permission to edit it.');
}

export async function unlinkMicrosoftDocument(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('project_documents')
    .update({
      source: null,
      ms_drive_id: null,
      ms_item_id: null,
      ms_web_url: null,
      ms_item_name: null,
      ms_item_kind: null,
    })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Document not found or you do not have permission to edit it.');
}

export async function updateProjectDocument(id: string, input: ProjectDocumentInput): Promise<void> {
  const { data, error } = await supabase
    .from('project_documents')
    .update({
      code: nullable(input.code),
      ...categoryColumns(input),
      title: input.title.trim(),
      revision: nullable(input.revision),
      doc_date: nullable(input.doc_date),
    })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Document not found or you do not have permission to edit it.');
}

/**
 * Move a document to the next workflow status (AC-DOC-005): Draft → Issued → Approved/Rejected → Closed.
 * Routes through the SECURITY DEFINER `transition_document_status` RPC (migration 0017) — the SOLE
 * writer of `project_documents.status`. The RPC re-asserts org + the master-data role gate + the legal
 * status map + the approver-≠-author SoD (the actor moving a document to Approved/Rejected may NOT be
 * its author). org_id is NEVER sent — the RPC derives it from auth context. A direct table UPDATE of
 * `status` is denied server-side (the column is no longer granted), so this RPC is the only path. The
 * error `code` is preserved (42501 not-permitted/SoD, P0001 illegal-stage) so the UI classifies the toast.
 */
export async function transitionProjectDocument(id: string, status: DocStatus): Promise<void> {
  if (status === 'Issued') {
    const { data, error } = await supabase
      .from('project_documents')
      .select('source,ms_item_kind')
      .eq('id', id)
      .maybeSingle();
    if (error) throwWrite(error);
    const document = data as { source?: string | null; ms_item_kind?: string | null } | null;
    if (document?.source === 'onedrive' && document.ms_item_kind === 'file') {
      await issueMicrosoftDocument(id);
      return;
    }
  }
  const { error } = await supabase.rpc('transition_document_status', {
    p_doc_id: id,
    p_to: status,
  });
  if (error) throwWrite(error);
}

/**
 * Hard-delete a document by id (AC-DOC-006) — Admin only.
 * For Draft documents, also removes the associated storage object (if any).
 */
export async function deleteProjectDocument(id: string): Promise<void> {
  const doc = await getProjectDocument(id);
  const { data, error } = await supabase.from('project_documents').delete().eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Document not found or you do not have permission to delete it.');
  if (doc?.file_path) {
    await cleanupStorageObject(doc.file_path);
  }
}

/**
 * #3515: the author takes away their own Draft entry that holds no file, no Microsoft link and no revision, e.g. after a
 * failed upload. A narrow database action, so it works for every role that can add documents while Admin-only delete stays.
 */
export async function discardEmptyDraftDocument(id: string): Promise<void> {
  const { error } = await supabase.rpc('discard_own_empty_draft_document', { p_doc_id: id });
  if (error) throwWrite(error);
}

// ── Storage operations ──────────────────────────────────────────────────────

import { buildStoragePath } from '@/src/lib/storageKey';
import { signAttachmentUrl } from '@/src/lib/attachments';
import {
  ALLOWED_FILE_TYPES,
  DENIED_EXTENSIONS,
} from '@/src/lib/fileConstants';

const BUCKET = 'project-documents';

function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  return lastDot >= 0 ? fileName.slice(lastDot).toLowerCase() : '';
}

function validateUploadExtension(fileName: string): void {
  const ext = getFileExtension(fileName);
  if (DENIED_EXTENSIONS.includes(ext)) {
    throw new AppError(`File type not allowed (${ext})`);
  }
  if (!ALLOWED_FILE_TYPES.includes(ext)) {
    throw new AppError(`File type not allowed (${ext})`);
  }
}

/**
 * Prepare a signed upload URL for a document file (FR-DOC-020).
 * Fetches the document row internally (org_id, project_id, file_path, status)
 * and builds the storage path — never takes orgId/projectId as parameters.
 * Validates the document is in Draft status before creating the URL.
 *
 * Returns { signedUrl, path, oldPath } for the hook to use with uploadWithProgress.
 */
export async function prepareUpload(
  docId: string,
  fileName: string,
): Promise<{ signedUrl: string; path: string; oldPath: string | null }> {
  validateUploadExtension(fileName);
  const { data: doc, error: fetchError } = await supabase
    .from('project_documents')
    .select('id, org_id, project_id, file_path, status, source')
    .eq('id', docId)
    .maybeSingle();
  if (fetchError) throwWrite(fetchError);
  if (!doc) throw new AppError('Document not found');
  if (doc.status !== 'Draft') throw new AppError('Cannot upload to a document that is not Draft', '42501');
  if (doc.source === 'onedrive') {
    throw new AppError('This document already has a Microsoft reference.', '23514', 'm365-source-collision');
  }

  const path = buildStoragePath(doc.org_id, doc.project_id, docId, fileName);

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUploadUrl(path);
  if (error) throw toStorageAppError(error);
  if (!data?.signedUrl) throw new AppError('Could not create upload URL');

  return { signedUrl: data.signedUrl, path: data.path, oldPath: doc.file_path };
}

/**
 * Confirm an upload: update file_path on the document row (FR-DOC-025).
 * Called by the hook after uploadWithProgress succeeds.
 */
export async function confirmUpload(docId: string, path: string): Promise<void> {
  const { data, error } = await supabase
    .from('project_documents')
    .update({ file_path: path, source: 'upload' })
    .eq('id', docId)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Document not found or you do not have permission to edit it.');
}

/**
 * Delete a storage object (non-fatal — used for cleanup after replace or row delete).
 * Orphan-new is acceptable; cleanup is a nice-to-have.
 */
export async function cleanupStorageObject(filePath: string): Promise<void> {
  if (!filePath) return;
  const { error: _error } = await supabase.storage.from(BUCKET).remove([filePath]);
  // Non-fatal — orphan cleanup is low-severity
}

/**
 * Generate a signed URL for downloading/previewing a document file (FR-DOC-041).
 * Uses the shared attachment expiry. Returns the signed URL string.
 *
 * When `opts.download` is set, the URL forces a browser download via
 * `Content-Disposition: attachment` (Supabase `download` option) — required
 * because the signed URL is cross-origin (storage host), where the anchor
 * `download` attribute is ignored and inline-renderable types (images, PDFs)
 * would otherwise open in the tab instead of downloading. Preview omits it so
 * previewable types render inline in a new tab.
 */
export async function getSignedDownloadUrl(
  filePath: string,
  opts?: { download?: boolean; expiresIn?: number },
): Promise<string> {
  return signAttachmentUrl(BUCKET, filePath, opts);
}

/**
 * Create a revision (child) document row (FR-DOC-052).
 * Copies code/title/category from parent, bumps revision, sets parent_document_id.
 * File is NOT carried over (file_path = null). Author = current user.
 */
export async function createDocumentRevision(
  parentId: string,
  input: Pick<ProjectDocumentInput, 'title' | 'code' | 'category' | 'revision' | 'doc_date'>,
  authorId: string | null,
  microsoft?: MicrosoftReferenceInput,
): Promise<ProjectDocumentRow> {
  const reference = microsoft ? referenceColumns(microsoft) : {};
  const parent = await getProjectDocument(parentId);
  if (!parent) throw new AppError('Parent document not found');

  const { data, error } = await supabase
    .from('project_documents')
    .insert({
      project_id: parent.project_id,
      code: nullable(input.code),
      // a revision keeps its parent's category (OD-DCV-8); the server refuses any other
      category_id: parent.category_id,
      title: input.title.trim(),
      revision: nullable(input.revision),
      doc_date: nullable(input.doc_date),
      status: 'Draft',
      author_id: authorId,
      parent_document_id: parentId,
      // One child INSERT carries the reference; the old pin/baseline is never inherited.
      ...reference,
    })
    .select()
    .single();
  if (error) throwWrite(error);
  return data as ProjectDocumentRow;
}

/**
 * Get the child document (successor) of a parent, for lineage display.
 * Returns null if no child exists.
 */
export async function getChildDocument(parentId: string): Promise<ProjectDocumentRow | null> {
  const { data, error } = await supabase
    .from('project_documents')
    .select('*')
    .eq('parent_document_id', parentId)
    .maybeSingle();
  if (error) throwWrite(error);
  return data ?? null;
}
