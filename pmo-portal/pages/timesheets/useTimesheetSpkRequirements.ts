import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ProjectOrdersViewer } from '@/src/lib/routeQueries/useWorkOrders';
import { projectWorkOrdersQuery } from '@/src/lib/routeQueries/useWorkOrders';
import { validateTimesheetSpk, type WorkOrderRequirement } from './timesheetSpkRequirement';

/** Use the picker's RLS-scoped reads, and require an order only when one can take new costs. */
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
  const ordersByProject: Record<string, Array<{ id: string; status: string }>> = {};
  projectIds.forEach((id, index) => {
    const query = queries[index];
    // A cached list may be outdated while its refresh is in flight; it cannot choose a default.
    if (enabled && query.isSuccess && !query.isFetching && Array.isArray(query.data)) ordersByProject[id] = query.data;
    requirements[id] = !enabled || query.isError || query.isFetching || !query.isSuccess || !Array.isArray(query.data)
      ? 'unknown' : query.data.some((order) => order.status !== 'Cancelled') ? 'required' : 'optional';
  });
  return { requirements, ordersByProject, ...validateTimesheetSpk(rows, requirements) };
}
