import { repositories } from '../repositories';
import { myTasksKey } from '../myTasksKey';
export const myTasksQuery = (orgId: string | undefined, userId: string | undefined) => ({
  queryKey: myTasksKey(orgId, userId),
  // PostgREST already retries transient GET failures per page. Replaying the
  // entire list delays the manual retry and re-reads every successful page.
  retry: false,
  queryFn: ({ signal }: { signal: AbortSignal }) => repositories.task.listByAssignee(userId!, signal),
});
