import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { repositories } from '@/src/lib/repositories';

/** The stage names of the work order's lines on the work date, by work order line id. Names only. Read when a line opens for editing, not before. */
export function useItemStages(workOrderId: string, workDate: string, enabled: boolean) {
  return useOrgQuery(['dsr-item-stages', workOrderId, workDate], () => repositories.dailySiteReport.listItemStages(workOrderId, workDate), { staleness: 'live', enabled });
}
