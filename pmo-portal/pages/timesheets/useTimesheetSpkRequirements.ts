import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ProjectOrdersViewer } from '@/src/lib/routeQueries/useWorkOrders';
import { projectsWorkOrderStatusesQuery } from '@/src/lib/routeQueries/useWorkOrders';
import { validateTimesheetSpk, type WorkOrderRequirement } from './timesheetSpkRequirement';

/** Use the picker's RLS-scoped reads, and require an order only when one can take new costs. */
export function useTimesheetSpkRequirements(
  user: ProjectOrdersViewer | null | undefined,
  rows: Array<{ rowId?: string; projectId: string; attribution: { workOrderId: string | null } }>,
  enabled: boolean,
) {
  const projectIds = useMemo(() => [...new Set(rows.map((row) => row.projectId))].sort(), [rows]);
  // One read for every project of the week, not one per project.
  const query = useQuery({ ...projectsWorkOrderStatusesQuery(user, projectIds), enabled: enabled && projectIds.length > 0 && Boolean(user?.org_id) });
  const requirements: Record<string, WorkOrderRequirement> = {};
  const ordersByProject: Record<string, Array<{ id: string; status: string }>> = {};
  // A cached list may be outdated while its refresh is in flight; it cannot choose a default.
  const settled = enabled && query.isSuccess && !query.isFetching;
  for (const id of projectIds) {
    const orders = query.data?.[id];
    if (settled && Array.isArray(orders)) ordersByProject[id] = orders;
    requirements[id] = !settled || !Array.isArray(orders)
      ? 'unknown' : orders.some((order) => order.status !== 'Cancelled') ? 'required' : 'optional';
  }
  return { requirements, ordersByProject, ...validateTimesheetSpk(rows, requirements) };
}
