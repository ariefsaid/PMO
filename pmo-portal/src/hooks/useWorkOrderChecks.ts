import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';

/** The live tasks on one work order that are marked as checks (Done included), oldest first (#2898). A plain work task is not one (#3847). */
export function useWorkOrderChecks(projectId: string, workOrderId: string) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    // Under ['tasks', org, project] so every task write on the project refreshes it.
    queryKey: ['tasks', orgId, projectId, 'work-order-checks', workOrderId],
    queryFn: async ({ signal }: { signal: AbortSignal }) => (await repositories.task.list(projectId, { workOrderId, signal })).filter((task) => task.work_order_check && !task.archived_at),
    enabled: Boolean(orgId) && Boolean(projectId) && Boolean(workOrderId),
  });
}
