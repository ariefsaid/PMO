import { invalidateTaskProjections } from './taskQueryKeys';
import { useEffect } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgToday } from './useOrgToday';
import type { HomeTasks, MyTask, MyTasksPage, MyTasksPageInput, TaskStatus } from '@/src/lib/db/tasks';
import { repositories } from '@/src/lib/repositories';
import { homeTasksQuery, myTasksPageQuery, myTasksQuery } from '@/src/lib/routeQueries/useMyTasks';
import { toAppError } from '@/src/lib/appError';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';
export type { MyTask } from '@/src/lib/db/tasks';

/**
 * B-1: own-assigned cross-project task list.
 * Org-scoped by RLS (no org_id needed client-side); assignee-scoped by the
 * server-side eq('assignee_id', userId) filter. Disabled until userId is known.
 */
export function useMyTasks(enabled = true) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id;
  const orgId = currentUser?.org_id;
  return useQuery<MyTask[]>({
    ...myTasksQuery(orgId, userId),
    enabled: enabled && Boolean(userId) && Boolean(orgId),
  });
}

/** The one task read of a home: every card that counts or lists tasks shares it (#2970). */
export function useHomeTasks(enabled = true) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id;
  const orgId = currentUser?.org_id;
  const on = enabled && Boolean(userId) && Boolean(orgId);
  const query = useQuery<HomeTasks>({ ...homeTasksQuery(orgId, userId), enabled: on });
  // The database decides the day. After the organisation's midnight an open home asks again.
  const today = useOrgToday();
  const { refetch } = query;
  const answeredFor = query.data?.today;
  useEffect(() => {
    if (on && answeredFor && answeredFor < today) void refetch({ cancelRefetch: false });
  }, [on, answeredFor, today, refetch]);
  return query;
}

/** One page of the person's own tasks, filtered and counted by the database, however long their history is (#2970). */
export function useMyTasksPage(input: MyTasksPageInput) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id;
  const orgId = currentUser?.org_id;
  return useQuery<MyTasksPage>({
    ...myTasksPageQuery(orgId, userId, input),
    enabled: Boolean(userId) && Boolean(orgId),
    // The last page stays on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

/**
 * Status mutation for an Engineer's own task — routed through the task repository so this write
 * inherits the ADR-0056 `routeTaskWrite()` seam + pending-push behavior instead of bypassing
 * `dispatchTaskCommand` when the org's `tasks` domain is externally-owned (AC-CUA-001/060/061).
 * PMO-owned orgs (the fail-closed default) keep the exact pre-P1 direct-DAL path (assignee-only
 * column-pinned RLS, migration 0016).
 */
export function useMyTaskMutations() {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const invalidate = (_data: unknown, vars: { projectId?: string | null }) => invalidateTaskProjections(qc, orgId, vars.projectId);

  const updateStatus = useMutation({
    mutationFn: async ({ id, status, projectId }: { id: string; status: TaskStatus; projectId?: string | null }) => {
      try {
        await repositories.task.updateStatus(id, status, projectId);
      } catch (err) {
        throw toAppError(err);
      }
    },
    onSuccess: (data, vars) => {
      invalidate(data, vars);
      if (vars.status === 'Done') safeTrack(() => trackJobDone('CF-PM-6'));
      safeTrack(() => trackJobDone('ENG-11'));
    },
  });

  return { updateStatus };
}
