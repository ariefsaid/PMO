import { repositories } from '../repositories';

export const taskQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['tasks', orgId, 'one', id] as const,
  queryFn: () => repositories.task.get(id as string),
  enabled: Boolean(orgId) && Boolean(id),
});
