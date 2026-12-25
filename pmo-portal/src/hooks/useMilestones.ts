import { invalidateTaskProjections } from './taskQueryKeys';
import { projectKeys } from './projectQueryKeys';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { MilestoneInput, MilestonePatch } from '@/src/lib/db/milestones';
import { milestonesQuery } from '@/src/lib/routeQueries/projectArea';
import { useAuth } from '@/src/auth/useAuth';
import { useContractBatchPending } from './useContractBatch';

/**
 * Org-scoped, per-project milestone list over the repository seam (ADR-0017).
 * queryKey includes org_id (tenant scope) + project_id (the parent).
 * Disabled until both org + project are known.
 */
export function useMilestones(projectId: string, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const batchPending = useContractBatchPending(projectId);
  return useQuery({
    ...milestonesQuery(orgId, projectId),
    enabled: enabled && Boolean(orgId) && Boolean(projectId) && !batchPending,
  });
}

interface CreateMilestoneArgs {
  input: MilestoneInput;
}
interface UpdateMilestoneArgs {
  id: string;
  patch: MilestonePatch;
}
interface SetTaskMilestoneArgs {
  taskId: string;
  milestoneId: string | null;
}

/**
 * Milestone create / update / delete + task-milestone assignment mutations.
 * Each mutation invalidates: milestones, tasks (milestone change re-groups tasks),
 * and projects-delivery (chip refresh). The ['projects'] key is intentionally
 * omitted — ['projects-delivery'] already keeps delivery chips current.
 */
export function useMilestoneMutations(projectId: string) {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: projectKeys.milestoneDates(orgId) });
    void qc.invalidateQueries({ queryKey: ['milestones', orgId, projectId] });
    void qc.invalidateQueries({ queryKey: ['tasks', orgId, projectId] });
    void qc.invalidateQueries({ predicate: q => q.queryKey[0] === 'projects-delivery' && q.queryKey[2] === orgId });
    void qc.invalidateQueries({ queryKey: ['projects-money', orgId, 'list-health'] });
  };

  const create = useMutation({
    mutationFn: ({ input }: CreateMilestoneArgs) =>
      repositories.milestone.create(input, projectId),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: UpdateMilestoneArgs) =>
      repositories.milestone.update(id, patch),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => repositories.milestone.delete(id),
    onSuccess: invalidate,
  });

  const setTaskMilestone = useMutation({
    mutationFn: ({ taskId, milestoneId }: SetTaskMilestoneArgs) =>
      repositories.milestone.setTaskMilestone(taskId, milestoneId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: projectKeys.milestoneDates(orgId) });
      invalidateTaskProjections(qc, orgId, projectId);
    },
  });

  return { create, update, remove, setTaskMilestone };
}
