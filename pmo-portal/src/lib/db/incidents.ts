import { likeAny } from '@/src/lib/postgrestLike';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import type { Tables, TablesInsert, TablesUpdate } from '@/src/lib/supabase/database.types';
import { sanitizeFilename } from '@/src/lib/storageKey';
import { ATTACHMENT_URL_SECONDS, signAttachmentUrl, uploadThenRecord } from '@/src/lib/attachments';

export type IncidentRow = Tables<'incident_reports'>;
export type IncidentSeverity = IncidentRow['severity']; // 'Low' | 'Medium' | 'High' | 'Critical'
export type IncidentStatus = IncidentRow['status']; // 'Open' | 'Investigating' | 'Closed'

/** One task of an issue as the detail page lists it (#2677). `tasks` is null when row security hides the task from the caller. */
export interface IncidentTaskLine {
  created_at: string;
  tasks: { id: string; name: string; status: string; assignee_id: string | null; end_date: string | null; project_id: string } | null;
}
/** An issue with its tasks (oldest first) embedded; `incident_tasks` is absent on legacy fixtures. */
export type IncidentDetailRow = IncidentRow & {
  incident_tasks?: IncidentTaskLine[];
  /** The names the page shows, read with the issue; null when row security hides the row from the caller. */
  assignee?: { full_name: string | null; email: string | null } | null;
  project?: { name: string; short_name: string | null } | null;
  work_order?: { wo_number: string | null; title: string } | null;
};

/**
 * The fields a "File incident" form supplies. org_id, status and reported_by are NEVER
 * among them — RLS stamps org_id (companies_write-style WITH CHECK), the column default
 * sets status='Open', and reported_by is stamped server-side from auth.uid() by the
 * `incident_reports_stamp_reporter` BEFORE INSERT trigger (migration 0017 — the audit
 * authenticity fix; it was previously never populated).
 */
export interface IncidentInput {
  incident_date: string; // ISO date (yyyy-mm-dd)
  type: string;
  severity: IncidentSeverity;
  location?: string;
  description?: string;
  /**
   * Optional link to the project the incident relates to (deep-links to /projects/:id).
   * `null`/omitted leaves the incident unlinked. The DB same-org guard (migration 0043)
   * rejects a cross-org project_id (42501) — org_id itself is NEVER sent (RLS authority).
   */
  project_id?: string | null;
  /** Site-issue fields (#2521). All optional; the database re-checks each (work order of the project, active assignee, future due time). */
  work_order_id?: string | null;
  assignee_id?: string | null;
  action?: string;
  /** ISO timestamp the fix is due. */
  due_at?: string | null;
}

export type IncidentFileRow = Tables<'incident_files'>;
export type IncidentFileKind = 'at_raise' | 'at_close';
export const INCIDENT_FILES_BUCKET = 'incident-files';
export const INCIDENT_FILE_MAX_BYTES = 15 * 1024 * 1024;
/** #3235: proof can be a video clip too — the common phone-camera formats, up to 50 MB (the bucket's cap). */
export const INCIDENT_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const INCIDENT_FILE_ACCEPT = 'image/*,video/mp4,video/quicktime,video/webm';

/** The size rule one file must pass, in words; null when it passes. Mirrors the bucket's 50 MB and the guard's per-type caps (2877). */
export function incidentFileSizeRefusal(file: Pick<File, 'size' | 'type'>): string | null {
  if (file.type.startsWith('video/')) return file.size > INCIDENT_VIDEO_MAX_BYTES ? 'A video can be at most 50 MB.' : null;
  return file.size > INCIDENT_FILE_MAX_BYTES ? 'A file can be at most 15 MB.' : null;
}

/** Shape of a PostgREST/Postgres error we surface (only the fields we read). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
}

/**
 * Throws an `AppError` preserving the verbatim message AND the Postgres error `code`
 * (e.g. `42501` RLS-rejected when a non-manager tries to update/close) so the UI can
 * classify the toast via `classifyMutationError`.
 */
function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/** Quote a user-typed term for a PostgREST `ilike`: `%`/`_` are LIKE metacharacters, `\\` escapes them, `"` ends the quoted value. */
/** The register's status filter + type/location search, shared by the page read and the full read. */
function withFilters<Q extends { eq: (c: string, v: string) => Q; or: (f: string) => Q; neq: (c: string, v: string) => Q; lt: (c: string, v: string) => Q }>(
  query: Q,
  params?: { status?: IncidentStatus; search?: string; overdue?: boolean; projectId?: string; workOrderId?: string; open?: boolean },
): Q {
  if (params?.workOrderId) query = query.eq('work_order_id', params.workOrderId);
  if (params?.status) query = query.eq('status', params.status);
  if (params?.open) query = query.neq('status', 'Closed');
  if (params?.projectId) query = query.eq('project_id', params.projectId);
  // Overdue = not Closed and past its due time, computed here from due_at (FR-SIL-022), not from the escalation job.
  if (params?.overdue) query = query.neq('status', 'Closed').lt('due_at', new Date().toISOString());
  const term = params?.search?.trim();
  if (!term) return query;
  const pattern = likeAny(term);
  return query.or(`type.ilike.${pattern},location.ilike.${pattern}`);
}

/**
 * List incident reports in the caller's org for the Incidents index (AC-IN-001). org_id is
 * NEVER sent — RLS (incident_reports_select: org_id = auth_org_id()) scopes the rows. Pass
 * `status` to narrow to one workflow state (Open / Investigating / Closed). Ordered by
 * incident_date descending (newest first) for a stable, scannable register. Throws an
 * `AppError` (code preserved) on failure.
 */
export async function listIncidents(params?: { status?: IncidentStatus; search?: string; overdue?: boolean; projectId?: string; workOrderId?: string }): Promise<IncidentRow[]> {
  return fetchAllPages((from, to) => {
    const query = withFilters(supabase.from('incident_reports').select('*'), params);
    return query.order('incident_date', { ascending: false }).order('id', { ascending: true }).range(from, to);
  });
}

/** The two fields the search palette shows for an incident. */
export type IncidentSearchRow = Pick<IncidentRow, 'id' | 'type'>;

/** The whole register as id and type only: the search palette never shows the long text columns. */
export async function listIncidentSearchRows(): Promise<IncidentSearchRow[]> {
  return fetchAllPages((from, to) => supabase.from('incident_reports').select('id, type')
    .order('incident_date', { ascending: false }).order('id', { ascending: true }).range(from, to)) as Promise<IncidentSearchRow[]>;
}

export { INCIDENTS_PAGE_SIZE } from './incidentsPageSize';

/**
 * ONE server page of the register (#1991): the optional status filter and the type/location
 * search run on the SERVER before the range, so a match on page 7 is found and counted. Same
 * order as `listIncidents`, plus the `id` tiebreak that makes an OFFSET page total. `total` is the
 * exact count of the FILTERED set. org_id is NEVER sent — RLS scopes the rows. A page error, or an
 * unresolved total, throws (never an empty page). Callers needing the whole set use `listIncidents`.
 */
export async function listIncidentsPage(input: {
  page: number;
  pageSize: number;
  status?: IncidentStatus;
  search?: string;
  overdue?: boolean;
  projectId?: string;
  workOrderId?: string;
}): Promise<{ rows: IncidentRow[]; total: number }> {
  const from = Math.max(0, input.page - 1) * input.pageSize;
  const { data, error, count } = await withFilters(
    supabase.from('incident_reports').select('*', { count: 'exact' }),
    input,
  )
    .order('incident_date', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + input.pageSize - 1);
  if (error) throwWrite(error);
  if (count === null || count === undefined) {
    throw new AppError('The incidents total could not be resolved.', 'COUNT_UNRESOLVED');
  }
  return { rows: data ?? [], total: count };
}

/** Exact count of every incident RLS lets the caller read — a head request, no row bodies ("x of y" denominator). */
export async function countIncidents(scope?: { projectId?: string; workOrderId?: string; open?: boolean }): Promise<number> {
  const { count, error } = await withFilters(
    supabase.from('incident_reports').select('id', { count: 'exact', head: true }),
    scope,
  );
  if (error) throwWrite(error);
  if (count === null || count === undefined) {
    throw new AppError('The incidents total could not be resolved.', 'COUNT_UNRESOLVED');
  }
  return count;
}

/**
 * Fetch a single incident by id (AC-IN-002), or null when not found / not readable. org_id
 * is NEVER sent — RLS scopes the row. Throws an `AppError` (code preserved) on a genuine
 * query error.
 */
export async function getIncident(id: string): Promise<IncidentDetailRow | null> {
  const { data, error } = await supabase
    .from('incident_reports')
    .select('*, assignee:profiles!assignee_id(full_name, email), project:projects!project_id(name, short_name), work_order:work_orders!work_order_id(wo_number, title), incident_tasks(created_at, tasks(id, name, status, assignee_id, end_date, project_id))')
    .eq('id', id)
    .order('created_at', { referencedTable: 'incident_tasks', ascending: true })
    .maybeSingle();
  if (error) throwWrite(error);
  return (data as IncidentDetailRow | null) ?? null;
}

/**
 * File an incident (AC-IN-003) — available to ANY member. org_id is NEVER sent (the column
 * default + `incident_reports_insert` WITH CHECK org_id = auth_org_id() are the authority);
 * `status` is NOT sent (the column default 'Open' applies); `reported_by` is stamped
 * server-side from auth.uid() by the BEFORE INSERT trigger (never sent from the client).
 * Empty optional fields (location/description) are omitted so they persist as NULL rather
 * than ''. An optional `project_id` links the incident to a project (omitted when none is
 * chosen → NULL); the migration-0043 same-org guard rejects a cross-org project_id (42501).
 * Returns the new row. Throws an `AppError` (code preserved) on failure.
 */
export async function createIncident(input: IncidentInput): Promise<IncidentRow> {
  const insert: TablesInsert<'incident_reports'> = {
    incident_date: input.incident_date,
    type: input.type,
    severity: input.severity,
  };
  if (input.location?.trim()) insert.location = input.location.trim();
  if (input.description?.trim()) insert.description = input.description.trim();
  // Only sent when a project is chosen — omitting it leaves project_id NULL (unlinked).
  if (input.project_id) insert.project_id = input.project_id;
  if (input.work_order_id) insert.work_order_id = input.work_order_id;
  if (input.assignee_id) insert.assignee_id = input.assignee_id;
  if (input.action?.trim()) insert.action = input.action.trim();
  if (input.due_at) insert.due_at = input.due_at;

  const { data, error } = await supabase
    .from('incident_reports')
    .insert(insert)
    .select()
    .single();
  if (error) throwWrite(error);
  return data as IncidentRow;
}

/**
 * Update an incident's editable detail fields by id (AC-IN-004) — managers only (the
 * `incident_reports_update` USING role gate is the authority; the FE is stricter still).
 * `status` is NOT touched here (the workflow uses `transitionIncident`); org_id is NEVER
 * sent. Empty optional fields are written as NULL. Throws an `AppError` (code preserved) on failure.
 */
export async function updateIncident(id: string, input: IncidentInput): Promise<void> {
  const patch: TablesUpdate<'incident_reports'> = {
    incident_date: input.incident_date,
    type: input.type,
    severity: input.severity,
    location: input.location?.trim() || null,
    description: input.description?.trim() || null,
    // Written explicitly (NULL when cleared) so an edit can both set AND remove the project link.
    project_id: input.project_id ?? null,
    work_order_id: input.work_order_id ?? null,
    assignee_id: input.assignee_id ?? null,
    action: input.action?.trim() || null,
    due_at: input.due_at ?? null,
  };
  const { data, error } = await supabase
    .from('incident_reports')
    .update(patch)
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Incident not found or you do not have permission to edit it.');
}

/**
 * Advance an incident's workflow status (AC-IN-004): Open → Investigating → Closed. Sets
 * ONLY the `status` column by id; org_id is NEVER sent. The `incident_reports_update` RLS
 * policy (Admin/Exec/PM/Finance) is the enforcement authority — a non-manager attempt is
 * rejected as a `42501` `AppError` (#534: a `using` denial hides the row rather than erroring, so
 * this asserts `.select('id')` actually returned the row instead of trusting a null `error`).
 */
export async function transitionIncident(id: string, status: IncidentStatus, closeNote?: string): Promise<void> {
  const patch: TablesUpdate<'incident_reports'> = { status };
  // The close note rides with the closing write (closed_at / closed_by are the database's, never sent).
  if (status === 'Closed' && closeNote?.trim()) patch.close_note = closeNote.trim();
  const { data, error } = await supabase
    .from('incident_reports')
    .update(patch)
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Incident not found or you do not have permission to change its status.');
}

/**
 * Hard-delete an incident by id (AC-IN-005) — Admin only. The `incident_reports_delete_admin_only`
 * RLS policy (migration 0017: org_id = auth_org_id() AND auth_role() = 'Admin') is the server
 * authority; the FE gate is the clarity projection. A non-Admin delete now throws a `42501`
 * `AppError` (#534) instead of the silent 0-row no-op this docstring used to describe —
 * `.select('id')` proves the row actually went away.
 * org_id is NEVER sent — RLS scopes the delete. Throws an `AppError` (code preserved) on failure.
 */
export async function deleteIncident(id: string): Promise<void> {
  const { data, error } = await supabase.from('incident_reports').delete().eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Incident not found or you do not have permission to delete it.');
}

/** The live attachments of an issue, oldest first (RLS: anyone who reads the issue reads them). */
export async function listIncidentFiles(incidentId: string): Promise<IncidentFileRow[]> {
  const { data, error } = await supabase
    .from('incident_files')
    .select('*')
    .eq('incident_id', incidentId)
    .is('archived_at', null)
    .order('created_at', { ascending: true })
    .limit(50); // bounded: the database allows at most 15 live files per issue
  if (error) throwWrite(error);
  return data ?? [];
}

/**
 * Upload one photo/video/PDF for an issue: the object first ({org}/{incident}/{file_id}/{filename}), then the row that
 * records it. A failed row insert removes the object so nothing is left orphaned. The org segment comes from the
 * issue row (RLS-scoped), never from the client. The database caps a photo at 15 MB, a video at 50 MB, 10 raise files
 * and 5 close files per issue.
 */
export async function uploadIncidentFile(input: {
  incident: Pick<IncidentRow, 'id' | 'org_id'>;
  kind: IncidentFileKind;
  file: File;
}): Promise<IncidentFileRow> {
  const { incident, kind, file } = input;
  const tooLarge = incidentFileSizeRefusal(file);
  if (tooLarge) throw new AppError(tooLarge, 'FILE_TOO_LARGE');
  const fileId = crypto.randomUUID();
  const path = `${incident.org_id}/${incident.id}/${fileId}/${sanitizeFilename(file.name)}`;
  return uploadThenRecord({
    bucket: INCIDENT_FILES_BUCKET, path, file,
    record: async () => {
      const { data, error } = await supabase
        .from('incident_files')
        .insert({ id: fileId, incident_id: incident.id, kind, title: file.name, file_path: path })
        .select()
        .single();
      if (error) throwWrite(error);
      return data as IncidentFileRow;
    },
  });
}

/** A short-lived signed URL to view one attachment. */
export async function getIncidentFileUrl(filePath: string): Promise<string> {
  return signAttachmentUrl(INCIDENT_FILES_BUCKET, filePath, { expiresIn: ATTACHMENT_URL_SECONDS.short });
}

/** Make a task from an issue (managers; one task per issue, refused a second time with the existing task's id in `detail`). */
export async function createTaskFromIncident(incidentId: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_task_from_incident', { p_incident: incidentId });
  if (error) throwWrite(error);
  return data as string;
}

/** Whether the signed-in person may add a task to this issue (including a project-only issue, 2380). */
export async function mayTaskIncident(incidentId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('actor_may_task_incident', { p_incident: incidentId });
  if (error) throw error;
  return data === true;
}

/** Add a further task to an issue (managers, or the Site Supervisor on its own work orders; #2677, 2041). The database checks role, organisation, entitlement, project, open status and assignee. */
export async function addTaskToIncident(incidentId: string, input: { name: string; assigneeId?: string | null; dueDate?: string | null }): Promise<string> {
  const { data, error } = await supabase.rpc('add_task_to_incident', {
    p_incident: incidentId,
    p_name: input.name,
    ...(input.assigneeId ? { p_assignee: input.assigneeId } : {}),
    ...(input.dueDate ? { p_due_date: input.dueDate } : {}),
  });
  if (error) throwWrite(error);
  return data as string;
}

/** Record the root cause of an issue (manager or the person in charge; the database guard decides). Empty clears it. */
export async function setIncidentRootCause(id: string, rootCause: string): Promise<void> {
  const { data, error } = await supabase
    .from('incident_reports')
    .update({ root_cause: rootCause.trim() || null })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Incident not found or you do not have permission to edit it.');
}
