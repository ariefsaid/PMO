export const myTasksKey = (orgId: string | undefined, userId: string | undefined) => ['my-tasks', orgId, userId] as const;
/** Starts with the list's own key, so every task write refreshes the homes too. */
export const homeTasksKey = (orgId: string | undefined, userId: string | undefined) => [...myTasksKey(orgId, userId), 'home'] as const;
