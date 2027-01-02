import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { AuthContext } from '@/src/auth/AuthContext';
import { orgSwitchRepository, type OrgSwitchKey } from '@/src/lib/repositories/orgSwitches';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { SERVER_SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';

/** Shared chrome renders without a session or a query provider (tests, cold chrome): there it reads nothing. */
const IDLE_CLIENT = new QueryClient();

/** Whether an organisation switch is on, for a menu. The menu renders before a session lands, so absence reads as off and nothing is fetched. */
export function useMenuSwitchOn(key: OrgSwitchKey, enabled = true): boolean {
  const qc = useContext(QueryClientContext);
  const orgId = useContext(AuthContext)?.currentUser?.org_id;
  return useQuery({
    queryKey: orgSwitchKey(orgId, key), queryFn: () => orgSwitchRepository.read(key), enabled: Boolean(orgId) && Boolean(qc) && enabled, ...SERVER_SESSION_QUERY_OPTIONS,
  }, qc ?? IDLE_CLIENT).data === true;
}

/** Whether the clearance checklist is on, for the rail (#3275). */
export const useClearanceMenuOn = (enabled = true): boolean => useMenuSwitchOn('clearance', enabled);
