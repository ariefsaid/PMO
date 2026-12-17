import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery, type QueryKey } from '@tanstack/react-query';
import { leaveSettingsRepository } from '@/src/lib/repositories/leaveSettings';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { useModuleOn } from '@/src/hooks/useOrgSwitch';

/** The leave reads the rail and the leave hooks share (#3534). Kept out of `useLeave` so the rail does not load the approvals inbox. */
// The leave reads sit on shared chrome (rail, approvals, roster). Outside a query provider or a session they are simply
// off: no throw, no request, so the shell never depends on this feature being mounted.
const IDLE_CLIENT = new QueryClient();
export function useLeaveQuery<T>(key: QueryKey, fn: () => Promise<T>, enabled: boolean) {
  const qc = useContext(QueryClientContext);
  return useQuery({ queryKey: key, queryFn: fn, enabled: enabled && Boolean(qc) }, qc ?? IDLE_CLIENT);
}

export function useLeaveSettings(enabled = true) {
  const orgId = useOptionalOrgId();
  return useLeaveQuery(['leave-settings', orgId], () => leaveSettingsRepository.settings(), Boolean(orgId) && enabled);
}

export function useLeaveAvailability(enabled = true) {
  const qc = useContext(QueryClientContext);
  const orgId = useOptionalOrgId();
  const settings = useLeaveSettings(enabled);
  const moduleOn = useModuleOn('modulePeopleCrews', enabled);
  return {
    enabled: Boolean(qc && orgId && settings.data?.enabled === true && moduleOn),
    prerequisitePending: Boolean(qc && orgId && moduleOn && settings.data === undefined && settings.isPending),
    prerequisiteError: Boolean(qc && orgId && moduleOn && settings.data === undefined && settings.isError),
    refetchPrerequisite: settings.refetch,
  };
}

/** True only when the organisation switched leave requests on. Unknown (loading, failed, gated) is false. */
export function useLeaveEnabled(enabled = true): boolean {
  return useLeaveAvailability(enabled).enabled;
}
