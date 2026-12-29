import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { usePackEarnedBilled } from '@/src/hooks/useEarnedBilled';

/**
 * The reads behind the table, one place: the organisation switch, then one read with the earned rows, the project names and
 * the plan-versus-actual roll-ups (#3356).
 */
export function useManagementPackEarned() {
  const may = usePermission();
  const canView = may('view', 'workOrderPlan');
  const setting = useOrgSwitch('disciplineProfit', canView);
  const on = canView && setting.data === true;
  const read = usePackEarnedBilled(on);
  return { on, read, rows: read.data?.rows ?? [] };
}
