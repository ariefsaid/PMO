import type { MyTask, MyTasksPage, MyTasksPageInput } from '@/src/lib/db/tasks';
import { isOverdueTask, myTasksMatching } from '@/pages/my-work/myTasksList';

/** Late tasks first, then by due date; undated tasks last. A tie keeps the read's order. */
const byUrgency = (today: string) => (a: MyTask, b: MyTask) => {
  const late = Number(isOverdueTask(b, today)) - Number(isOverdueTask(a, today));
  if (late) return late;
  if (a.end_date === b.end_date) return 0;
  return !a.end_date ? 1 : !b.end_date ? -1 : a.end_date.localeCompare(b.end_date);
};
const choices = (pairs: Array<[string | null | undefined, string | null | undefined]>) =>
  [...new Map(pairs.filter(([id, name]) => id && name) as Array<[string, string]>)].map(([id, name]) => ({ id, name }));

/** What `my_tasks_page` answers for a person who holds these tasks. The rules themselves are proven in pgTAP 3173. */
export function answerMyTasksPage(tasks: readonly MyTask[], input: MyTasksPageInput): MyTasksPage {
  const kept = myTasksMatching(tasks, input).sort(byUrgency(input.today));
  const start = (input.page - 1) * input.pageSize;
  const rows = kept.slice(start, start + input.pageSize);
  const onPage = new Set(rows.map((task) => task.project_id));
  return {
    total: kept.length,
    late: kept.filter((task) => isOverdueTask(task, input.today)).length,
    all: tasks.length,
    open: tasks.filter((task) => task.status !== 'Done').length,
    done: tasks.filter((task) => task.status === 'Done').length,
    projects: choices(tasks.map((task) => [task.project_id, task.project_name])),
    workOrders: choices(tasks.map((task) => [task.work_order_id, task.work_order_name])),
    // The tasks are already in order, so a project ranks by its first one.
    projectOrder: [...new Set(kept.map((task) => task.project_id))].filter((id) => onPage.has(id)),
    rows,
  };
}

/** Turn a mocked full-list query into the mocked page query, so a test keeps stating the person's tasks as a plain list. */
export function mockMyTasksPage<Q extends { data?: unknown }>(query: Q, input: MyTasksPageInput) {
  return { ...query, data: query.data ? answerMyTasksPage(query.data as MyTask[], input) : undefined };
}
