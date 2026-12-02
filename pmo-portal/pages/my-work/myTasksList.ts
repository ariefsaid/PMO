import type { MyTask, TaskPriority, TaskStatus } from '@/src/lib/db/tasks';
import { textMatches } from './listSearch';

export const MY_TASKS_LIST_ID = 'my-tasks';
export const MY_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
export const MY_TASK_PRIORITIES: TaskPriority[] = ['Urgent', 'High', 'Normal', 'Low'];

/** The task search also covers the project's contractual name, which the row does not display. */
export function myTaskSearchMatches(task: MyTask, query: string): boolean {
  return textMatches([task.name, task.project_name, task.project_contractual_name, task.work_order_name], query);
}
