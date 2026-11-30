import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import type { CostDiscipline } from './workOrderCosts';
import { wireValidator } from '@/src/lib/wireDoc';

export interface ProjectOrdersTableRead {
  rows: DashboardRow[];
  disciplines: CostDiscipline[];
  costError: boolean;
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
  };
}
export async function readProjectOrdersTable(projectId: string, billing: boolean, cost: boolean): Promise<ProjectOrdersTableRead> {
  const { data, error } = await supabase.rpc('project_orders_table', { p_project_id: projectId, p_billing: billing, p_cost: cost });
  if (error) throw new AppError(error.message, error.code);
  const read = v.rec(data, 'table');
  return {
    rows: v.arr(read.rows, 'rows').map(parseRow),
    disciplines: v.arr(read.disciplines, 'disciplines').map(value => {
      const d = v.rec(value, 'discipline');
      return { id: v.str(d.id, 'discipline.id'), code: v.str(d.code, 'discipline.code'), name: v.str(d.name, 'discipline.name') };
    }),
    costError: v.bool(read.costError, 'costError'),
  };
}
