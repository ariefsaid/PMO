import { conditionalListWrite, type ListPreimage, type ListPatch } from './conditionalListWrite';
import { supabase } from '@/src/lib/supabase/client';
import { assertSaved, toAppError } from '@/src/lib/appError';
import type { TablesInsert } from '@/src/lib/supabase/database.types';
import { likeAny } from '@/src/lib/postgrestLike';
import { fetchAllPages, refuseCutList } from '@/src/lib/pagedRead';
import { sanitizeFilename } from '@/src/lib/storageKey';
import { signAttachmentUrl, uploadThenRecord } from '@/src/lib/attachments';
import { isPostgresAuthored42501 } from '@/src/lib/classifyMutationError';

/**
 * Daily site report DAL (#1522, migrations 1004/1005). Reads are RLS-scoped selects; every write is a
 * security-definer RPC (`dsr_*`), except a photo row, which RLS lets the author or an enterer insert while the
 * report is editable. org_id is never sent: the RPCs and the stamp trigger set it, and the photo path takes it
 * from the report row (the expense-receipts pattern). Money comes only from the revenue RPCs, which refuse
 * roles that may not read the rate catalogue. Generated types predate 1004, so this module uses a narrow shape.
 */
export type DsrStatus = 'draft' | 'waiting_check' | 'submitted' | 'validated' | 'returned';

export interface DsrReport {
  id: string;
  org_id: string;
  project_id: string;
  work_order_id: string;
  work_date: string;
  status: DsrStatus;
  version: number;
  supersedes_id: string | null;
  superseded_at: string | null;
  correction_reason: string | null;
  author_id: string;
  submitted_at: string | null;
  validated_by: string | null;
  validated_at: string | null;
  returned_reason: string | null;
  /** The check step (migration 3186). `checked_by`/`checked_at` are the current check mark, null while the report waits for its check. */
  checked_by?: string | null;
  checked_at?: string | null;
  /** Everyone who saved the draft or sent it, and everyone who saved a change at the check or marked the report as checked. They only grow. */
  entered_by_ids?: string[];
  checked_by_ids?: string[];
  variant_id: string | null;
  start_time: string | null;
  end_time: string | null;
  total_minutes: number | null;
  weather_id: string | null;
  weather_note: string | null;
  note: string | null;
  /** Optional link to a crew, or to a named person when no crew applies (migration 2130); null on older reports. */
  crew_id: string | null;
  person_id: string | null;
  /** The foreman named on the report (migration 3181); null on a report that names nobody and on older reports. */
  foreman_person_id?: string | null;
  /** Optional area that overrides the work order's area for the rate (migration 2132). */
  area_id: string | null;
  /** Moves on every save of the report: the revision a later save is based on. */
  updated_at: string;
}
/** A list row: the header plus the work order, author and safe directory label of its optional person link. */
export interface DsrReportListRow extends DsrReport { work_order_label: string; author_name: string | null; crew_name: string | null; person_name: string | null; foreman_name: string | null; idle_minutes: number }
/**
 * A progress line (migration 3184). `quantity` is the checked quantity. An activity line has a description and neither a contract item nor a quantity.
 * `reported_*` hold what was first reported: they never change. `removed` lines stay visible with quantity 0.
 */
export interface DsrProgressLine {
  id: string; position: number; work_order_line_id: string | null; sub_stage: string | null; quantity: number | null; unit: string | null; section_id?: string | null;
  description?: string | null; reported_quantity?: number | null; reported_unit?: string | null; reported_at?: string | null; origin?: 'author' | 'checker'; removed?: boolean;
  /** Migration 3187: the standard fields, and one value for each organisation column, keyed by the column's id (a number as a number). */
  sub_area?: string | null; scope_of_work?: string | null; remark?: string | null; extra?: Record<string, string | number | null> | null;
}
/** One change to a line after its first submission (migration 3184). Values carry no rate and no amount. */
export interface DsrLineChange {
  id: string; line_id: string; field: string; party: 'author' | 'checker'; round: number; old_value: unknown; new_value: unknown;
  changed_by: string | null; changed_at: string;
}
export interface DsrIdlePeriod { id: string; position: number; minutes: number; reason_id: string }
export interface DsrConsumable { id: string; position: number; stock_item_id: string; quantity: number; unit: string; work_order_line_id?: string | null }
export interface DsrPhoto { id: string; kind: 'paper_form' | 'other'; file_path: string; created_at: string; uploaded_by_id?: string | null }
export interface DsrEvent { id: string; action: string; actor_id: string | null; reason: string | null; at: string; actor?: { full_name: string | null } | null }
export interface DsrWorkOrderRef { label: string; currency: string; orderValue: number }
export interface DsrReportDetail {
  report: DsrReport;
  workOrder: DsrWorkOrderRef | null;
  /** The login of the foreman named on the report, read only when the signed-in person is that foreman (people_select). Null otherwise. */
  foremanProfileId?: string | null;
  /** The names of the foreman and of the person who typed the report, from the member-readable directory and the profile name list. */
  foremanName?: string | null;
  project?: { id: string; name: string; project_manager_id: string | null; pm: { full_name: string | null } | null } | null;
  progress: DsrProgressLine[];
  idle: DsrIdlePeriod[];
  consumables: DsrConsumable[];
  photos: DsrPhoto[];
  events: DsrEvent[];
}
export interface DsrListOption { id: string; label: string }
export interface DsrContractItem { id: string; boq_item_id: string; item_code: string; description: string; unit: string; catalogue_item_id: string | null }
export interface DsrEquipmentHours { id: string; asset_name: string; quantity: number; unit: string; kind: string; status: string }
export interface DsrReportHours { peopleHours: string; equipment: DsrEquipmentHours[] }

export interface DsrDraftInput {
  id?: string | null;
  /** The report's updated_at as last read. The save is refused (DS002) when the stored report has changed since (migration 3008). */
  expectedRevision?: string | null;
  clientRequestId?: string | null;
  workOrderId: string;
  workDate: string;
  variantId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  weatherId?: string | null;
  weatherNote?: string | null;
  note?: string | null;
  /** The foreman (a person of the organisation). Sent only when given: leave it out and the stored foreman stays; null clears it. */
  foremanPersonId?: string | null;
  /** Link keys are sent only when given: leave them out and the stored link stays; null clears it. */
  crewId?: string | null;
  personId?: string | null;
  areaId?: string | null;
  /** `id` is the server id of a line already saved: send it for every such line, so the save keeps the line and its reported quantity. A new line has none. `quantity` empty is an activity line. */
  progress: {
    id?: string; workOrderLineId?: string; subStage?: string | null; quantity?: string; unit?: string; sectionId?: string | null; description?: string | null;
    /** Sent only when given: leave a key out and the stored value stays, send null and it is cleared. `extra` is keyed by organisation column id. */
    subArea?: string | null; scopeOfWork?: string | null; remark?: string | null; extra?: Record<string, string | number | null>;
  }[];
  idle: { minutes: number; reasonId: string }[];
  consumables: { stockItemId: string; quantity: string; workOrderLineId?: string }[];
}

export interface DsrListFilter { projectId?: string; workOrderId?: string; crewId?: string; from?: string; to?: string; status?: DsrStatus; pageSize?: number }
export interface DsrRevenueLineRow { line_id: string; rate: number | null; rate_source: string | null; amount: number | null; frozen: boolean }
export interface DsrQueueRow {
  report_id: string; project_id: string; work_order_id: string; work_order_label: string; work_date: string; author_id: string;
  author_name: string | null; submitted_at: string; total_revenue: number | null; unrated_lines: number; age_days: number; waiting_for_validator: boolean;
}

export const DSR_PAGE_SIZE = 50;
export const SITE_REPORT_PHOTOS_BUCKET = 'site-report-photos';
const HEADER = 'id, org_id, project_id, work_order_id, work_date, status, version, supersedes_id, superseded_at, correction_reason, author_id, submitted_at, validated_by, validated_at, returned_reason, checked_by, checked_at, entered_by_ids, checked_by_ids, variant_id, start_time, end_time, total_minutes, weather_id, weather_note, note, crew_id, person_id, foreman_person_id, area_id, updated_at';

const fail = (error: { message: string; code?: string }): never => { throw toAppError(error); };

async function rows<T>(query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) fail(error);
  return (data ?? []) as T[];
}

/** FR-DSR-021: newest first with id as the stable tie-break, one bounded page (one extra row says "more"). */
export async function listReports(filter: DsrListFilter, page = 0): Promise<{ rows: DsrReportListRow[]; hasMore: boolean }> {
  let q = supabase.from('daily_site_reports')
    .select(`${HEADER}, work_orders(title, wo_number), author:profiles!daily_site_reports_author_id_fkey(full_name), crew:crews(name), idle:dsr_idle_periods(minutes)`).is('archived_at', null);
  if (filter.projectId) q = q.eq('project_id', filter.projectId);
  if (filter.workOrderId) q = q.eq('work_order_id', filter.workOrderId);
  if (filter.crewId) q = q.eq('crew_id', filter.crewId);
  if (filter.status) q = q.eq('status', filter.status);
  if (filter.from) q = q.gte('work_date', filter.from);
  if (filter.to) q = q.lte('work_date', filter.to);
  const size = filter.pageSize ?? DSR_PAGE_SIZE;
  const from = page * size;
  type Raw = DsrReport & { work_orders: { title: string; wo_number: string | null } | null; author: { full_name: string | null } | null; crew: { name: string } | null; idle: Array<{ minutes: number }> | null };
  const data = await rows<Raw>(q.order('work_date', { ascending: false }).order('id', { ascending: false }).range(from, from + size));
  const pageRows = data.slice(0, size);
  // The person link and the foreman are named from the member-readable directory: the id and the name only.
  const personIds = [...new Set(pageRows.flatMap((r) => [r.person_id, r.foreman_person_id].flatMap((id) => id ? [id] : [])))];
  const people = personIds.length > 0
    ? await rows<{ id: string; name: string }>(supabase.from('people_directory').select('id, name').in('id', personIds).limit(personIds.length))
    : [];
  const personNames = new Map(people.map((p) => [p.id, p.name]));
  const list = pageRows.map(({ work_orders: wo, author, crew, idle, ...r }) => ({
    idle_minutes: (idle ?? []).reduce((sum, i) => sum + i.minutes, 0),
    ...r, work_order_label: wo ? [wo.wo_number, wo.title].filter(Boolean).join(' · ') : '', author_name: author?.full_name ?? null,
    crew_name: crew?.name ?? null, person_name: r.person_id ? personNames.get(r.person_id) ?? null : null,
    foreman_name: r.foreman_person_id ? personNames.get(r.foreman_person_id) ?? null : null,
  }));
  return { rows: list, hasMore: data.length > size };
}

/** The five tab counts in one request; the crew scope follows the list's own filter. */
export async function countReportsByStatus(filter: Pick<DsrListFilter, 'crewId'> = {}): Promise<Record<DsrStatus, number>> {
  const { data, error } = await supabase.rpc('count_daily_reports_by_status', { p_crew_id: filter.crewId });
  if (error) fail(error);
  const row = data?.[0];
  return { draft: Number(row?.draft ?? 0), waiting_check: Number(row?.waiting_check ?? 0), submitted: Number(row?.submitted ?? 0), returned: Number(row?.returned ?? 0), validated: Number(row?.validated ?? 0) };
}

/**
 * The changes to the lines of a report after their first submission, oldest first (REQ-17). A separate small read, asked for only when a line
 * of the report was sent before: the report read already carries six embedded lists and the typed parser cannot follow one more.
 */
export async function getLineChanges(reportId: string): Promise<DsrLineChange[]> {
  const { data, error } = await supabase.from('dsr_line_changes')
    .select('id, line_id, field, party, round, old_value, new_value, changed_by, changed_at')
    .eq('report_id', reportId).order('changed_at').order('id').limit(1000);   // bounded: one report's lines times its rounds; a report has at most a few hundred changes
  if (error) fail(error);
  return (data ?? []).map((r) => ({ ...r, party: r.party === 'checker' ? 'checker' as const : 'author' as const }));
}

/** The report with its project, work order and every child list in one read (each embedded table keeps its own RLS). */
export async function getReport(id: string): Promise<DsrReportDetail | null> {
  const { data, error } = await supabase.from('daily_site_reports')
    .select(`${HEADER}, foreman:people!daily_site_reports_foreman_person_id_fkey(profile_id), work_orders(title, wo_number, currency, order_value), project:projects!daily_site_reports_project_id_fkey(id, name, project_manager_id, pm:profiles!projects_project_manager_id_fkey(full_name)), progress:dsr_progress_lines!dsr_progress_lines_report_id_fkey(id, position, work_order_line_id, sub_stage, quantity, unit, section_id, description, reported_quantity, reported_unit, reported_at, origin, removed, sub_area, scope_of_work, remark, extra), idle:dsr_idle_periods!dsr_idle_periods_report_id_fkey(id, position, minutes, reason_id), consumables:dsr_consumables!dsr_consumables_report_id_fkey(id, position, stock_item_id, quantity, unit, work_order_line_id), photos:dsr_photos!dsr_photos_report_id_fkey(id, kind, file_path, created_at, uploaded_by_id), events:dsr_events!dsr_events_report_id_fkey(id, action, actor_id, reason, at, actor:profiles!dsr_events_actor_id_fkey(full_name))`)
    .eq('id', id)
    .order('position', { referencedTable: 'progress' }).order('position', { referencedTable: 'idle' }).order('position', { referencedTable: 'consumables' })
    .order('created_at', { referencedTable: 'photos' }).order('id', { referencedTable: 'photos' })
    .order('at', { referencedTable: 'events' }).order('id', { referencedTable: 'events' })
    .maybeSingle();
  if (error) fail(error);
  if (!data) return null;
  const { work_orders: wo, foreman, project, progress, idle, consumables, photos, events, ...report } = data as DsrReport & {
    foreman: { profile_id: string | null } | null; project: DsrReportDetail['project']; work_orders: { title: string; wo_number: string | null; currency: string; order_value: number } | null;
    progress: DsrProgressLine[] | null; idle: DsrIdlePeriod[] | null; consumables: DsrConsumable[] | null; photos: DsrPhoto[] | null; events: DsrEvent[] | null;
  };
  const workOrder = wo ? { label: [wo.wo_number, wo.title].filter(Boolean).join(' · '), currency: wo.currency, orderValue: Number(wo.order_value) } : null;
  return { report, foremanProfileId: foreman?.profile_id ?? null, project: project ?? null, workOrder, progress: progress ?? [], idle: idle ?? [], consumables: consumables ?? [], photos: photos ?? [], events: events ?? [] };
}

async function listOptions(table: 'dsr_idle_reasons' | 'dsr_weather_conditions'): Promise<DsrListOption[]> {
  return fetchAllPages<DsrListOption>((f, t) => supabase.from(table).select('id, label').is('archived_at', null).order('label').order('id').range(f, t));
}
export const listIdleReasons = () => listOptions('dsr_idle_reasons');
export const listWeatherConditions = () => listOptions('dsr_weather_conditions');

/** #2621 FR-DSR-003/004: the Admin-kept pick lists (idle reasons, weather). RLS lets only an Admin write; org_id is stamped. */
export type DsrListKind = 'idle' | 'weather' | 'work-order-type';
export interface DsrListAdminOption { id: string; label: string; archived_at: string | null }
/** The work order type list (#3952) is kept here too: one shape, one editor, one Admin rule (migration 3183). */
const LIST_TABLES = { idle: 'dsr_idle_reasons', weather: 'dsr_weather_conditions', 'work-order-type': 'work_order_types' } as const;
const listTable = (kind: DsrListKind) => LIST_TABLES[kind] as 'dsr_idle_reasons' | 'dsr_weather_conditions';

/** Every item including archived ones, so an archived item can be restored. */
export async function listListItems(kind: DsrListKind): Promise<DsrListAdminOption[]> {
  return fetchAllPages<DsrListAdminOption>((f, t) => supabase.from(listTable(kind)).select('id, label, archived_at').order('label').order('id').range(f, t));
}
export async function addListItem(kind: DsrListKind, label: string): Promise<void> {
  const { error } = await supabase.from(listTable(kind)).insert({ label: label.trim() } as TablesInsert<'dsr_idle_reasons'>); // org_id is stamped by the database
  if (error) fail(error);
}
export async function renameListItem(kind: DsrListKind, id: string, label: string): Promise<void> {
  const { data, error } = await supabase.from(listTable(kind)).update({ label: label.trim() }).eq('id', id).select('id');
  if (error) fail(error);
  assertSaved(data);
}
/** Archive hides the item from the report pickers; reports that already used it keep it. */
export async function setListItemArchived(kind: DsrListKind, id: string, archived: boolean): Promise<void> {
  const { data, error } = await supabase.from(listTable(kind)).update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) fail(error);
  assertSaved(data);
}

/** The people a report may name when no crew applies: the member-readable directory (no pay, no documents). */
export interface DsrPersonOption { id: string; name: string; code: string }
export async function listLinkPeople(): Promise<DsrPersonOption[]> {
  const rows = await fetchAllPages((f, t) => supabase.from('people_directory').select('id, name, code').is('archived_at', null).order('name').order('id').range(f, t));
  return rows as DsrPersonOption[]; // the directory view types every column nullable; the rows are always filled
}
/** The people a report may name as its foreman: every person of the organisation, with or without a login. The directory read gives the id and the name, nothing else. */
export interface DsrForemanChoice { id: string; name: string }
export async function listForemanChoices(): Promise<DsrForemanChoice[]> {
  const rows = await fetchAllPages((f, t) => supabase.from('people_directory').select('id, name').is('archived_at', null).order('name').order('id').range(f, t));
  return rows as DsrForemanChoice[];
}
/** One person's name for a screen that holds the person's id (the directory keeps archived people too). */
export async function personName(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('people_directory').select('name').eq('id', id).maybeSingle();
  if (error) fail(error);
  return (data as { name: string } | null)?.name ?? null;
}

const DSR_PICKER_PAGE_SIZE = 25;
const WORK_ORDER_CHOICE_COLUMNS = 'id, wo_number, title, status';

export interface DsrWorkOrderChoice {
  id: string;
  wo_number: string | null;
  title: string;
  status: string;
}

function pickerPage<T>(rows: T[]) {
  return { rows: rows.slice(0, DSR_PICKER_PAGE_SIZE), hasMore: rows.length > DSR_PICKER_PAGE_SIZE };
}

export async function searchWorkOrders(input: { projectId: string; query: string; offset: number }) {
  let query = supabase.from('work_orders').select(WORK_ORDER_CHOICE_COLUMNS)
    .eq('project_id', input.projectId).not('status', 'in', '(Cancelled,Closed)');
  const term = input.query.trim();
  if (term) {
    const pattern = likeAny(term);
    query = query.or(`wo_number.ilike.${pattern},title.ilike.${pattern}`);
  }
  const { data, error } = await query.order('created_at', { ascending: false }).order('id')
    .range(input.offset, input.offset + DSR_PICKER_PAGE_SIZE);
  if (error) fail(error);
  return pickerPage(data ?? []);
}

/** A restored order is named even when it has since closed. The dialog still checks eligibility. */
export async function getWorkOrderChoice(projectId: string | null, id: string): Promise<DsrWorkOrderChoice | null> {
  // No project: the order is named by its id alone (an address with a work order and no project). Row security still scopes the read.
  const named = supabase.from('work_orders').select(WORK_ORDER_CHOICE_COLUMNS).eq('id', id);
  const { data, error } = await (projectId ? named.eq('project_id', projectId) : named).maybeSingle();
  if (error) fail(error);
  return data;
}

const CONTRACT_ITEM_COLUMNS = 'id, boq_item_id, boq_items(item_code, description, unit, catalogue_item_id)';
type ContractItemRow = {
  id: string;
  boq_item_id: string;
  boq_items: { item_code: string; description: string; unit: string; catalogue_item_id: string | null } | null;
};

function contractItem(row: ContractItemRow): DsrContractItem {
  return {
    id: row.id, boq_item_id: row.boq_item_id, item_code: row.boq_items?.item_code ?? '',
    description: row.boq_items?.description ?? '', unit: row.boq_items?.unit ?? '',
    catalogue_item_id: row.boq_items?.catalogue_item_id ?? null,
  };
}

/** The work order's contract items (work_order_lines + their BOQ line). */
export async function listContractItems(workOrderId: string): Promise<DsrContractItem[]> {
  const data = await fetchAllPages<ContractItemRow>((from, to) =>
    supabase.from('work_order_lines').select(CONTRACT_ITEM_COLUMNS).eq('work_order_id', workOrderId).order('id').range(from, to));
  return data.map(contractItem).sort((a, b) => a.item_code.localeCompare(b.item_code) || (a.id < b.id ? -1 : 1));
}

export async function searchContractItems(input: { workOrderId: string; query: string; offset: number }) {
  const term = input.query.trim();
  // The empty search preserves all visible work order lines, including lines whose BOQ details cannot be read.
  const query = supabase.from('work_order_lines').select(CONTRACT_ITEM_COLUMNS).eq('work_order_id', input.workOrderId);
  if (term) {
    const pattern = likeAny(term);
    query.or(`item_code.ilike.${pattern},description.ilike.${pattern}`, { referencedTable: 'boq_items' })
      .not('boq_items', 'is', null);
  }
  const { data, error } = await query.order('boq_items(item_code)').order('id')
    .range(input.offset, input.offset + DSR_PICKER_PAGE_SIZE);
  if (error) fail(error);
  return pickerPage((data ?? []).map(contractItem));
}

/**
 * The stage names of the work order's lines on the work date, in their order, by work order line id. The database answers names only
 * (dsr_item_stages): the people who enter and check reports cannot read the catalogue, and a stage name is not money.
 */
export async function listItemStages(workOrderId: string, workDate: string): Promise<Record<string, string[]>> {
  // The function orders by line id then position, so the pages are stable.
  const rows = await fetchAllPages<{ work_order_line_id: string; stage: string; position: number }>((from, to) =>
    supabase.rpc('dsr_item_stages', { p_work_order: workOrderId, p_work_date: workDate }).range(from, to));
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.work_order_line_id] ??= []).push(r.stage);
  return out;
}

/** Read only the named lines, in bounded requests, independent of the current search. */
export async function getContractItems(workOrderId: string, ids: readonly string[]): Promise<DsrContractItem[]> {
  const uniqueIds = [...new Set(ids)];
  const items: DsrContractItem[] = [];
  for (let i = 0; i < uniqueIds.length; i += DSR_PICKER_PAGE_SIZE) {
    const chunk = uniqueIds.slice(i, i + DSR_PICKER_PAGE_SIZE);
    const { data, error } = await supabase.from('work_order_lines').select(CONTRACT_ITEM_COLUMNS)
      .eq('work_order_id', workOrderId).in('id', chunk).limit(chunk.length);
    if (error) fail(error);
    items.push(...(data ?? []).map(contractItem));
  }
  return items;
}

/**
 * FR-DSR-006/007: the hours for the report's work order and date, read through one org-scoped RPC (#2619) so an
 * Engineer sees the whole crew, not only their own rows. Timesheet lines, attendance not yet on a timesheet and
 * equipment usage; read-only, it never creates hours. `peopleHours` stays an exact decimal string.
 */
export async function reportHours(reportId: string): Promise<DsrReportHours> {
  const { data, error } = await supabase.rpc('dsr_report_hours', { p_report: reportId });
  if (error) fail(error);
  const r = (data ?? {}) as { people_hours?: number | string | null; equipment?: Array<{ id: string; asset_name: string; quantity: number | string; unit: string; kind: string; status: string }> | null };
  return {
    peopleHours: String(r.people_hours ?? '0'),
    equipment: (r.equipment ?? []).map((e) => ({ id: e.id, asset_name: e.asset_name ?? '', quantity: Number(e.quantity), unit: e.unit, kind: e.kind, status: e.status })),
  };
}

export async function saveDraft(input: DsrDraftInput): Promise<string> {
  const { data, error } = await supabase.rpc('dsr_save_draft', {
    p: {
      id: input.id ?? null,
      client_request_id: input.clientRequestId ?? null,
      ...(input.expectedRevision ? { expected_revision: input.expectedRevision } : {}),
      work_order_id: input.workOrderId,
      work_date: input.workDate,
      variant_id: input.variantId ?? null,
      start_time: input.startTime || null,
      end_time: input.endTime || null,
      weather_id: input.weatherId || null,
      weather_note: input.weatherNote ?? null,
      note: input.note ?? null,
      ...(input.foremanPersonId !== undefined ? { foreman_person_id: input.foremanPersonId } : {}),
      ...(input.crewId !== undefined ? { crew_id: input.crewId } : {}),
      ...(input.personId !== undefined ? { person_id: input.personId } : {}),
      ...(input.areaId !== undefined ? { area_id: input.areaId } : {}),
      progress: input.progress.map((l) => ({
        ...(l.id ? { id: l.id } : {}),
        work_order_line_id: l.workOrderLineId || null,
        sub_stage: l.subStage || null,
        quantity: l.quantity || null,
        ...(l.unit ? { unit: l.unit } : {}),
        ...(l.description !== undefined ? { description: l.description || null } : {}),
        ...(l.sectionId !== undefined ? { section_id: l.sectionId || null } : {}),
        ...(l.subArea !== undefined ? { sub_area: l.subArea } : {}),
        ...(l.scopeOfWork !== undefined ? { scope_of_work: l.scopeOfWork } : {}),
        ...(l.remark !== undefined ? { remark: l.remark } : {}),
        ...(l.extra !== undefined ? { extra: l.extra } : {}),
      })),
      idle: input.idle.map((l) => ({ minutes: l.minutes, reason_id: l.reasonId })),
      consumables: input.consumables.map((l) => ({ stock_item_id: l.stockItemId, quantity: l.quantity, ...(l.workOrderLineId ? { work_order_line_id: l.workOrderLineId } : {}) })),
    },
  });
  if (error) fail(error);
  return String(data);
}

export async function submitReport(id: string): Promise<void> { const { error } = await supabase.rpc('dsr_submit', { p_report: id }); if (error) fail(error); }
export async function withdrawReport(id: string): Promise<void> { const { error } = await supabase.rpc('dsr_withdraw', { p_report: id }); if (error) fail(error); }
export async function validateReport(id: string): Promise<void> { const { error } = await supabase.rpc('dsr_validate', { p_report: id }); if (error) fail(error); }
export async function returnReport(id: string, reason: string): Promise<void> { const { error } = await supabase.rpc('dsr_return', { p_report: id, p_reason: reason }); if (error) fail(error); }
export async function correctReport(id: string, reason: string): Promise<string> {
  const { data, error } = await supabase.rpc('dsr_correct', { p_report: id, p_reason: reason });
  if (error) fail(error);
  return String(data);
}

export async function reportRevenue(id: string): Promise<DsrRevenueLineRow[]> {
  const { data, error } = await supabase.rpc('dsr_report_revenue', { p_report: id });
  if (error) fail(error);
  return (data ?? []) as DsrRevenueLineRow[];
}
export async function workOrderValidatedRevenue(workOrderId: string): Promise<number> {
  const { data, error } = await supabase.rpc('work_order_validated_revenue', { p_work_order: workOrderId });
  if (error) fail(error);
  return Number(data);
}
/** 2886: the work orders the signed-in site supervisor supervises today; their reports are the ones it validates by default. */
export async function mySupervisedWorkOrders(): Promise<string[]> {
  const { data, error } = await supabase.rpc('supervisor_task_issue_work_orders');
  if (error) fail(error);
  return data ?? [];
}
export async function validationQueue(): Promise<DsrQueueRow[]> {
  const { data, error } = await supabase.rpc('dsr_validation_queue');
  if (error) fail(error);
  return refuseCutList(data) as DsrQueueRow[];
}

export function buildSiteReportPhotoPath(orgId: string, reportId: string, photoId: string, fileName: string): string {
  return `${orgId}/${reportId}/${photoId}/${sanitizeFilename(fileName)}`;
}

/** FR-DSR-008: upload to the private bucket, then record the row; a failed row removes the orphan object.
 *  #2897: a refusal the DATABASE authored (storage write policy — photos only before the report is
 *  submitted) arrives without a usable code, so it is pinned to 42501 here and the screen maps it to
 *  its plain sentence; anything else keeps the generic recoverable handling. */
export async function uploadPhoto(report: Pick<DsrReport, 'id' | 'org_id'>, file: File, kind: DsrPhoto['kind'] = 'paper_form'): Promise<void> {
  const path = buildSiteReportPhotoPath(report.org_id, report.id, crypto.randomUUID(), file.name || 'photo.jpg');
  // Keep the existing distinction between a returned insert error and a rejected request.
  let recordResponded = false;
  await uploadThenRecord({
    bucket: SITE_REPORT_PHOTOS_BUCKET, path, file, propagateCleanupError: true,
    shouldCleanup: () => recordResponded,
    uploadError: (error) => toAppError({
      message: error.message,
      code: isPostgresAuthored42501(error.message) ? '42501' : undefined,
      details: (error as { details?: unknown }).details,
    }),
    record: async () => {
      const { error } = await supabase.from('dsr_photos').insert({ report_id: report.id, kind, file_path: path } as TablesInsert<'dsr_photos'>); // org_id is stamped by the database
      recordResponded = true;
      if (error) fail(error);
    },
  });
}

/**
 * #3297: remove a paper-form photo from a submitted report. The database decides who may do it (its
 * uploader or an Admin) and keeps one photo on the report; it also writes the report-history entry.
 * The stored object goes after the row, because the bucket's delete rule reads the rows.
 */
export async function removePaperFormPhoto(photo: Pick<DsrPhoto, 'id' | 'file_path'>): Promise<void> {
  const { error } = await supabase.rpc('dsr_remove_paper_form_photo', { p_photo: photo.id });
  if (error) fail(error);
  // The photo row and the history entry are the record, and both are already written. The object goes after
  // the row (the bucket's delete rule reads the rows), and a failed cleanup leaves an unreachable orphan
  // rather than telling the caller the removal failed when it did not.
  await supabase.storage.from(SITE_REPORT_PHOTOS_BUCKET).remove([photo.file_path]);
}

export async function photoUrl(path: string): Promise<string> {
  return signAttachmentUrl(SITE_REPORT_PHOTOS_BUCKET, path, {
    missingMessage: 'Could not open the photo',
    storageError: (error) => toAppError(error),
  });
}

export const conditionalUpdateListItem = (kind: DsrListKind, expected: ListPreimage, patch: ListPatch) =>
  conditionalListWrite(listTable(kind), expected, patch);
