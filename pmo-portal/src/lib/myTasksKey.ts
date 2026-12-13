export const myTasksKey = (orgId: string | undefined, userId: string | undefined) => ['my-tasks', orgId, userId] as const;
