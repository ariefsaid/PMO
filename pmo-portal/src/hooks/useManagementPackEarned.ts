import { useMemo } from 'react';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { usePackEarned, usePackRollups } from '@/src/hooks/useEarnedBilled';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';

/**
 * The reads behind the table, one place, so the page can START them with its own first read instead of after it: the
 * switch, the earned rows and the plan-versus-actual roll-ups are a chain (each needs the one before), and the table only
 * mounts once the pack has loaded. The page calls this at the top; the table calls it again and shares every read.
 */
export function useManagementPackEarned() {
  const may = usePermission();
  const canView = may('view', 'workOrderPlan');
  const setting = useOrgSwitch('disciplineProfit', canView);
  const on = canView && setting.data === true;
  const earned = usePackEarned(on);
  // Only the names are shown: the picker rows (id and name) are the same projects without the full row and joins.
  const projects = useProjectPickerOptions(on);
  const rows = useMemo(() => earned.data ?? [], [earned.data]);
  const projectIds = useMemo(() => [...new Set(rows.map((r) => r.projectId))].sort(), [rows]);
  const rollups = usePackRollups(projectIds, on && projectIds.length > 0);
  return { on, earned, projects, rows, projectIds, rollups };
}

