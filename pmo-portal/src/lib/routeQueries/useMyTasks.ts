import { repositories } from '../repositories';
import { homeTasksKey, myTasksKey } from '../myTasksKey';
import type { MyTasksPageInput } from '../db/tasks';
export const myTasksQuery = (orgId: string | undefined, userId: string | undefined) => ({
  queryKey: myTasksKey(orgId, userId),
  // PostgREST already retries transient GET failures per page. Replaying the
  // entire list delays the manual retry and re-reads every successful page.
  retry: false,
  queryFn: ({ signal }: { signal: AbortSignal }) => repositories.task.listByAssignee(userId!, signal),
});
/** The task counts and first rows of a home. */
export const homeTasksQuery = (orgId: string | undefined, userId: string | undefined) => ({
  queryKey: homeTasksKey(orgId, userId),
  queryFn: () => repositories.task.myHome(),
});
/** One page of the list. The key starts with the list's own, so every task write refreshes both. */
export const myTasksPageQuery = (orgId: string | undefined, userId: string | undefined, input: MyTasksPageInput) => ({
  queryKey: [...myTasksKey(orgId, userId), 'page', input] as const,
  queryFn: () => repositories.task.listMyPage(input),
});
