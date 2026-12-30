import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { projectTabCountsQuery } from '@/src/lib/projectRouteQueries';
import { moneyScopeQuery } from '@/src/lib/routeQueries/projectArea';

/**
 * The counts on the project page's tabs, before a tab is opened (#2133). Undefined while they load and when they cannot be read.
 * `moneyInScope` decides whether the person has the Procurement tab; the read waits until that is known, so it is sent once.
 */
export function useProjectTabCounts(projectId: string, moneyInScope: boolean, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const qc = useQueryClient();
  // Only looks at the scope read that `useProjectMoneyInScope` sends.
  const scope = useQuery({ ...moneyScopeQuery(currentUser?.id), enabled: false });
  // The person can add or remove records on another page, so the next visit reads the counts again.
  useEffect(() => () => { void qc.invalidateQueries({ queryKey: ['project-tab-counts', orgId, projectId], refetchType: 'none' }); }, [qc, orgId, projectId]);
  return useQuery({
    ...projectTabCountsQuery(orgId, projectId, moneyInScope),
    enabled: enabled && Boolean(orgId && projectId) && (moneyInScope || !scope.isPending),
  }).data;
}
