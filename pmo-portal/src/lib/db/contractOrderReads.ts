import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages, fetchAllRowsByKeysetRanges } from '@/src/lib/pagedRead';
import type { TaskWithRefs } from './tasks';
import type { InstalledUsageWarning } from './materialRequests';
import type { WorkOrderCostVariationRow } from './subcontracts';

const TASK_SELECT = '*, assignee:profiles!tasks_assignee_id_fkey(id, full_name), dependencies:task_dependencies!task_dependencies_task_id_fkey(depends_on_id)';

/** The existing task scope, once for the order list; keyset paging retains every visible task. */
export async function listContractOrderTasks(ids: string[]): Promise<TaskWithRefs[]> {
  if (!ids.length) return [];
  const filter = <Q extends { in: (c: string, v: string[]) => Q; neq: (c: string, v: string) => Q; is: (c: string, v: null) => Q }>(q: Q) =>
    q.in('work_order_id', ids).neq('status', 'Done').is('archived_at', null).is('tombstoned_at', null);
  const rows = await fetchAllRowsByKeysetRanges(
    (after, limit, upTo, count) => {
      let q = filter(supabase.from('tasks').select(TASK_SELECT, count ? { count: 'planned' } : undefined)).order('id').limit(limit);
      if (after) q = q.gt('id', after);
      if (upTo) q = q.lte('id', upTo);
      return q;
    },
    (offset) => filter(supabase.from('tasks').select('id')).order('id').range(offset, offset),
  );
  return rows.map((row) => ({ ...row, assignee: row.assignee ?? null, dependencies: row.dependencies ?? [] }))
    .sort((a, b) => (a.end_date ?? '9999').localeCompare(b.end_date ?? '9999') || a.id.localeCompare(b.id));
}

export type ContractOrderAlerts = { warnings: Record<string, InstalledUsageWarning[]>; counts: Record<string, number> };
export async function listContractOrderAlerts(ids: string[]): Promise<ContractOrderAlerts> {
  const warnings: ContractOrderAlerts['warnings'] = {};
  const counts: ContractOrderAlerts['counts'] = {};
  if (!ids.length) return { warnings, counts };
  const rows = await fetchAllPages((from, to) => supabase.from('material_installed_usage_alerts')
    .select('id,work_order_id,kind,resolved_at,item_id,installed_qty,plan_qty,pct,stock_items(name,stock_units(code))')
    .in('work_order_id', ids).in('kind', ['installed_usage', 'issued_ahead'])
    .order('created_at').order('id').range(from, to));
  for (const r of rows) {
    if (r.kind === 'issued_ahead' && r.resolved_at === null) counts[r.work_order_id] = (counts[r.work_order_id] ?? 0) + 1;
    if (r.kind === 'installed_usage') {
      const group = warnings[r.work_order_id] ??= [];
      if (group.length < 200) group.push({ itemId: r.item_id, itemName: r.stock_items?.name ?? '', unit: r.stock_items?.stock_units?.code ?? '', installedQty: Number(r.installed_qty), planQty: Number(r.plan_qty), threshold: Number(r.pct) });
    }
  }
  return { warnings, counts };
}

type Variation = WorkOrderCostVariationRow & { work_order_id: string | null; requested_at: string };
export async function listContractOrderVariations(ids: string[]): Promise<Variation[]> {
  if (!ids.length) return [];
  return fetchAllPages((from, to) => supabase.from('po_variations')
    .select('id,number,status,amount,po_id,work_order_id,requested_at').in('work_order_id', ids)
    .order('requested_at').order('id').range(from, to));
}
