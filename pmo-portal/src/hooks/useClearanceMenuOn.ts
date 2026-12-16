import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { AuthContext } from '@/src/auth/AuthContext';
import { orgSwitchRepository } from '@/src/lib/repositories/orgSwitches';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { SERVER_SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';

/** Shared chrome renders without a session or a query provider (tests, cold chrome): there it reads nothing. */
const IDLE_CLIENT = new QueryClient();

/**
 * Whether the clearance checklist is on, for the rail (#3275). Provider-safe like `useSafetyMenuOn`: the rail
 * renders before a session lands, so absence reads as off and nothing is fetched.
 */
export function useClearanceMenuOn(enabled = true): boolean {
  const qc = useContext(QueryClientContext);
  const orgId = useContext(AuthContext)?.currentUser?.org_id;
  return useQuery({
    queryKey: orgSwitchKey(orgId, 'clearance'),
    queryFn: () => orgSwitchRepository.read('clearance'),
    enabled: Boolean(orgId) && Boolean(qc) && enabled,
    ...SERVER_SESSION_QUERY_OPTIONS,
  }, qc ?? IDLE_CLIENT).data === true;
}
