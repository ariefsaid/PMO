import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { compareText } from '@/src/lib/sortOrder';
import { fetchAllPages, fetchAllPagesParallel, mapBounded } from '@/src/lib/pagedRead';
import { BY_IDS_CHUNK } from './limits';
import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import type { Tables, TablesUpdate, Enums } from '@/src/lib/supabase/database.types';
import { routeTaskWrite } from '@/src/lib/adapterSeam/ownershipCache';
import { dispatchTaskCommand } from '@/src/lib/adapterSeam/dispatchClient';

export type TaskRow = Tables<'tasks'>;
export type TaskStatus = Enums<'task_status'>;
export type TaskPriority = Enums<'task_priority'>;
export type TaskDependencyRow = Tables<'task_dependencies'>;

/** #1574: optional in the tab's shape: the timeline and the record read them, the other lists do not. */
type BaselineColumns = 'baseline_start' | 'baseline_end' | 'baseline_set_at' | 'baseline_set_by' | 'percent_complete';
type FullReadOnlyColumns = 'crew_tool_report_id' | 'section_id' | 'source_updated_at' | 'sort_order' | 'expiry_document_id' | 'work_order_check' | BaselineColumns;

/** The project tab shares task components with full reads but omits three source fields. */
export type ProjectTabTask = Omit<TaskRow, FullReadOnlyColumns> & {
  /** Manual position (3045). Only the project tab reads it; null or absent = not placed by hand. */
  sort_order?: number | null;
  /** #3847: the task is a check before its work order is issued. */
  work_order_check?: boolean;
  /** #1574: the planned dates, saved for a whole project by setProjectBaseline. */
  baseline_start?: string | null;
  baseline_end?: string | null;
  baseline_set_at?: string | null;
  baseline_author?: { full_name: string } | null;
  /** #1574: 0 to 100, typed by a person. Null = none typed. */
  percent_complete?: number | null;
  assignee: { id: string; full_name: string } | null;
  task_group?: Pick<Tables<'task_groups'>, 'milestone_id' | 'archived_at'> | null;
  /** The task_dependencies rows where this task depends on another (task_id = this row). */
  dependencies: { depends_on_id: string }[];
};

export type TaskWithRefs = ProjectTabTask & TaskRow;

/** The fields a create form supplies. org_id is NEVER among them — RLS stamps it. */
export interface TaskInput {
  /** Client-chosen id (#2807 createTaskTree: a subtask names its parent before either exists). */
  id?: string;
  /** Nullable since 0199 (first-class tasks): a meeting-born action item may belong to no
   *  project (DD-TASK-1). null = project-less. */
  project_id: string | null;
  name: string;
  status: TaskStatus;
  assignee_id: string | null;
  start_date?: string | null;
  end_date?: string | null;
  /** Optional milestone grouping (FR-DEL-016). null = Ungrouped. */
  milestone_id?: string | null;
  /** Optional task group (#2679). A group linked to a phase rolls its tasks up to that phase. Managers only (DB-enforced). */
  task_group_id?: string | null;
  /**
   * Optional parent task (OD-INT-9 subtask model). null = top-level (the default). A non-null
   * id makes this task a subtask; subtasks render nested under their parent and never
   * independently move a delivery percentage (rollup exclusion is server-side). The DB CHECK
   * blocks self-parent; the UI additionally blocks descendant-parent (cycle) via taskTree.
   */
  parent_task_id?: string | null;
  /** Optional free-text description (OD-INT-9). Maps to ClickUp `description`. null = none. */
  description?: string | null;
  /** Optional priority (OD-INT-9). Maps to ClickUp's integer priority via the fixed 4-value map.
   *  null = no priority set (the column is nullable — "no priority" stays expressible). */
  priority?: TaskPriority | null;
  /**
   * Optional parent meeting (migration 0206, the /action seam): a task minuted out of a meeting
   * carries the meeting's id. The 0206 trigger enforces org + same-project agreement server-side.
   * PMO-native (like milestone_id) — never forwarded on the external ClickUp dispatch.
   */
  meeting_id?: string | null;
  /** #2531: optional work order of the task's own project (managers only; the DB refuses any other). */
  work_order_id?: string | null;
  /** #3847: true makes the task a check before its work order is issued; it never blocks the issue. */
  work_order_check?: boolean;
  /** #2531: when true the task cannot be set Done until a proof attachment exists (enforced in the DB). */
  proof_required?: boolean;
  /** #2587: at most ONE record link (the DB refuses two, or one the caller cannot read). */
  procurement_id?: string | null;
  expense_claim_id?: string | null;
  material_request_id?: string | null;
  /** #3850: the expiry document the task follows (one open task per document). */
  expiry_document_id?: string | null;
}

/** The structure fields an edit (PM/Exec/Admin) supplies. project_id/org_id are never patched. */
export interface TaskPatch {
  name?: string;
  status?: TaskStatus;
  assignee_id?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  /** Milestone re-assignment (FR-DEL-016). null explicitly ungroups the task. */
  milestone_id?: string | null;
  /** Task group re-assignment (#2679). null removes the task from its group. */
  task_group_id?: string | null;
  /** Parent re-assignment (OD-INT-9). null explicitly promotes the subtask back to top-level. */
  parent_task_id?: string | null;
  /** Description edit (OD-INT-9). null explicitly clears it. */
  description?: string | null;
  /** Priority edit (OD-INT-9). null explicitly clears the priority back to "unset". */
  priority?: TaskPriority | null;
  /** #2531: link / clear (null) the work order. Clear it before moving a task to another project. */
  work_order_id?: string | null;
  /** #3847: mark / unmark the task as a check before its work order is issued. */
  work_order_check?: boolean;
  /** #2531: require / stop requiring proof of completion. Never changes the task's status. */
  proof_required?: boolean;
  /** #1574: 0 to 100; null clears it. The database sets 100 with Done and refuses one on a task with subtasks. */
  percent_complete?: number | null;
  /** #2587: set / change / clear (null) the record link. The close columns are never client-writable. */
  procurement_id?: string | null;
  expense_claim_id?: string | null;
  material_request_id?: string | null;
  expiry_document_id?: string | null;
}

/** Shape of a PostgREST/Postgres error we surface (only the fields we read). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
}

/**
 * Throws an `AppError` preserving the verbatim message AND the Postgres error `code`
 * (e.g. `42501` RLS/role-rejected, `23505` duplicate/self dependency) so the UI can
 * classify the toast via `classifyMutationError`.
 */
function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/** Joined select: the task + its assignee profile name + its outgoing dependency edges. */
const SELECT =
  '*, assignee:profiles!tasks_assignee_id_fkey(id, full_name), dependencies:task_dependencies!task_dependencies_task_id_fkey(depends_on_id)';

type RawTask = Omit<TaskWithRefs, 'dependencies'> & {
  dependencies: { depends_on_id: string }[] | null;
};

/** One task's own circle: its subtasks, and the tasks named by id (its parent and the tasks it waits for). */
export interface TaskRelation { taskId: string; ids: readonly string[] }

/**
 * List the tasks for one project (AC-TASK-001) with their assignee profile + dependency edges.
 * org_id is NEVER sent — RLS (tasks_select: org_id = auth_org_id()) scopes rows. Ordered by
 * created_at for a stable list/board. Excludes tombstoned rows (`.is('tombstoned_at', null)`,
 * AC-CUA-002/C5) — a ClickUp-native delete tombstones the mirror (C3) rather than removing it, so
 * this filter keeps a deleted-upstream task out of the active list/board/Gantt/S-curve (all consume
 * this same query — no separate filter needed elsewhere). Throws an `AppError` (code preserved) on
 * failure.
 */
export async function listTasks(
  projectId: string,
  opts: { workOrderId?: string | 'none'; relatedTo?: TaskRelation; signal?: AbortSignal } = {},
): Promise<TaskWithRefs[]> {
  // An exact count avoids an empty second request when the project has exactly one full page.
  const rows = await fetchAllPagesParallel((from, to, withCount) => {
    let q = supabase
      .from('tasks')
      .select(`${SELECT}, task_group:task_groups!tasks_task_group_id_fkey(milestone_id, archived_at)` as const, withCount ? { count: 'exact' } : undefined)
      .eq('project_id', projectId)
      .is('tombstoned_at', null);
    // #2531 FR-TWOP-003: filter by work order; 'none' lists the tasks linked to no work order.
    if (opts.workOrderId === 'none') q = q.is('work_order_id', null);
    else if (opts.workOrderId) q = q.eq('work_order_id', opts.workOrderId);
    if (opts.relatedTo) q = q.or([`parent_task_id.eq.${opts.relatedTo.taskId}`, ...(opts.relatedTo.ids.length ? [`id.in.(${opts.relatedTo.ids.join(',')})`] : [])].join(','));
    return q
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);
  }, opts.signal) as RawTask[];
  return rows.map((t) => ({
    ...t,
    assignee: t.assignee ?? null,
    dependencies: t.dependencies ?? [],
  }));
}

/**
 * #2531 FR-TWOP-003: the open tasks (not Done, not archived, not tombstoned) of one work order, with the
 * assignee, soonest due first. RLS scopes rows; org_id is never sent.
 */
export async function listOpenTasksByWorkOrder(workOrderId: string, signal?: AbortSignal): Promise<TaskWithRefs[]> {
  const rows = await fetchAllPages((from, to) => supabase
    .from('tasks')
    .select(SELECT)
    .eq('work_order_id', workOrderId)
    .neq('status', 'Done')
    .is('archived_at', null)
    .is('tombstoned_at', null)
    .order('end_date', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true })
    .range(from, to), signal) as RawTask[];
  return rows.map((t) => ({
    ...t,
    assignee: t.assignee ?? null,
    dependencies: t.dependencies ?? [],
  }));
}

/**
 * #3282: how many live tasks name this work order — a head request, no row bodies. The SPK Tasks tab
 * lists exactly these (every status, not archived), so its count and its list agree before it is opened.
 */
export async function countTasksByWorkOrder(workOrderId: string): Promise<number> {
  const { count, error } = await supabase
    .from('tasks')
    .select('id', { count: 'exact', head: true })
    .eq('work_order_id', workOrderId)
    .is('archived_at', null)
    .is('tombstoned_at', null);
  if (error) throwWrite(error);
  if (count === null || count === undefined) {
    throw new AppError('The task count could not be resolved.', 'COUNT_UNRESOLVED');
  }
  return count;
}

/** Narrow task row for dashboard overdue counts: no joins, no description. */
export type TaskDueRow = Pick<TaskRow, 'project_id' | 'status' | 'end_date'>;

const DUE_CHUNK = 100;

/**
 * Status + due date of every live task across `projectIds`, in `.in(project_id)` chunks (one read
 * per chunk, not one per project). Narrow select: the PM dashboard only counts overdue tasks.
 * Excludes tombstoned rows like listTasks. Throws on any chunk failure (never a partial set).
 */
export async function listTaskDueRows(projectIds: readonly string[], signal?: AbortSignal): Promise<TaskDueRow[]> {
  const unique = [...new Set(projectIds)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += DUE_CHUNK) chunks.push(unique.slice(i, i + DUE_CHUNK));
  // Bounded parallel, results in chunk order; any chunk failure rejects the whole read.
  const pages = await mapBounded(chunks, 4, (chunk) => fetchAllPages((from, to) => supabase
    .from('tasks')
    .select('id, project_id, status, end_date')
    .in('project_id', chunk)
    .is('tombstoned_at', null)
    .is('archived_at', null)
    .order('id', { ascending: true })
    .range(from, to), signal) as Promise<TaskDueRow[]>);
  return pages.flat();
}

/** A dated task as the calendar needs it: no joins beyond the project name, no description. */
export interface CalendarTask {
  id: string;
  name: string;
  status: TaskStatus;
  project_id: string | null;
  project_name: string | null;
  start_date: string | null;
  end_date: string;
  assignee_id: string | null;
  /**
   * C13 (DS calendar #4): the assignee's name, so a chip can say whose task it is. Absent/null is a
   * real state (unassigned, or a caller that did not join the profile) and is never rendered as an
   * empty separator.
   */
  assignee_name?: string | null;
  created_by: string | null;
  /** The phase the task belongs to, directly or through its task group (null when none). Absent from callers that do not read it. */
  milestone_name?: string | null;
}

/** The answer of `calendar_tasks_compact`: tasks as short arrays, and each project, person and phase name once. */
type CompactCalendar = {
  tasks: [id: string, name: string, status: TaskStatus, project_id: string | null, start_date: string | null, end_date: string,
    assignee_id: string | null, created_by: string | null, phase_id: string | null][];
  projects: [id: string, name: string, short_name: string | null][];
  people: [id: string, full_name: string][];
  phases: [id: string, name: string][];
};

/**
 * Live, unarchived tasks due in `[from, to)` (YYYY-MM-DD) for the calendar views. ONE query for the
 * whole org window (RLS scopes rows; org_id is never sent), or one project when `projectId` is given.
 * Throws on any page failure (never a partial set).
 */
export async function listCalendarTasks(
  opts: { from: string; to: string; projectId?: string },
): Promise<CalendarTask[]> {
  // One request for the whole window, with each name listed once (migration 3117): a busy month holds thousands of tasks.
  const { data, error } = await supabase.rpc('calendar_tasks_compact', { p_from: opts.from, p_to: opts.to, ...(opts.projectId ? { p_project_id: opts.projectId } : {}) });
  if (error) throw toAppError(error);
  const { tasks, projects, people, phases } = data as CompactCalendar;
  const projectNames = new Map(projects.map(([id, name, short_name]) => [id, projectDisplayName({ name, short_name })]));
  const personNames = new Map(people);
  const phaseNames = new Map(phases);
  return tasks
    .map(([id, name, status, project_id, start_date, end_date, assignee_id, created_by, phase_id]) => ({
      id, name, status, project_id, start_date, end_date, assignee_id, created_by,
      project_name: (project_id && projectNames.get(project_id)) || null,
      assignee_name: (assignee_id && personNames.get(assignee_id)) || null,
      milestone_name: (phase_id && phaseNames.get(phase_id)) || null,
    }))
    .sort((a, b) => compareText(a.end_date, b.end_date) || compareText(a.id, b.id));
}

/**
 * List the tasks minuted out of one meeting (the /action seam, migration 0206) with their
 * assignee — the meeting detail's "Action items" list. Excludes tombstoned rows, mirrors
 * listTasks. RLS scopes rows; ordered by created_at so items read in the order they were minuted.
 */
export async function listTasksByMeeting(meetingId: string, signal?: AbortSignal): Promise<TaskWithRefs[]> {
  const rows = await fetchAllPages((from, to) => supabase
    .from('tasks')
    .select(SELECT)
    .eq('meeting_id', meetingId)
    .is('tombstoned_at', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), signal) as RawTask[];
  return rows.map((t) => ({
    ...t,
    assignee: t.assignee ?? null,
    dependencies: t.dependencies ?? [],
  }));
}

/**
 * Fetch a single task by id (AC-TASK-002), or null when not found / not readable / tombstoned
 * (`.is('tombstoned_at', null)`, AC-CUA-002/C5b — a ClickUp-native delete must not remain openable
 * by id). org_id is NEVER sent — RLS scopes the row. Throws an `AppError` (code preserved) on a
 * query error.
 */
export async function getTask(id: string): Promise<TaskWithRefs | null> {
  const { data, error } = await supabase
    .from('tasks')
    .select(SELECT)
    .eq('id', id)
    .is('tombstoned_at', null)
    .maybeSingle();
  if (error) throwWrite(error);
  if (!data) return null;
  const t = data as RawTask;
  return { ...t, assignee: t.assignee ?? null, dependencies: t.dependencies ?? [] };
}

/**
 * The action items' tasks in ONE read (#2106, AC-PERF-2106-3). An `actionItem` minutes block stores only a task id,
 * so a minutes document with N blocks used to issue N `get` calls (10-20 per minutes open). This mirrors `getTask`'s
 * select and tombstone filter for a whole id set at once; RLS scopes the rows and an id the caller may not read is
 * simply absent — each block then renders its tombstone.
 *
 * Chunked at BY_IDS_CHUNK (the repo's `in(id)` idiom), so a pathologically long minutes document cannot be silently
 * truncated by PostgREST's max-rows and quietly render tombstones for real tasks. A real meeting's blocks fit one
 * chunk — one request. Throws an `AppError` (code preserved) on failure.
 */
export async function listTasksByIds(ids: readonly string[], projectId?: string): Promise<TaskWithRefs[]> {
  if (ids.length === 0) return [];
  const unique = [...new Set(ids)];
  const out: TaskWithRefs[] = [];
  for (let i = 0; i < unique.length; i += BY_IDS_CHUNK) {
    let query = supabase
      .from('tasks')
      .select(SELECT)
      .in('id', unique.slice(i, i + BY_IDS_CHUNK))
      .is('tombstoned_at', null);
    if (projectId) query = query.eq('project_id', projectId);
    const { data, error } = await query.limit(BY_IDS_CHUNK);
    if (error) throwWrite(error);
    out.push(...(data as RawTask[]).map((t) => ({
      ...t,
      assignee: t.assignee ?? null,
      dependencies: t.dependencies ?? [],
    })));
  }
  return out;
}

/**
 * Create a task on a project (AC-TASK-003). org_id is NEVER sent — the column default + the
 * `tasks_write` WITH CHECK (org_id = auth_org_id() AND the delivery write-roles + parent-project
 * org guard) are the authority. Empty assignee/dates normalise to null. Returns the new row.
 * Throws an `AppError` (code preserved, e.g. `42501` when a non-write-role is denied) on failure.
 *
 * ADR-0056 / AC-CUA-001/030: when the org's `tasks` domain is externally-owned (routeTaskWrite()),
 * the write routes through `dispatchTaskCommand` instead of the direct insert — fail-closed to the
 * direct DAL (this branch) whenever the ownership cache is empty/never-loaded (FR-CUA-030/031).
 *
 * OD-INT-9: parent_task_id IS forwarded to the external dispatch; the dispatch factory resolves
 * it via `external_refs` to a ClickUp `parent` id. An unmapped parent refuses the dispatch
 * (commit-rejected — nothing is created). milestone_id is forwarded too: ClickUp has no such field and ignores it, but the
 * dispatch's mirror write stamps it so the task lands in the chosen group.
 */
export async function createTask(input: TaskInput): Promise<TaskRow> {
  if (routeTaskWrite(input.project_id) === 'external') {
    // OD-INT-9: parent_task_id IS forwarded to the external dispatch; the dispatch factory
    // resolves it via `external_refs` to a ClickUp `parent` id. An unmapped parent refuses
    // the dispatch (commit-rejected — nothing is created).
    const res = await dispatchTaskCommand('create', {
      id: input.id ?? crypto.randomUUID(),
      project_id: input.project_id,
      name: input.name,
      status: input.status,
      assignee_id: input.assignee_id || null,
      start_date: input.start_date || null,
      end_date: input.end_date || null,
      parent_task_id: input.parent_task_id ?? null,
      milestone_id: input.milestone_id ?? null, // PMO-native: stamped on the mirror, never sent to ClickUp
      // OD-INT-9: description + priority DO map to ClickUp. Follow the parent_task_id precedent.
      description: input.description || null,
      priority: input.priority ?? null,
    });
    return res.canonical as TaskRow;
  }
  const { data, error } = await supabase
    .from('tasks')
    .insert({
      ...(input.id ? { id: input.id } : {}),
      project_id: input.project_id,
      name: input.name,
      status: input.status,
      assignee_id: input.assignee_id || null,
      start_date: input.start_date || null,
      end_date: input.end_date || null,
      milestone_id: input.milestone_id ?? null,
      parent_task_id: input.parent_task_id ?? null,
      description: input.description || null, // OD-INT-9: "" normalises to null
      priority: input.priority ?? null,
      meeting_id: input.meeting_id ?? null, // 0206: the /action seam (PMO-native, like milestone_id)
      // #2531: PMO-native structure fields, sent only when stated so every other creator's payload is unchanged.
      ...(input.work_order_id ? { work_order_id: input.work_order_id } : {}),
      ...(input.work_order_check ? { work_order_check: true } : {}),
      ...(input.proof_required ? { proof_required: true } : {}),
      ...(input.task_group_id ? { task_group_id: input.task_group_id } : {}), // #2679, managers only (DB-enforced)
      // #2587: a record link, only when stated.
      ...(input.procurement_id ? { procurement_id: input.procurement_id } : {}),
      ...(input.expense_claim_id ? { expense_claim_id: input.expense_claim_id } : {}),
      ...(input.material_request_id ? { material_request_id: input.material_request_id } : {}),
      ...(input.expiry_document_id ? { expiry_document_id: input.expiry_document_id } : {}),
    })
    .select()
    .single();
  if (error) throwWrite(error);
  return data as TaskRow;
}

/** #2807: one subtask row typed in the task form; `children` nest to any depth. */
export interface SubtaskDraft {
  key: string;
  name: string;
  /** '' = unassigned. */
  assigneeId: string;
  /** ISO day, '' = none. */
  due: string;
  children: SubtaskDraft[];
}

/** Thrown when an externally-owned project saved only part of a tree (each row is its own external write). */
export class PartialTreeError extends AppError {
  constructor(readonly saved: number, readonly total: number, readonly cause: unknown) {
    super(`Saved ${saved} of ${total} tasks`, 'TREE_PARTIAL');
  }
}

/**
 * Save a task and its subtasks (#2807), or subtasks under an existing task (`root` null, `parentId` set). Each
 * subtask takes its parent's phase and group, so a branch never splits across two places. On a project the PMO owns
 * the rows go in ONE insert (one statement, so all or nothing; parents first, which the parent triggers read). On an
 * externally-owned project each row is its own external write: they go parent first and a failure reports how many
 * landed (PartialTreeError) instead of a tree shown as done.
 */
export async function createTaskTree(
  root: TaskInput | null,
  parentId: string | null,
  drafts: SubtaskDraft[],
  place: { project_id: string; milestone_id: string | null; task_group_id?: string | null },
): Promise<void> {
  const rows: TaskInput[] = [];
  const rootId = root ? root.id ?? crypto.randomUUID() : parentId;
  if (root) rows.push({ ...root, id: rootId! });
  const walk = (list: SubtaskDraft[], parent: string | null) => {
    for (const d of list) {
      const id = crypto.randomUUID();
      rows.push({
        id,
        project_id: place.project_id,
        name: d.name,
        status: 'To Do',
        assignee_id: d.assigneeId || null,
        start_date: null,
        end_date: d.due || null,
        milestone_id: place.milestone_id,
        parent_task_id: parent,
        ...(place.task_group_id ? { task_group_id: place.task_group_id } : {}),
      });
      walk(d.children, id);
    }
  };
  walk(drafts, rootId);
  if (rows.length === 0) return;
  if (routeTaskWrite(place.project_id) === 'external') {
    let saved = 0;
    try {
      for (const r of rows) { await createTask(r); saved += 1; }
    } catch (err) {
      if (saved === 0) throw err;
      throw new PartialTreeError(saved, rows.length, err);
    }
    return;
  }
  const { error } = await supabase.from('tasks').insert(rows.map((r) => ({
    id: r.id,
    project_id: r.project_id,
    name: r.name,
    status: r.status,
    assignee_id: r.assignee_id || null,
    start_date: r.start_date || null,
    end_date: r.end_date || null,
    milestone_id: r.milestone_id ?? null,
    parent_task_id: r.parent_task_id ?? null,
    description: r.description || null,
    priority: r.priority ?? null,
    ...(r.work_order_id ? { work_order_id: r.work_order_id } : {}),
    ...(r.work_order_check ? { work_order_check: true } : {}),
    ...(r.proof_required ? { proof_required: true } : {}),
    ...(r.task_group_id ? { task_group_id: r.task_group_id } : {}),
  })));
  if (error) throwWrite(error);
}

/**
 * Update a task's STRUCTURE fields by id (AC-TASK-004) — name, assignee, dates, and (for managers)
 * status. project_id/org_id are NEVER patched — a task does not move project, and RLS stamps org.
 * Only the keys present in `patch` are sent. Throws an `AppError` (code preserved) on failure.
 *
 * ADR-0056 / AC-CUA-001/030: routes through `dispatchTaskCommand('update', ...)` when the org's
 * `tasks` domain is externally-owned; fail-closed to the direct DAL below otherwise.
 */
/** One all-or-nothing write for a task and its descendants (#2996). The database function runs as the caller, so RLS and the task triggers judge every row. */
export async function moveTaskBranch(id: string, patch: Pick<TaskPatch, 'parent_task_id' | 'milestone_id' | 'task_group_id'>): Promise<void> {
  const { error } = await supabase.rpc('move_task_branch', { p_task: id, p_patch: patch });
  if (error) throwWrite(error);
}

/** #1574: saves the current dates of every dated task of the project as its plan, in one call. Returns how many. */
export async function setProjectBaseline(projectId: string): Promise<number> {
  const { data, error } = await supabase.rpc('set_project_baseline', { p_project: projectId });
  if (error) throwWrite(error);
  return data ?? 0;
}

/** #1574: removes the plan from every task of the project. The tasks and their dates stay. */
export async function clearProjectBaseline(projectId: string): Promise<number> {
  const { data, error } = await supabase.rpc('clear_project_baseline', { p_project: projectId });
  if (error) throwWrite(error);
  return data ?? 0;
}

/** QA PMO-009: the manual order of a project's tasks, written in one all-or-nothing request. */
export async function reorderTasks(ids: string[]): Promise<void> {
  const { error } = await supabase.rpc('reorder_tasks', { p_ids: ids });
  if (error) throwWrite(error);
}

export async function updateTask(id: string, patch: TaskPatch, projectId?: string): Promise<void> {
  if (routeTaskWrite(projectId) === 'external') {
    // parent_task_id (re-parent, or null = promote) and milestone_id ride along: the dispatch maps the
    // parent to ClickUp's `parent` and stamps both on the mirror. Absent keys stay absent.
    await dispatchTaskCommand('update', { id, ...patch });
    return;
  }
  const next: TablesUpdate<'tasks'> = {};
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.assignee_id !== undefined) next.assignee_id = patch.assignee_id || null;
  if (patch.start_date !== undefined) next.start_date = patch.start_date || null;
  if (patch.end_date !== undefined) next.end_date = patch.end_date || null;
  if (patch.milestone_id !== undefined) next.milestone_id = patch.milestone_id; // null ungroups
  if (patch.task_group_id !== undefined) next.task_group_id = patch.task_group_id; // null leaves the group (#2679)
  if (patch.parent_task_id !== undefined) next.parent_task_id = patch.parent_task_id; // null promotes
  if (patch.description !== undefined) next.description = patch.description || null; // OD-INT-9: "" → null
  if (patch.priority !== undefined) next.priority = patch.priority; // null clears
  if (patch.work_order_id !== undefined) next.work_order_id = patch.work_order_id; // null clears (#2531)
  if (patch.work_order_check !== undefined) next.work_order_check = patch.work_order_check; // #3847
  if (patch.proof_required !== undefined) next.proof_required = patch.proof_required; // #2531
  if (patch.percent_complete !== undefined) next.percent_complete = patch.percent_complete; // #1574: null clears
  if (patch.procurement_id !== undefined) next.procurement_id = patch.procurement_id; // null clears (#2587)
  if (patch.expense_claim_id !== undefined) next.expense_claim_id = patch.expense_claim_id;
  if (patch.material_request_id !== undefined) next.material_request_id = patch.material_request_id;
  if (patch.expiry_document_id !== undefined) next.expiry_document_id = patch.expiry_document_id;
  const { data, error } = await supabase.from('tasks').update(next).eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Task not found or you do not have permission to edit it.');
}

/**
 * Update ONLY a task's status by id (AC-TASK-005). This is the assignee path: an Engineer may set
 * status on their OWN task (migration 0016 widens tasks RLS with a column-pinned WITH CHECK that
 * mirrors the timesheets MED-TS-2 pattern). Managers (PM/Exec/Admin) also use this single-column
 * write. NOTHING but `status` is sent, so the column-pinned policy is satisfied. Throws an
 * `AppError` (code preserved — `42501` when an Engineer is not the assignee, #534) on failure: a
 * `using`-denied RLS update is a silent 0-row no-op, so this asserts the row actually came back
 * (`.select('id')`) rather than trusting the absence of `error`.
 *
 * ADR-0056 / AC-CUA-001/030: routes through `dispatchTaskCommand('transition', ...)` when the
 * org's `tasks` domain is externally-owned; fail-closed to the direct DAL below otherwise.
 */
export async function updateTaskStatus(id: string, status: TaskStatus, projectId?: string | null): Promise<void> {
  if (routeTaskWrite(projectId) === 'external') {
    await dispatchTaskCommand('transition', { id, status });
    return;
  }
  const { data, error } = await supabase.from('tasks').update({ status }).eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Task not found or you do not have permission to change its status.');
}

/**
 * Hard-delete a task by id (AC-TASK-006) — Admin/Exec/PM only (RLS). Cascades to its
 * task_dependencies rows (FK on delete cascade). org_id is NEVER sent. Throws an `AppError`
 * (code preserved) on failure.
 *
 * ADR-0056 / AC-CUA-001/038: routes through `dispatchTaskCommand('delete', ...)` when the org's
 * `tasks` domain is externally-owned (the dispatch tombstones the mirror, C3); fail-closed to the
 * direct hard-delete below otherwise.
 */
/** Set or clear PMO-owned task archive state. External domains are fail-closed: ClickUp is the
 * authoritative writer and this path must never attempt a guaranteed 42501 update. */
export async function archiveTask(id: string, projectId?: string): Promise<void> {
  if (routeTaskWrite(projectId) === 'external') {
    throw new AppError('Tasks are managed by the connected task system.', 'external-owned');
  }
  const { data, error } = await supabase
    .from('tasks')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Task not found or you do not have permission to archive it.');
}

export async function unarchiveTask(id: string, projectId?: string): Promise<void> {
  if (routeTaskWrite(projectId) === 'external') {
    throw new AppError('Tasks are managed by the connected task system.', 'external-owned');
  }
  const { data, error } = await supabase.from('tasks').update({ archived_at: null }).eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Task not found or you do not have permission to restore it.');
}

export async function deleteTask(id: string, projectId?: string): Promise<void> {
  if (routeTaskWrite(projectId) === 'external') {
    await dispatchTaskCommand('delete', { id });
    return;
  }
  const { data, error } = await supabase.from('tasks').delete().eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Task not found or you do not have permission to delete it.');
}

/**
 * Add a dependency edge: `taskId` depends on `dependsOnId` (AC-TASK-007). org_id is NEVER sent —
 * the column default + the `task_dependencies_write` WITH CHECK (delivery roles + both endpoint
 * tasks in-org) are the authority. The DB CHECK (task_id <> depends_on_id) + the composite PK reject
 * self/duplicate edges as `23505`-class errors. Throws an `AppError` (code preserved) on failure.
 */
export async function addDependency(taskId: string, dependsOnId: string): Promise<void> {
  const { error } = await supabase
    .from('task_dependencies')
    .insert({ task_id: taskId, depends_on_id: dependsOnId });
  if (error) throwWrite(error);
}

/**
 * Remove a dependency edge (AC-TASK-007). org_id is NEVER sent — RLS scopes the delete. Throws an
 * `AppError` (code preserved) on failure.
 */
export async function removeDependency(taskId: string, dependsOnId: string): Promise<void> {
  const { data, error } = await supabase
    .from('task_dependencies')
    .delete()
    .match({ task_id: taskId, depends_on_id: dependsOnId })
    .select('task_id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Dependency not found or you do not have permission to remove it.');
}
/**
 * A task row joined with its project name — the shape the My Tasks page consumes.
 * This is a cross-project, assignee-scoped read: the RLS `tasks_select` policy
 * already gates to the org; the server-side `assignee_id = self` filter scopes to own.
 *
 * The plan (B-1) notes: "only add a small DAL helper if needed — do NOT add a new RLS
 * migration". RLS already scopes to the org; the assignee filter is a client-side WHERE.
 */
export interface MyTask {
  work_order_id?: string | null;
  work_order_name?: string | null;
  id: string;
  name: string;
  status: TaskStatus;
  /** Done needs a photo or document first; the database refuses it otherwise (0991). */
  proof_required?: boolean;
  assignee_id: string | null;
  /** #525: NULL for a task that was never given a project — it is a real state, not missing data. */
  project_id: string | null;
  /** NULL exactly when `project_id` is; the UI renders a heading, not a project link (FR-FCT-041). */
  project_name: string | null;
  /** The contractual title behind a short `project_name` (hover + search). */
  project_contractual_name?: string | null;
  /** Meeting-linked tasks without a project still have a canonical record doorway. */
  meeting_id?: string | null;
  start_date: string | null;
  end_date: string | null;
  /**
   * C13 (DS my-tasks #4): the priority the record already holds — the queue shows it, so two tasks
   * due the same day can be ordered by what the record knows. null = no priority set (a real state,
   * never rendered as a made-up "Normal").
   */
  priority: TaskPriority | null;
  /**
   * C13 (DS my-tasks #1): an archived task stays in the assignee's queue (its project hides it), so
   * the row must SAY it is archived instead of looking like ordinary open work. null = live.
   */
  archived_at: string | null;
  /** #2587: the one record this task follows, and why the system closed it (both null for an ordinary task). */
  procurement_id?: string | null;
  expense_claim_id?: string | null;
  material_request_id?: string | null;
  expiry_document_id?: string | null;
  closed_by_record_type?: string | null;
  closed_by_record_status?: string | null;
}

/**
 * Fetch all tasks assigned to the signed-in user across projects.
 * org_id is NEVER sent — RLS (tasks_select) scopes to the org. The assignee_id
 * filter is applied by the server along with RLS.
 * The project name is joined via `projects(name)` in the select. Excludes tombstoned rows
 * (`.is('tombstoned_at', null)`, AC-CUA-002/C5c) — a ClickUp-native delete (C3) must not
 * remain in the cross-project My Tasks list either.
 */
export async function listMyTasks(userId: string, client: typeof supabase = supabase, signal?: AbortSignal): Promise<MyTask[]> {
  const data = await fetchAllPages((from, to) => client
    .from('tasks')
    .select('id, name, status, proof_required, assignee_id, project_id, meeting_id, work_order_id, start_date, end_date, priority, archived_at, procurement_id, expense_claim_id, material_request_id, expiry_document_id, closed_by_record_type, closed_by_record_status, work_order:work_orders!tasks_work_order_id_fkey(wo_number,title), project:projects!tasks_project_id_fkey(name, short_name)')
    .eq('assignee_id', userId)
    .is('tombstoned_at', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), signal);
  return ((data ?? []) as MyTaskRow[]).map(toMyTask);
}

/** One page of My Tasks, with the figures and filter choices the page shows around it. */
export interface MyTasksPage {
  /** Tasks that match the queue, the filters and the search. */
  total: number;
  /** Overdue tasks among the ones that match. */
  late: number;
  /** Every task of the person, and how many are open and done, whatever the filters. */
  all: number;
  open: number;
  done: number;
  /** The filter choices, from every task of the person. */
  projects: Array<{ id: string; name: string }>;
  workOrders: Array<{ id: string; name: string }>;
  /** This page's projects, the one with the most overdue task first (null = tasks without a project). */
  projectOrder: Array<string | null>;
  rows: MyTask[];
}
export interface MyTasksPageInput {
  queue: 'open' | 'overdue' | 'completed';
  status?: TaskStatus;
  priority?: TaskPriority;
  /** A work order id, or 'none' for tasks without one. */
  workOrder?: string;
  /** A project that none of the person's tasks belong to (a stale link) gives every project. */
  project?: string;
  /** Open tasks due on or before this day. */
  dueBy?: string;
  search?: string;
  /** The organisation's day, which decides what is overdue. */
  today: string;
  page: number;
  pageSize: number;
}

/** One page of the signed-in person's own tasks, filtered, searched, ordered and counted by the database (3173). */
export async function listMyTasksPage(input: MyTasksPageInput, client: typeof supabase = supabase): Promise<MyTasksPage> {
  const { data, error } = await client.rpc('my_tasks_page', {
    p_queue: input.queue,
    p_status: input.status,
    p_priority: input.priority,
    p_work_order: input.workOrder,
    p_project: input.project,
    p_due_by: input.dueBy,
    p_search: input.search || undefined,
    p_today: input.today,
    p_page: input.page,
    p_size: input.pageSize,
  });
  if (error) throw toAppError(error);
  const page = data as {
    total: number; late: number; all: number; open: number; done: number; project_order: Array<string | null>; rows: MyTaskRow[];
    projects: Array<{ id: string; name: string; short_name: string | null }>;
    work_orders: Array<{ id: string; wo_number: string | null; title: string }>;
  } | null;
  if (!page || !Array.isArray(page.rows)) throw new AppError('The task list was not readable');
  return {
    total: page.total, late: page.late, all: page.all, open: page.open, done: page.done,
    projects: page.projects.map((project) => ({ id: project.id, name: projectDisplayName(project) })),
    workOrders: page.work_orders.map((order) => ({ id: order.id, name: workOrderLabel(order) })),
    projectOrder: page.project_order,
    rows: page.rows.map(toMyTask),
  };
}

/** A task as a home draws it: its name, its project and when it is due. */
export type HomeTask = Pick<MyTask, 'id' | 'name' | 'project_id' | 'project_name' | 'end_date'>;
/** What the homes show of the tasks: exact counts, and only the rows they draw. */
export interface HomeTasks {
  /** The organisation's day the counts are for. */
  today: string;
  /** The person's own open tasks that are late, and the ones due today. */
  late: number;
  dueToday: number;
  /** The first late tasks, then the ones due this week. */
  rows: HomeTask[];
  /** The first open tasks by due date, for a week with nothing late or due. */
  next: HomeTask[];
  /** Late tasks of each project the person manages, by project id. A project without late tasks is not in it. */
  lateByProject: Record<string, number>;
}

/** The one task read of a home, bounded however long the history is (3180). It shares its rules with My Tasks. */
export async function getMyHomeTasks(client: typeof supabase = supabase): Promise<HomeTasks> {
  const { data, error } = await client.rpc('my_home_tasks');
  if (error) throw toAppError(error);
  type Row = Omit<HomeTask, 'project_name'> & { project: { name: string; short_name: string | null } | null };
  const home = data as { today: string; late: number; due_today: number; rows: Row[]; next: Row[]; projects: Record<string, number> } | null;
  if (!home || !Array.isArray(home.rows) || !Array.isArray(home.next)) throw new AppError('The home tasks were not readable');
  const toHomeTask = ({ project, ...task }: Row): HomeTask => ({ ...task, project_name: project ? projectDisplayName(project) : null });
  return { today: home.today, late: home.late, dueToday: home.due_today, rows: home.rows.map(toHomeTask), next: home.next.map(toHomeTask), lateByProject: home.projects };
}

/** A My Tasks row as the database hands it over, by the full read or by the page read. */
interface MyTaskRow {
  id: string;
  name: string;
  status: string;
  proof_required?: boolean;
  assignee_id: string | null;
  project_id: string | null;
  meeting_id: string | null;
  work_order_id: string | null;
  work_order: { wo_number: string | null; title: string } | null;
  start_date: string | null;
  end_date: string | null;
  priority: TaskPriority | null;
  archived_at: string | null;
  procurement_id?: string | null;
  expense_claim_id?: string | null;
  material_request_id?: string | null;
  expiry_document_id?: string | null;
  closed_by_record_type?: string | null;
  closed_by_record_status?: string | null;
  project: { name: string; short_name?: string | null } | null;
}

const workOrderLabel = (order: { wo_number: string | null; title: string }) => (order.wo_number ? `${order.wo_number} · ${order.title}` : order.title);

/** Map the joined `project` shape onto `project_name`. */
function toMyTask(t: MyTaskRow): MyTask {
  return {
    id: t.id,
    name: t.name,
    status: t.status as TaskStatus,
    proof_required: t.proof_required ?? false,
    assignee_id: t.assignee_id,
    project_id: t.project_id,
    meeting_id: t.meeting_id,
    work_order_id: t.work_order_id,
    work_order_name: t.work_order ? workOrderLabel(t.work_order) : null,
    // ⚑ NOT `?? '—'`. A project-less task has no project NAME either, and collapsing that to a dash
    // would make it indistinguishable from a project whose name failed to load — the UI needs to
    // tell them apart to decide between a link and a plain heading (FR-FCT-041).
    project_name: t.project ? projectDisplayName(t.project) : null,
    ...(t.project && projectDisplayName(t.project) !== t.project.name ? { project_contractual_name: t.project.name } : {}),
    start_date: t.start_date,
    end_date: t.end_date,
    priority: t.priority ?? null,
    archived_at: t.archived_at ?? null,
    procurement_id: t.procurement_id ?? null,
    expense_claim_id: t.expense_claim_id ?? null,
    material_request_id: t.material_request_id ?? null,
    expiry_document_id: t.expiry_document_id ?? null,
    closed_by_record_type: t.closed_by_record_type ?? null,
    closed_by_record_status: t.closed_by_record_status ?? null,
  };
}

// ── #2587: tasks that follow a linked record ─────────────────────────────────────────────────────────────────
export type RecordLinkType = 'procurement' | 'expense_claim' | 'material_request' | 'expiry_document';

const LINK_COLUMN: Record<RecordLinkType, 'procurement_id' | 'expense_claim_id' | 'material_request_id' | 'expiry_document_id'> = {
  procurement: 'procurement_id',
  expense_claim: 'expense_claim_id',
  material_request: 'material_request_id',
  expiry_document: 'expiry_document_id',
};

/** The single record a task row follows, or null. */
export function recordLinkOf(
  t: Pick<TaskRow, 'procurement_id' | 'expense_claim_id' | 'material_request_id'> & { expiry_document_id?: string | null },
): { type: RecordLinkType; id: string } | null {
  if (t.procurement_id) return { type: 'procurement', id: t.procurement_id };
  if (t.expense_claim_id) return { type: 'expense_claim', id: t.expense_claim_id };
  if (t.material_request_id) return { type: 'material_request', id: t.material_request_id };
  if (t.expiry_document_id) return { type: 'expiry_document', id: t.expiry_document_id };
  return null;
}

/** Why the system closed the task (FR-RLT-015): present only for a system close, never for a person's. */
export function closedReasonOf(
  t: Pick<TaskRow, 'closed_by_record_type' | 'closed_by_record_status'>,
): { type: RecordLinkType; status: string } | null {
  if (!t.closed_by_record_type || !t.closed_by_record_status) return null;
  return { type: t.closed_by_record_type as RecordLinkType, status: t.closed_by_record_status };
}

/**
 * A task's linked record as the CALLER may see it (FR-RLT-009..011). `readable: false` carries only the type: no
 * number, status or end-state flag. `isEndState` comes from the database's single end-state list, never a copy here.
 */
export interface TaskLinkedRecord {
  taskId: string;
  linkType: RecordLinkType;
  recordId: string | null;
  label: string | null;
  status: string | null;
  isEndState: boolean | null;
  readable: boolean;
}

/**
 * The live status of the records behind a page of tasks: ONE security-invoker call per BY_IDS_CHUNK of ids
 * (NFR-RLT-001), never a request per row. Tasks without a link yield no entry.
 */
export async function taskLinkedRecords(taskIds: readonly string[]): Promise<Map<string, TaskLinkedRecord>> {
  const out = new Map<string, TaskLinkedRecord>();
  const unique = [...new Set(taskIds)];
  for (let i = 0; i < unique.length; i += BY_IDS_CHUNK) {
    const { data, error } = await supabase.rpc('task_linked_records', { p_task_ids: unique.slice(i, i + BY_IDS_CHUNK) });
    if (error) throwWrite(error);
    for (const r of data ?? []) {
      out.set(r.task_id, {
        taskId: r.task_id,
        linkType: r.link_type as RecordLinkType,
        recordId: r.record_id ?? null,
        label: r.label ?? null,
        status: r.status ?? null,
        isEndState: r.is_end_state ?? null,
        readable: r.readable,
      });
    }
  }
  return out;
}

/** The open task (not Done, archived or tombstoned) that follows a record, or null (FR-RLT-008). */
export async function findOpenTaskForRecord(
  type: RecordLinkType,
  recordId: string,
): Promise<{ id: string; name: string; project_id: string | null } | null> {
  const { data, error } = await supabase
    .from('tasks')
    .select('id, name, project_id')
    .eq(LINK_COLUMN[type], recordId)
    .neq('status', 'Done')
    .is('archived_at', null)
    .is('tombstoned_at', null)
    .limit(1);
  if (error) throwWrite(error);
  return (data as Array<{ id: string; name: string; project_id: string | null }> | null)?.[0] ?? null;
}

// ── JOB-F17: the issue a task was made from ─────────────────────────────────────────────────────────────────
/**
 * The issue each of a page of tasks was made from, read from the `incident_tasks` join (migration 1390; one task has at
 * most one issue — `task_id` is unique there). ONE read per BY_IDS_CHUNK of ids, never one per row; a task with no issue
 * yields no entry. Row security answers readability of the join row; the link itself only navigates — the issue page
 * still decides what its reader may open.
 */
export async function sourceIssuesOfTasks(taskIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(taskIds)];
  for (let i = 0; i < unique.length; i += BY_IDS_CHUNK) {
    const { data, error } = await supabase
      .from('incident_tasks')
      .select('task_id, incident_id')
      .in('task_id', unique.slice(i, i + BY_IDS_CHUNK))
      // `task_id` is unique in incident_tasks (1390), so the rows are bounded by the chunk size.
      .limit(BY_IDS_CHUNK);
    if (error) throwWrite(error);
    for (const r of (data ?? []) as Array<{ task_id: string; incident_id: string }>) out.set(r.task_id, r.incident_id);
  }
  return out;
}
