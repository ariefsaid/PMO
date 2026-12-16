import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { AuthContext } from '@/src/auth/AuthContext';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { orgSwitchRepository } from '@/src/lib/repositories/orgSwitches';
import { SERVER_SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';

// The menu sits on shared chrome: outside a query provider or a session the safety switch is simply off (no throw, no request).
// Kept out of `useSafetyDays` so the rail does not load the safety repository (#3534). `useSafetyDays` re-exports it.
const IDLE_CLIENT = new QueryClient();
/** True only when the organisation switched safety on (the shared switch's cache entry). Unknown (loading, failed, gated) is false. */
export function useSafetyMenuOn(enabled = true): boolean {
  const qc = useContext(QueryClientContext);
  const orgId = useContext(AuthContext)?.currentUser?.org_id;
  return useQuery({ queryKey: orgSwitchKey(orgId, 'safetyRecords'), queryFn: () => orgSwitchRepository.read('safetyRecords'), enabled: Boolean(orgId) && Boolean(qc) && enabled, ...SERVER_SESSION_QUERY_OPTIONS }, qc ?? IDLE_CLIENT).data === true;
}
