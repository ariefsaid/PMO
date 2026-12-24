/** The Projects list's risk flags. The key names the viewer because the database answers by role. */
export const projectListHealthQuery = (orgId: string | undefined, userId: string | undefined, role: string | undefined, builtInRole: string | null | undefined) => ({
  queryKey: ['projects-money', orgId, 'list-health', userId, role, builtInRole] as const,
  queryFn: () => import('@/src/lib/repositories/projectMoney').then((repository) => repository.listProjectHealth()),
  staleTime: 15_000,
});
