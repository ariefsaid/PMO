import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import { PAGE_SCAN_SIZE } from '@/src/lib/pagedRead';
import type { TaskWithRefs } from './tasks';
import type { TaskGroupRow } from './taskGroups';
import type { WorkOrderRow } from './workOrders';

export interface ProjectTaskTabRead {
  tasks: TaskWithRefs[];
  groups: TaskGroupRow[];
  orders: Pick<WorkOrderRow, 'id' | 'wo_number' | 'title' | 'status' | 'created_at'>[];
}

/** Left embeds preserve tasks and empty groups when work-order RLS yields no rows. */
export async function listProjectTaskTab(projectId: string): Promise<ProjectTaskTabRead> {
  const result: ProjectTaskTabRead = { tasks: [], groups: [], orders: [] };
  for (let from = 0; ; from += PAGE_SCAN_SIZE) {
    const { data, error } = await supabase.from('projects')
      .select('id,tasks:tasks!tasks_project_id_fkey(*,assignee:profiles!tasks_assignee_id_fkey(id,full_name),dependencies:task_dependencies!task_dependencies_task_id_fkey(depends_on_id),task_group:task_groups!tasks_task_group_id_fkey(milestone_id,archived_at)),groups:task_groups!task_groups_project_id_fkey(*),orders:work_orders!work_orders_project_id_fkey(id,wo_number,title,status,created_at)')
      .eq('id', projectId)
      .is('tasks.tombstoned_at', null)
      .order('created_at', { referencedTable: 'tasks', ascending: true })
      .order('id', { referencedTable: 'tasks', ascending: true })
      .order('sort_order', { referencedTable: 'groups', ascending: true })
      .order('created_at', { referencedTable: 'groups', ascending: true })
      .limit(500, { referencedTable: 'groups' })
      .order('id', { referencedTable: 'orders', ascending: true })
      .range(from, from + PAGE_SCAN_SIZE - 1, { referencedTable: 'tasks' })
      .range(from, from + PAGE_SCAN_SIZE - 1, { referencedTable: 'orders' });
    if (error) throw new AppError(error.message, error.code);
    const page = data?.[0];
    if (!page) break;
    const tasks = page.tasks ?? [];
    const orders = page.orders ?? [];
    if (from === 0) result.groups = page.groups ?? [];
    result.tasks.push(...tasks.map(t => ({ ...t, assignee: t.assignee ?? null, dependencies: t.dependencies ?? [] })));
    result.orders.push(...orders);
    if (tasks.length < PAGE_SCAN_SIZE && orders.length < PAGE_SCAN_SIZE) break;
  }
  result.orders.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return result;
}
