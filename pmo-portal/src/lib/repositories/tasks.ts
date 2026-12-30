/** Task repository implementation (ADR-0017 seam). */
import {
  listTasks,
  listOpenTasksByWorkOrder,
  countTasksByWorkOrder,
  listTaskDueRows,
  listCalendarTasks,
  listTasksByMeeting,
  listTasksByIds,
  listMyTasks,
  listMyTasksPage,
  getMyHomeTasks,
  getTask,
  createTask,
  createTaskTree,
  updateTask,
  moveTaskBranch,
  reorderTasks,
  setProjectBaseline,
  clearProjectBaseline,
  updateTaskStatus,
  deleteTask,
  archiveTask,
  unarchiveTask,
  addDependency,
  removeDependency,
  taskLinkedRecords,
  findOpenTaskForRecord,
  sourceIssuesOfTasks,
} from '@/src/lib/db/tasks';
import { wrap } from './repositoryErrors';
import type { supabase } from '@/src/lib/supabase/client';
import { listProjectTaskTab } from '@/src/lib/db/projectTaskTab';
import type { TaskRepository } from './contracts/tasks';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';

export const sessionTaskReads = {
  listByAssignee: (client: typeof supabase, userId: string) => wrap(() => listMyTasks(userId, client)),
  listMyPage: (client: typeof supabase, input: MyTasksPageInput) => wrap(() => listMyTasksPage(input, client)),
  myHome: (client: typeof supabase) => wrap(() => getMyHomeTasks(client)),
};

export const taskRepository: TaskRepository = {
  listTab: (projectId) => wrap(() => listProjectTaskTab(projectId)),
  list: (projectId, opts) => wrap(() => (opts ? listTasks(projectId, opts) : listTasks(projectId))),
  listOpenByWorkOrder: (workOrderId, signal) => wrap(() => listOpenTasksByWorkOrder(workOrderId, signal)),
  countByWorkOrder: (workOrderId) => wrap(() => countTasksByWorkOrder(workOrderId)),
  listDueRows: (projectIds, signal) => wrap(() => listTaskDueRows(projectIds, signal)),
  listCalendar: (opts) => wrap(() => listCalendarTasks(opts)),
  listByMeeting: (meetingId, signal) => wrap(() => listTasksByMeeting(meetingId, signal)),
  listByIds: (ids, projectId) => wrap(() => listTasksByIds(ids, projectId)),
  listByAssignee: (userId, signal) => wrap(() => signal ? listMyTasks(userId, undefined, signal) : listMyTasks(userId)),
  listMyPage: (input) => wrap(() => listMyTasksPage(input)),
  myHome: () => wrap(() => getMyHomeTasks()),
  get: (id) => wrap(() => getTask(id)),
  create: (input) => wrap(() => createTask(input)),
  createTree: (root, parentId, drafts, place) => wrap(() => createTaskTree(root, parentId, drafts, place)),
  update: (id, patch, projectId) =>
    wrap(() => (projectId === undefined ? updateTask(id, patch) : updateTask(id, patch, projectId))),
  reorder: (ids) => wrap(() => reorderTasks(ids)),
  setBaseline: (projectId) => wrap(() => setProjectBaseline(projectId)),
  clearBaseline: (projectId) => wrap(() => clearProjectBaseline(projectId)),
  moveBranch: (id, patch) => wrap(() => moveTaskBranch(id, patch)),
  updateStatus: (id, status, projectId) =>
    wrap(() => (projectId === undefined ? updateTaskStatus(id, status) : updateTaskStatus(id, status, projectId))),
  delete: (id, projectId) => wrap(() => (projectId === undefined ? deleteTask(id) : deleteTask(id, projectId))),
  archive: (id, projectId) => wrap(() => (projectId === undefined ? archiveTask(id) : archiveTask(id, projectId))),
  unarchive: (id, projectId) =>
    wrap(() => (projectId === undefined ? unarchiveTask(id) : unarchiveTask(id, projectId))),
  linkedRecords: (taskIds) => wrap(() => taskLinkedRecords(taskIds)),
  findOpenForRecord: (type, recordId) => wrap(() => findOpenTaskForRecord(type, recordId)),
  sourceIssues: (taskIds) => wrap(() => sourceIssuesOfTasks(taskIds)),
  addDependency: (taskId, dependsOnId) => wrap(() => addDependency(taskId, dependsOnId)),
  removeDependency: (taskId, dependsOnId) => wrap(() => removeDependency(taskId, dependsOnId)),
};
