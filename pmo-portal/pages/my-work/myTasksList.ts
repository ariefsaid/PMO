import type { MyTask, MyTasksPageInput } from '@/src/lib/db/tasks';
import { textMatches } from './listSearch';

export const MY_TASKS_LIST_ID = 'my-tasks';

/** The task search also covers the project's contractual name, which the row does not display. */
export function myTaskSearchMatches(task: MyTask, query: string): boolean {
  return textMatches([task.name, task.project_name, task.project_contractual_name, task.work_order_name], query);
}

/** AC-IFW-TASKS-01: True when a task is overdue (past due date, not Done/Blocked-complete). */
export function isOverdueTask(task: { end_date: string | null; status: string }, today: string): boolean {
  return Boolean(task.end_date && task.end_date < today && task.status !== 'Done');
}

/** Every task that matches, for the export. The page itself is filtered by the database, by the same rules (3173). */
export function myTasksMatching(tasks: readonly MyTask[], input: Omit<MyTasksPageInput, 'page' | 'pageSize'>): MyTask[] {
  const { queue, status, priority, workOrder, dueBy, today, search = '' } = input;
  const project = tasks.some((task) => task.project_id === input.project) ? input.project : undefined;
  return tasks.filter((task) => {
    if (workOrder && (workOrder === 'none' ? task.work_order_id != null : task.work_order_id !== workOrder)) return false;
    if (project && task.project_id !== project) return false;
    if (status && task.status !== status) return false;
    if (priority && task.priority !== priority) return false;
    const isCompleted = task.status === 'Done';
    if (queue === 'completed' ? !isCompleted : isCompleted) return false;
    // M6: the Overdue queue is every open task past its deadline — the set a manager chases.
    if (queue === 'overdue' && !isOverdueTask(task, today)) return false;
    if (dueBy && !isCompleted && !(task.end_date !== null && task.end_date <= dueBy)) return false;
    return myTaskSearchMatches(task, search);
  });
}
