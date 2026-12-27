import { repositories } from '../repositories';

export const taskQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['tasks', orgId, 'one', id] as const,
  queryFn: () => repositories.task.get(id as string),
  enabled: Boolean(orgId) && Boolean(id),
});

/** Active members of the org (RLS scopes the list; the org id only keys the cache). Several pickers share this one read. */
export const orgProfilesQuery = (orgId: string | undefined) => ({
  queryKey: ['org-profiles', orgId] as const,
  queryFn: () => repositories.profile.listOrgProfiles(),
  staleTime: 5 * 60_000,
});

/** Dated tasks in a visible `[from, to)` window: org-wide, or one project. */
export const calendarTasksQuery = (orgId: string | undefined, window: { from: string; to: string } | null, projectId?: string) => ({
  queryKey: ['calendar-tasks', orgId, projectId ?? 'all', window?.from, window?.to] as const,
  queryFn: () => repositories.task.listCalendar({ ...window!, projectId }),
});
