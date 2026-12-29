import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { PAGE_SCAN_SIZE } from '@/src/lib/pagedRead';
import type { ProjectTabTask } from './tasks';
import type { TaskGroupRow } from './taskGroups';
import type { WorkOrderRow } from './workOrders';

export interface ProjectTaskTabRead {
  tasks: ProjectTabTask[];
  groups: TaskGroupRow[];
  orders: Pick<WorkOrderRow, 'id' | 'wo_number' | 'title' | 'status' | 'created_at'>[];
  /** task id -> the issue it was made from (incident_tasks.task_id is unique, so one embedded row at most). */
  sourceIssues: Map<string, string>;
}

/** Left embeds preserve tasks and empty groups when work-order RLS yields no rows. */
export async function listProjectTaskTab(projectId: string): Promise<ProjectTaskTabRead> {
  const result: ProjectTaskTabRead = { tasks: [], groups: [], orders: [], sourceIssues: new Map() };
  for (let from = 0; ; from += PAGE_SCAN_SIZE) {
    const { data, error } = await supabase.from('projects')
      .select('id,tasks:tasks!tasks_project_id_fkey(id,project_id,org_id,name,status,assignee_id,start_date,end_date,milestone_id,task_group_id,parent_task_id,description,priority,meeting_id,work_order_id,work_order_check,sort_order,proof_required,procurement_id,expense_claim_id,material_request_id,closed_by_record_type,closed_by_record_status,closed_by_record_at,completed_at,created_at,created_by,archived_at,tombstoned_at,baseline_start,baseline_end,baseline_set_at,percent_complete,baseline_author:profiles!tasks_baseline_set_by_fkey(full_name),assignee:profiles!tasks_assignee_id_fkey(id,full_name),dependencies:task_dependencies!task_dependencies_task_id_fkey(depends_on_id),task_group:task_groups!tasks_task_group_id_fkey(milestone_id,archived_at),source_issue:incident_tasks!incident_tasks_task_id_fkey(incident_id)),groups:task_groups!task_groups_project_id_fkey(id,project_id,org_id,name,milestone_id,sort_order,created_at,archived_at,work_order_id,procurement_id,progress_claim_id,source_record_id,source_template_id,source_template_name),orders:work_orders!work_orders_project_id_fkey(id,wo_number,title,status,created_at)')
      .eq('id', projectId)
      .is('tasks.tombstoned_at', null)
      .order('created_at', { referencedTable: 'tasks', ascending: true })
      .order('id', { referencedTable: 'tasks', ascending: true })
      .order('sort_order', { referencedTable: 'groups', ascending: true })
      .order('created_at', { referencedTable: 'groups', ascending: true })
      .order('id', { referencedTable: 'groups', ascending: true })
      .order('id', { referencedTable: 'orders', ascending: true })
      .range(from, from + PAGE_SCAN_SIZE - 1, { referencedTable: 'tasks' })
      .range(from, from + PAGE_SCAN_SIZE - 1, { referencedTable: 'groups' })
      .range(from, from + PAGE_SCAN_SIZE - 1, { referencedTable: 'orders' });
    if (error) throw toAppError(error);
    const page = data?.[0];
    if (!page) break;
    const tasks = page.tasks ?? [];
    const orders = page.orders ?? [];
    const groups = page.groups ?? [];
    result.groups.push(...groups);
    for (const { source_issue, ...task } of tasks) {
      if (source_issue?.incident_id) result.sourceIssues.set(task.id, source_issue.incident_id);
      result.tasks.push({ ...task, assignee: task.assignee ?? null, dependencies: task.dependencies ?? [] });
    }
    result.orders.push(...orders);
    if (tasks.length < PAGE_SCAN_SIZE && orders.length < PAGE_SCAN_SIZE && groups.length < PAGE_SCAN_SIZE) break;
  }
  result.orders.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return result;
}
