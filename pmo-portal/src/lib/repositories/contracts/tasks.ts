/** Task repository contract (ADR-0017). */
import type {
  SubtaskDraft,
  TaskRow, TaskDueRow, CalendarTask, TaskWithRefs, TaskInput, TaskPatch, TaskStatus, HomeTasks, MyTask, MyTasksPage, MyTasksPageInput, TaskLinkedRecord, RecordLinkType,
  TaskRelation,
} from '@/src/lib/db/tasks';
import type { ProjectTaskTabRead } from '@/src/lib/db/projectTaskTab';

export interface TaskRepository {
  listTab(projectId: string): Promise<ProjectTaskTabRead>;
  /** Per-project tasks with assignee + dependency edges. */
  list(projectId: string, opts?: { workOrderId?: string | 'none'; relatedTo?: TaskRelation; signal?: AbortSignal }): Promise<TaskWithRefs[]>;
  /** #2531: the open (not Done, not archived) tasks of one work order, with assignee and due date. */
  listOpenByWorkOrder(workOrderId: string, signal?: AbortSignal): Promise<TaskWithRefs[]>;
  /** #3282: how many live (not archived) tasks name one work order — the SPK Tasks tab's count. */
  countByWorkOrder(workOrderId: string): Promise<number>;
  /** Status + due date of live tasks across projects, one batched read (dashboard overdue counts). */
  listDueRows(projectIds: readonly string[], signal?: AbortSignal): Promise<TaskDueRow[]>;
  /** Dated live tasks due in [from, to), org-wide or one project — the calendar views (one read). */
  listCalendar(opts: { from: string; to: string; projectId?: string }): Promise<CalendarTask[]>;
  /** Tasks minuted out of one meeting (the /action seam, migration 0206). */
  listByMeeting(meetingId: string, signal?: AbortSignal): Promise<TaskWithRefs[]>;
  listByAssignee(userId: string, signal?: AbortSignal): Promise<MyTask[]>;
  /** One page of the signed-in person's own tasks, with exact counts and the filter choices. */
  listMyPage(input: MyTasksPageInput): Promise<MyTasksPage>;
  /** The task counts and first rows of the signed-in person's home, in one bounded read. */
  myHome(): Promise<HomeTasks>;
  /** A single task by id, or null when not found / not readable. */
  get(id: string): Promise<TaskWithRefs | null>;
  /** Several tasks by id in ONE read (#2106): the minutes' action items. Unreadable ids are simply absent. */
  listByIds(ids: readonly string[], projectId?: string): Promise<TaskWithRefs[]>;
  /** Create a task (org_id stamped by RLS, never sent). */
  create(input: TaskInput): Promise<TaskRow>;
  /** #2807: a task and its subtasks (or subtasks under `parentId`) in one save; see createTaskTree. */
  createTree(
    root: TaskInput | null,
    parentId: string | null,
    drafts: SubtaskDraft[],
    place: { project_id: string; milestone_id: string | null; task_group_id?: string | null },
  ): Promise<void>;
  /** Update structure fields (name/assignee/dates/status) — managers. */
  update(id: string, patch: TaskPatch, projectId?: string): Promise<void>;
  /** #1574: save / remove the planned dates of the whole project in one call; resolves to the number of tasks. */
  setBaseline(projectId: string): Promise<number>;
  clearBaseline(projectId: string): Promise<number>;
  /** Move a task and its whole branch in one all-or-nothing write; `patch` holds parent_task_id / milestone_id / task_group_id. */
  /** Sets the manual order: every id given takes its position in the array. */
  reorder(ids: string[]): Promise<void>;
  moveBranch(id: string, patch: Pick<TaskPatch, 'parent_task_id' | 'milestone_id' | 'task_group_id'>): Promise<void>;
  /** Update ONLY the status column — the assignee (Engineer own-task) path. */
  updateStatus(id: string, status: TaskStatus, projectId?: string | null): Promise<void>;
  /** Hard-delete a task (cascades dependencies). */
  delete(id: string, projectId?: string): Promise<void>;
  /** PMO-owned reversible soft archive. */
  archive(id: string, projectId?: string): Promise<void>;
  /** PMO-owned reversible unarchive. */
  unarchive(id: string, projectId?: string): Promise<void>;
  /** #2587: the live status of each task's linked record as the caller may see it, one read per page. */
  linkedRecords(taskIds: readonly string[]): Promise<Map<string, TaskLinkedRecord>>;
  /** #2587: the open task that follows a record, or null (create-from-record opens it, never offers a second). */
  findOpenForRecord(type: RecordLinkType, recordId: string): Promise<{ id: string; name: string; project_id: string | null } | null>;
  /** JOB-F17: the issue each task was made from (incident_tasks join), one batched read; a task with no issue is absent. */
  sourceIssues(taskIds: readonly string[]): Promise<Map<string, string>>;
  /** Add a dependency edge (taskId depends on dependsOnId). */
  addDependency(taskId: string, dependsOnId: string): Promise<void>;
  /** Remove a dependency edge. */
  removeDependency(taskId: string, dependsOnId: string): Promise<void>;
}
