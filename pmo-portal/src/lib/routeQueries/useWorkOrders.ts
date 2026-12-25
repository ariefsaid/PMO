import { repositories } from '../repositories';
import type { Profile } from '@/src/auth/AuthContext';

export const projectWorkOrdersQuery = (user: ProjectOrdersViewer | null | undefined, projectId: string) => ({
  queryKey: ['work-orders', user?.org_id, projectId, user?.id, user?.role, user?.manager_id],
  queryFn: () => repositories.workOrder.list(projectId),
  enabled: Boolean(user?.org_id) && Boolean(projectId),
});

/** One project's orders as names only. Under `['work-orders', orgId]`, so each work-order invalidation refetches it. */
export const projectWorkOrderNamesQuery = (user: ProjectOrdersViewer | null | undefined, projectId: string) => ({
  queryKey: ['work-orders', user?.org_id, 'names', projectId, user?.id, user?.role, user?.manager_id],
  queryFn: () => repositories.workOrder.listNames(projectId),
  enabled: Boolean(user?.org_id) && Boolean(projectId),
});

/** One read of every order's status for several projects. Under `['work-orders', orgId]`, so each work-order invalidation refetches it. */
export const projectsWorkOrderStatusesQuery = (user: ProjectOrdersViewer | null | undefined, projectIds: string[]) => ({
  queryKey: ['work-orders', user?.org_id, 'statuses', [...projectIds].sort().join(','), user?.id, user?.role, user?.manager_id],
  queryFn: () => repositories.workOrder.listStatusesByProject(projectIds),
  enabled: Boolean(user?.org_id) && projectIds.length > 0,
});

export type ProjectOrdersViewer = Pick<Profile, 'org_id' | 'id' | 'role' | 'manager_id'>;
