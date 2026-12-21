import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ProjectOrdersViewer } from '@/src/lib/routeQueries/useWorkOrders';
import { projectWorkOrdersQuery } from '@/src/lib/routeQueries/useWorkOrders';
import { validateTimesheetSpk, type WorkOrderRequirement } from './timesheetSpkRequirement';

/** The same RLS-scoped project order reads used by each row's picker; require a usable order. */
export function useTimesheetSpkRequirements(
  user: ProjectOrdersViewer | null | undefined,
  rows: Array<{ rowId?: string; projectId: string; attribution: { workOrderId: string | null } }>,
  enabled: boolean,
) {
  const projectIds = useMemo(() => [...new Set(rows.map((row) => row.projectId))].sort(), [rows]);
  const queries = useQueries({ queries: projectIds.map((id) => {
    const query = projectWorkOrdersQuery(user, id);
    return { ...query, enabled: enabled && query.enabled };
  }) });
  const requirements: Record<string, WorkOrderRequirement> = {};
  projectIds.forEach((id, index) => {
    const query = queries[index];
    requirements[id] = !enabled || query.isError || query.isFetching || !query.isSuccess || !Array.isArray(query.data)
      ? 'unknown' : query.data.some((order) => order.status !== 'Cancelled') ? 'required' : 'optional';
  });
  return { requirements, ...validateTimesheetSpk(rows, requirements) };
}
