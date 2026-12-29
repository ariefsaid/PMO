import { parsePageParam } from '@/src/hooks/usePageParam';
import { parsePageSize } from '@/src/hooks/usePageSize';
import type { MyTasksPageInput, TaskPriority, TaskStatus } from '@/src/lib/db/tasks';

export const MY_TASKS_PAGE_SIZE = 50;
export const MY_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
export const MY_TASK_PRIORITIES: TaskPriority[] = ['Urgent', 'High', 'Normal', 'Low'];

/** Sunday of the week `day` (ISO YYYY-MM-DD) belongs to — the figure's due-by bound (Mon-based week). */
function weekEndDate(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const local = new Date(year, month - 1, date);
  const weekday = local.getDay();
  local.setDate(local.getDate() + (weekday === 0 ? 0 : 7 - weekday));
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

/** What the My Tasks address asks for. The page and the read that starts before it share this, so they share one cache key. */
export function myTasksPageInput(params: URLSearchParams, today: string): MyTasksPageInput {
  const queue = params.get('queue');
  const workOrder = params.get('wo');
  return {
    queue: queue === 'completed' || queue === 'overdue' ? queue : 'open',
    status: MY_TASK_STATUSES.find((status) => status === params.get('status')),
    priority: MY_TASK_PRIORITIES.find((priority) => priority === params.get('priority')),
    workOrder: workOrder && workOrder !== 'all' ? workOrder : undefined,
    project: params.get('project') || undefined,
    // #1461 due=week: open tasks due by the end of this week (the dashboard figure's counted set).
    dueBy: params.get('due') === 'week' && today ? weekEndDate(today) : undefined,
    search: params.get('q')?.trim() || undefined,
    today,
    page: parsePageParam(params.get('page') ?? ''),
    pageSize: parsePageSize(params.get('pageSize') ?? '', MY_TASKS_PAGE_SIZE),
  };
}
