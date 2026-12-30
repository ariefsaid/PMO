import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { toAppError } from '@/src/lib/appError';
import { likeAny, likeContains } from '@/src/lib/postgrestLike';
import { priceSource } from '@/src/lib/priceReadPath';
import { nullableArg } from './nullableArg';

/**
 * Task templates (#3194, migrations 2920-2922). An organisation's reusable group of tasks about one record type. Only an
 * Admin saves one (set_task_template, whole template validated before any write); delivery roles or a held planner apply
 * one (apply_task_template), which copies it into one task group on the record's project. The copy never changes the
 * template, nor the template the copy. org_id is never sent.
 */
export type TemplateRecordType = 'project' | 'work_order' | 'purchase' | 'claim';
export type TemplateAutoEvent = 'work_order_captured' | 'project_created';
export const TEMPLATE_RECORD_TYPES: TemplateRecordType[] = ['project', 'work_order', 'purchase', 'claim'];
export const MAX_TEMPLATE_TASKS = 50;

/** The person and date fields each record type exposes: the frontend mirror of task_template_record_fields (2920). */
export const TEMPLATE_RECORD_FIELDS: Record<TemplateRecordType, { person: string[]; date: string[] }> = {
  project: { person: ['project_manager', 'deputy_project_manager'], date: ['start', 'end', 'contract_date', 'applied'] },
  work_order: { person: ['responsible_person', 'project_manager'], date: ['order_date', 'start', 'end', 'applied'] },
  purchase: { person: ['requester', 'project_manager'], date: ['applied'] },
  claim: { person: ['creator', 'project_manager'], date: ['applied'] },
};
/** The one automatic trigger a record type may carry (FR-TTPL-030). */
export const AUTO_EVENT_FOR: Partial<Record<TemplateRecordType, TemplateAutoEvent>> = { work_order: 'work_order_captured', project: 'project_created' };

export type TemplateOwner = { kind: 'none' } | { kind: 'field'; field: string } | { kind: 'job_role'; jobRole: string };
export interface TemplateTiming { anchor: string; startOffsetDays: number; durationDays: number }
export interface TemplateTask {
  /** Stable within one template: the saved item id, or a client key for a new row. */
  key: string;
  parentKey: string | null;
  name: string;
  description: string | null;
  owner: TemplateOwner;
  timing: TemplateTiming | null;
  dependsOn: string[];
}
export interface TaskTemplateSummary {
  id: string; name: string; recordType: TemplateRecordType; autoEvent: TemplateAutoEvent | null; archivedAt: string | null; taskCount: number;
}
export interface TaskTemplateInput { name: string; recordType: TemplateRecordType; autoEvent: TemplateAutoEvent | null; tasks: TemplateTask[] }
export interface TaskTemplateDetail extends TaskTemplateInput { id: string; archivedAt: string | null }
export interface ApplyTemplateResult { groupId: string; groupName: string; tasks: number; needsOwner: number; noDates: number }

/** A rule the template breaks, naming the 1-based line; the server checks the same rules (TTPL_TEMPLATE). */
export type TemplateProblem =
  | { line: number; rule: 'name' | 'nested' | 'self' | 'cycle' | 'missing' }
  | { line: 0; rule: 'templateName' | 'tooMany' | 'empty' };

export function templateProblem(input: TaskTemplateInput): TemplateProblem | null {
  if (!input.name.trim()) return { line: 0, rule: 'templateName' };
  if (input.tasks.length === 0) return { line: 0, rule: 'empty' };
  if (input.tasks.length > MAX_TEMPLATE_TASKS) return { line: 0, rule: 'tooMany' };
  const byKey = new Map(input.tasks.map((t) => [t.key, t]));
  for (const [i, t] of input.tasks.entries()) {
    const line = i + 1;
    if (!t.name.trim()) return { line, rule: 'name' };
    if (t.parentKey && (!byKey.has(t.parentKey) || byKey.get(t.parentKey)!.parentKey)) return { line, rule: 'nested' };
    if (t.dependsOn.includes(t.key)) return { line, rule: 'self' };
    if (t.dependsOn.some((d) => !byKey.has(d))) return { line, rule: 'missing' };
  }
  // A dependency closes a cycle when a task can reach itself through what it depends on.
  for (const [i, t] of input.tasks.entries()) {
    const seen = new Set<string>();
    const stack = [...t.dependsOn];
    while (stack.length) {
      const k = stack.pop()!;
      if (k === t.key) return { line: i + 1, rule: 'cycle' };
      if (!seen.has(k)) { seen.add(k); stack.push(...(byKey.get(k)?.dependsOn ?? [])); }
    }
  }
  return null;
}

/** Would `from` depending on `on` close a cycle? (the editor offers only safe choices). */
export function wouldCycle(tasks: TemplateTask[], from: string, on: string): boolean {
  const next = tasks.map((t) => (t.key === from ? { ...t, dependsOn: [...t.dependsOn, on] } : t));
  const p = templateProblem({ name: 'x', recordType: 'project', autoEvent: null, tasks: next });
  return p?.rule === 'cycle' || p?.rule === 'self';
}

const fail = (error: { message: string; code?: string; details?: string }): never => { throw toAppError(error); };

/** Every template the caller may read (archived ones reach an Admin only, by row security), by name. */
export async function listTaskTemplates(): Promise<TaskTemplateSummary[]> {
  const data = await fetchAllPages((from, to) => supabase.from('task_templates')
    .select('id, name, record_type, auto_event, archived_at, task_template_items(count)')
    .order('name', { ascending: true }).order('id', { ascending: true }).range(from, to));
  return data.map((r) => ({
    id: r.id, name: r.name, recordType: r.record_type as TemplateRecordType, autoEvent: r.auto_event as TemplateAutoEvent | null,
    archivedAt: r.archived_at, taskCount: r.task_template_items[0]?.count ?? 0,
  }));
}

type ItemRow = {
  id: string; parent_item_id: string | null; position: number; name: string; description: string | null;
  owner_kind: string; owner_field: string | null; owner_job_role: string | null;
  anchor: string | null; start_offset_days: number | null; duration_days: number | null;
  task_template_item_dependencies: { depends_on_item_id: string }[];
};

export async function getTaskTemplate(id: string): Promise<TaskTemplateDetail> {
  const { data, error } = await supabase.from('task_templates')
    .select('id, name, record_type, auto_event, archived_at, task_template_items!task_template_items_template_id_fkey(id, parent_item_id, position, name, description, owner_kind, owner_field, owner_job_role, anchor, start_offset_days, duration_days, task_template_item_dependencies!task_template_item_dependencies_item_id_fkey(depends_on_item_id))')
    .eq('id', id).single();
  if (error) fail(error);
  const row = data!;
  const items: ItemRow[] = [...row.task_template_items].sort((a, b) => a.position - b.position);
  return {
    id: row.id, name: row.name, recordType: row.record_type as TemplateRecordType, autoEvent: row.auto_event as TemplateAutoEvent | null,
    archivedAt: row.archived_at,
    tasks: items.map((i) => ({
      key: i.id, parentKey: i.parent_item_id, name: i.name, description: i.description,
      owner: i.owner_kind === 'field' && i.owner_field ? { kind: 'field', field: i.owner_field }
        : i.owner_kind === 'job_role' && i.owner_job_role ? { kind: 'job_role', jobRole: i.owner_job_role } : { kind: 'none' },
      timing: i.anchor ? { anchor: i.anchor, startOffsetDays: i.start_offset_days ?? 0, durationDays: i.duration_days ?? 0 } : null,
      dependsOn: i.task_template_item_dependencies.map((d) => d.depends_on_item_id),
    })),
  };
}

/** The set_task_template payload (plan 1.4). Exported for the editor's tests. */
export function toSavePayload(input: TaskTemplateInput) {
  return {
    name: input.name.trim(), record_type: input.recordType, auto_event: input.autoEvent,
    items: input.tasks.map((t) => ({
      key: t.key, parent_key: t.parentKey, name: t.name.trim(), description: t.description?.trim() || null,
      owner: t.owner.kind === 'field' ? { kind: 'field', field: t.owner.field }
        : t.owner.kind === 'job_role' ? { kind: 'job_role', job_role: t.owner.jobRole } : { kind: 'none' },
      timing: t.timing ? { anchor: t.timing.anchor, start_offset_days: t.timing.startOffsetDays, duration_days: t.timing.durationDays } : null,
      depends_on: t.dependsOn,
    })),
  };
}

/** Save the whole template (Admin); null id creates one. Returns its id. */
export async function saveTaskTemplate(id: string | null, input: TaskTemplateInput): Promise<string> {
  const { data, error } = await supabase.rpc('set_task_template', { p_id: nullableArg(id), p_payload: toSavePayload(input) });
  if (error) fail(error);
  return data as string;
}

export async function archiveTaskTemplate(id: string): Promise<void> {
  const { error } = await supabase.rpc('archive_task_template', { p_id: id });
  if (error) fail(error);
}

/** Preserve the observed values, including task order and untrimmed text. */
function toObservedPayload(before: TaskTemplateDetail) {
  return { ...before, tasks: before.tasks.map((task) => ({ ...task, owner: { ...task.owner }, timing: task.timing ? { ...task.timing } : null })) };
}

/** Protected changes require the detail originally shown to the editor. */
export async function saveTaskTemplateIfUnchanged(before: TaskTemplateDetail, input: TaskTemplateInput): Promise<string> {
  const { data, error } = await supabase.rpc('set_task_template_if_unchanged', { p_before: toObservedPayload(before), p_payload: toSavePayload(input) });
  if (error) fail(error);
  return data as string;
}

export async function archiveTaskTemplateIfUnchanged(before: TaskTemplateDetail): Promise<void> {
  const { error } = await supabase.rpc('archive_task_template_if_unchanged', { p_before: toObservedPayload(before) });
  if (error) fail(error);
}

/** Create the template's task group on the record (FR-TTPL-010). The server resolves owners and dates. */
export async function applyTaskTemplate(templateId: string, recordId: string): Promise<ApplyTemplateResult> {
  const { data, error } = await supabase.rpc('apply_task_template', { p_template: templateId, p_record: recordId });
  if (error) fail(error);
  const r = data as { group_id: string; group_name: string; tasks: number; needs_owner: number; no_dates: number };
  return { groupId: r.group_id, groupName: r.group_name, tasks: Number(r.tasks), needsOwner: Number(r.needs_owner), noDates: Number(r.no_dates) };
}

/** The records of one project a template of this type can be applied to, with the person and date fields its owner rules and timing read. */
export interface TemplateRecord {
  id: string;
  label: string;
  people: Record<string, string | null>;
  dates: Record<string, string | null>;
  claim?: { kind: string; createdAt: string };
}

const TEMPLATE_PICKER_PAGE_SIZE = 25;
export interface TemplatePickerPage<T> { rows: T[]; hasMore: boolean }

function pickerPage<T>(rows: T[]): TemplatePickerPage<T> {
  return { rows: rows.slice(0, TEMPLATE_PICKER_PAGE_SIZE), hasMore: rows.length > TEMPLATE_PICKER_PAGE_SIZE };
}

/** Search the readable active templates before applying the page range. */
export async function searchTaskTemplatePickerOptions(
  input: { query: string; offset: number },
  client: typeof supabase = supabase,
): Promise<TemplatePickerPage<TaskTemplateSummary>> {
  const term = input.query.trim();
  let q = client.from('task_templates').select('id, name, record_type, auto_event, task_template_items(count)').is('archived_at', null);
  if (term) q = q.ilike('name', likeContains(term));
  const { data, error } = await q.order('name', { ascending: true }).order('id', { ascending: true })
    .range(input.offset, input.offset + TEMPLATE_PICKER_PAGE_SIZE);
  if (error) fail(error);
  return pickerPage((data ?? []).map((r) => ({
    id: r.id, name: r.name, recordType: r.record_type as TemplateRecordType, autoEvent: r.auto_event as TemplateAutoEvent | null,
    archivedAt: null, taskCount: r.task_template_items[0]?.count ?? 0,
  })));
}

/** Interpret a claim search as its displayed UTC day, or a year or month prefix. */
function claimSearchBounds(term: string): [string, string] | null {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(term);
  if (!match || match[1] === '0000') return null;
  const [, year, month, day] = match;
  const from = `${year}-${month ?? '01'}-${day ?? '01'}T00:00:00.000Z`;
  const end = new Date(from);
  if (Number.isNaN(end.getTime()) || end.toISOString() !== from) return null;
  if (day) end.setUTCDate(end.getUTCDate() + 1);
  else if (month) end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCFullYear(end.getUTCFullYear() + 1);
  return [from, end.toISOString()];
}

/** Read one page from the selected record type and project, with the fields used by the display-only preview. */
export async function searchTemplateRecords(
  input: { projectId: string; recordType: TemplateRecordType; query: string; offset: number },
  client: typeof supabase = supabase,
): Promise<TemplatePickerPage<TemplateRecord>> {
  const project = await client.from('projects').select('id, name, project_manager_id, deputy_manager_id, start_date, end_date, contract_date').eq('id', input.projectId).single();
  if (project.error) fail(project.error);
  const p = project.data!;
  const pm = p.project_manager_id;
  if (input.recordType === 'project') {
    return pickerPage([{ id: p.id, label: p.name, people: { project_manager: pm, deputy_project_manager: p.deputy_manager_id },
      dates: { start: p.start_date, end: p.end_date, contract_date: p.contract_date } }]);
  }

  const term = input.query.trim();
  const end = input.offset + TEMPLATE_PICKER_PAGE_SIZE;
  if (input.recordType === 'work_order') {
    let q = client.from('work_orders').select('id, wo_number, title, responsible_person_id, order_date, start_date, end_date')
      .eq('project_id', input.projectId);
    if (term) {
      const pattern = likeAny(term);
      q = q.or(`wo_number.ilike.${pattern},title.ilike.${pattern}`);
    }
    const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(input.offset, end);
    if (error) fail(error);
    return pickerPage((data ?? []).map((w) => ({
      id: w.id, label: w.wo_number ? `${w.wo_number} · ${w.title}` : w.title,
      people: { responsible_person: w.responsible_person_id, project_manager: pm }, dates: { order_date: w.order_date, start: w.start_date, end: w.end_date },
    })));
  }
  if (input.recordType === 'purchase') {
    let q = client.from(priceSource('procurements') as 'procurements').select('id, code, title, requested_by_id').eq('project_id', input.projectId);
    if (term) {
      const pattern = likeAny(term);
      q = q.or(`code.ilike.${pattern},title.ilike.${pattern}`);
    }
    const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(input.offset, end);
    if (error) fail(error);
    return pickerPage((data ?? []).map((r) => ({
      id: r.id, label: r.code ? `${r.code} · ${r.title}` : r.title, people: { requester: r.requested_by_id, project_manager: pm }, dates: {},
    })));
  }

  let q = client.from('progress_claims').select('id, kind, created_at, created_by')
    .eq('project_id', input.projectId).is('withdrawn_at', null);
  if (term) {
    const bounds = claimSearchBounds(term);
    if (!bounds) return pickerPage([]);
    q = q.gte('created_at', bounds[0]).lt('created_at', bounds[1]);
  }
  const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(input.offset, end);
  if (error) fail(error);
  return pickerPage((data ?? []).map((c) => ({
    id: c.id, label: c.created_at.slice(0, 10), people: { creator: c.created_by, project_manager: pm }, dates: {},
    claim: { kind: c.kind, createdAt: c.created_at },
  })));
}

export interface PreviewPerson { id: string; built_in_role: string | null; status: string | null }
export interface PreviewTask { key: string; parentKey: string | null; name: string; ownerId: string | null; start: string | null; due: string | null; dependsOn: string[] }

const shiftDay = (iso: string, days: number): string => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** What applying would create, as the server would (FR-TTPL-012/013): one active non-light owner or none; dates from the anchor. */
export function previewTemplate(tasks: TemplateTask[], record: TemplateRecord, people: PreviewPerson[], today: string): PreviewTask[] {
  const active = people.filter((p) => p.status === 'active' && p.built_in_role !== 'foreman' && p.built_in_role !== 'field_user');
  return tasks.map((task) => {
    let ownerId: string | null = null;
    if (task.owner.kind === 'field') {
      const id = record.people[task.owner.field] ?? null;
      ownerId = id && active.some((p) => p.id === id) ? id : null;
    } else if (task.owner.kind === 'job_role') {
      const jobRole = task.owner.jobRole;
      const holders = active.filter((p) => p.built_in_role === jobRole);
      ownerId = holders.length === 1 ? holders[0].id : null;
    }
    const anchor = task.timing ? (task.timing.anchor === 'applied' ? today : record.dates[task.timing.anchor] ?? null) : null;
    const start = anchor && task.timing ? shiftDay(anchor, task.timing.startOffsetDays) : null;
    const due = start && task.timing ? shiftDay(start, task.timing.durationDays) : null;
    return { key: task.key, parentKey: task.parentKey, name: task.name, ownerId, start, due, dependsOn: task.dependsOn };
  });
}
