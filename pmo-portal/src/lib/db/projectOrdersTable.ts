import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import type { CostDiscipline } from './workOrderCosts';
import type { WorkOrderListEntry } from './workOrderLists';

export interface ProjectOrdersTableLists {
  areas: WorkOrderListEntry[];
  groups: WorkOrderListEntry[];
  liveAreas: WorkOrderListEntry[];
  liveGroups: WorkOrderListEntry[];
  hasLists: boolean;
}
import { wireValidator } from '@/src/lib/wireDoc';

export interface ProjectOrdersTableRead {
  rows: DashboardRow[];
  disciplines: CostDiscipline[];
  costError: boolean;
  lists: ProjectOrdersTableLists;
}
const v = wireValidator('Project orders table');
function parseRow(value: unknown): DashboardRow {
  const r = v.rec(value, 'row');
  const b = r.billing == null ? null : v.rec(r.billing, 'billing');
  const c = r.cost == null ? null : v.rec(r.cost, 'cost');
  return {
    id: v.str(r.id, 'id'), wo_number: v.strOrNull(r.wo_number, 'wo_number'), title: v.str(r.title, 'title'),
    status: v.oneOf(r.status, ['Draft', 'Issued', 'Closed', 'Cancelled'] as const, 'status'),
    project_id: v.str(r.project_id, 'project_id'), project_name: v.strOrNull(r.project_name, 'project_name'),
    end_date: v.strOrNull(r.end_date, 'end_date'),
    disciplineIds: v.arr(r.disciplineIds, 'disciplineIds').map(d => v.str(d, 'disciplineId')),
    progress: v.numOrNull(r.progress, 'progress'),
    billing: b ? { currency: v.str(b.currency, 'billing.currency'), invoiced: v.num(b.invoiced, 'billing.invoiced'),
      orderNet: v.num(b.orderNet, 'billing.orderNet'), complete: v.bool(b.complete, 'billing.complete') } : null,
    cost: c ? { currency: v.str(c.currency, 'cost.currency'), direct: v.moneyOrNull(c.direct, 'cost.direct'),
      plan: v.moneyOrNull(c.plan, 'cost.plan') } : null,
    openSteps: v.int(r.openSteps, 'openSteps', { min: 0 }), late: v.int(r.late, 'late', { min: 0 }),
    openTaskCount: v.int(r.openTaskCount, 'openTaskCount', { min: 0 }),
  };
}
function parseList(value: unknown, kind: 'area' | 'group'): WorkOrderListEntry {
  const row = v.rec(value, `${kind} list entry`);
  return {
    id: v.str(row.id, `${kind}.id`), code: v.str(row.code, `${kind}.code`), name: v.str(row.name, `${kind}.name`),
    archived_at: v.strOrNull(row.archived_at, `${kind}.archived_at`),
    ...(kind === 'area' ? { description: v.strOrNull(row.description, 'area.description') } : {}),
  };
}
function sortEntries(entries: WorkOrderListEntry[]): WorkOrderListEntry[] {
  return entries.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}
export async function readProjectOrdersTable(projectId: string, billing: boolean, cost: boolean): Promise<ProjectOrdersTableRead> {
  const { data, error } = await supabase.rpc('project_orders_table', { p_project_id: projectId, p_billing: billing, p_cost: cost });
  if (error) throw new AppError(error.message, error.code);
  const read = v.rec(data, 'table');
  const areas = sortEntries(v.arr(read.areas, 'areas').map((entry) => parseList(entry, 'area')));
  const groups = sortEntries(v.arr(read.groups, 'groups').map((entry) => parseList(entry, 'group')));
  const liveAreas = areas.filter((entry) => !entry.archived_at);
  const liveGroups = groups.filter((entry) => !entry.archived_at);
  return {
    rows: v.arr(read.rows, 'rows').map(parseRow),
    disciplines: v.arr(read.disciplines, 'disciplines').map(value => {
      const d = v.rec(value, 'discipline');
      return { id: v.str(d.id, 'discipline.id'), code: v.str(d.code, 'discipline.code'), name: v.str(d.name, 'discipline.name') };
    }),
    costError: v.bool(read.costError, 'costError'),
    lists: { areas, groups, liveAreas, liveGroups, hasLists: liveAreas.length > 0 || liveGroups.length > 0 },
  };
}
