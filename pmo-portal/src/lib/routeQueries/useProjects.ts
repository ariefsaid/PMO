import { repositories } from '../repositories';
import { projectKeys } from '@/src/hooks/projectQueryKeys';

export const projectsQuery = (orgId: string | undefined) => ({
  queryKey: projectKeys.all(orgId),
  queryFn: () => repositories.project.list(),
  enabled: Boolean(orgId),
});

export const projectQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: projectKeys.detail(orgId, id),
  queryFn: () => repositories.project.getWithRefs(id!),
  enabled: Boolean(orgId && id),
});
