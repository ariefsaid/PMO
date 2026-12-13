import { repositories } from '../repositories';
import { myTasksKey } from '../myTasksKey';
export const myTasksQuery = (orgId: string | undefined, userId: string | undefined) => ({
  queryKey: myTasksKey(orgId, userId),
  queryFn: () => repositories.task.listByAssignee(userId!),
});
