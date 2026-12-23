import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { invalidateTaskProjections } from './taskQueryKeys';

/** Writes a project's manual task order. A failed write also refreshes: the usual cause is a task that has gone. */
export function useReorderTasks(projectId: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return useMutation({
    mutationFn: (ids: string[]) => repositories.task.reorder(ids),
    // The save ends when the new order is read back, not before: a second move made from the old order would undo this one.
    onSettled: () => {
      invalidateTaskProjections(qc, orgId, projectId);
      return qc.invalidateQueries({ queryKey: ['tasks', orgId, projectId] }, { cancelRefetch: false });
    },
  });
}
