import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import type { DashboardAcceptance, DashboardItem, DashboardLine } from '@/src/lib/workOrderDashboard';

export interface WorkOrderBoardProgress { lines: DashboardLine[]; items: DashboardItem[]; acceptances: DashboardAcceptance[] }

/**
 * Org-wide sets behind the work-order list's progress and discipline (#2805), in ONE request (migration 2891): the allocation
 * lines, only the contract lines some work order is allocated to (the rate weights progress, the discipline filters), and
 * confirmed acceptances with their lines (a Draft or Withdrawn one never counts toward progress, `deriveScopeProgress`).
 * Security invoker: the tables' own row rules scope every set; org_id is never sent.
 */
export async function getWorkOrderBoardProgress(): Promise<WorkOrderBoardProgress> {
  const { data, error } = await supabase.rpc('work_order_board_progress');
  if (error) throw new AppError(error.message, error.code);
  const sets = (data ?? {}) as Partial<WorkOrderBoardProgress>;
  return { lines: sets.lines ?? [], items: sets.items ?? [], acceptances: sets.acceptances ?? [] };
}
