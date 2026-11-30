import { useContext } from 'react';
import { QueryClient, QueryClientContext, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { leaveRepository, type LeaveRequestInput, type LeaveSettings } from '@/src/lib/repositories/leave';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { useModuleOn } from '@/src/hooks/useOrgSwitch';
import { useInboxQueryFn } from './useApprovalsInbox';
import { leaveOf } from '@/src/lib/approvals/inboxMappers';

/** Leave requests (#2708) over the repository seam (ADR-0017). Keys carry org_id. Off means off: every read below the
 *  settings read waits for `enabled`, so an organisation that never switched it on makes no leave call but one. */
const ROOTS = ['leave-requests', 'leave-on-date'] as const;
// The leave reads sit on shared chrome (rail, approvals, roster). Outside a query provider or a session they are simply
// off: no throw, no request, so the shell never depends on this feature being mounted.
const IDLE_CLIENT = new QueryClient();
function useLeaveQuery<T>(key: QueryKey, fn: () => Promise<T>, enabled: boolean) {
  const qc = useContext(QueryClientContext);
  return useQuery({ queryKey: key, queryFn: fn, enabled: enabled && Boolean(qc) }, qc ?? IDLE_CLIENT);
}

export function useLeaveSettings(enabled = true) {
  const orgId = useOptionalOrgId();
  return useLeaveQuery(['leave-settings', orgId], () => leaveRepository.settings(), Boolean(orgId) && enabled);
}

function useLeaveAvailability(enabled = true) {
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

export function useLeaveTypes() {
  const orgId = useOptionalOrgId();
  return useLeaveQuery(['leave-types', orgId], () => leaveRepository.types(), Boolean(orgId));
}

export function useLeaveRequests(enabled = true) {
  const orgId = useOptionalOrgId();
  const { refetchPrerequisite, ...availability } = useLeaveAvailability(enabled);
  const visible = useInboxQueryFn(() => leaveRepository.visible(), leaveOf);
  const query = useLeaveQuery(['leave-requests', orgId], visible, availability.enabled);
  return {
    ...query,
    ...availability,
    refetch: () => availability.prerequisitePending || availability.prerequisiteError
      ? refetchPrerequisite()
      : query.refetch(),
  };
}

export function useLeaveOnDate(date: string | null) {
  const orgId = useOptionalOrgId();
  const enabled = useLeaveEnabled();
  return useLeaveQuery(['leave-on-date', orgId, date], () => leaveRepository.onDate(date as string), Boolean(orgId && date) && enabled);
}

export function useLeaveMutations() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([...ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] }))]);
  return {
    submit: useMutation({ mutationFn: (i: LeaveRequestInput) => leaveRepository.submit(i), onSuccess: refresh }),
    decide: useMutation({
      mutationFn: (v: { id: string; decision: 'Approved' | 'Rejected'; note: string | null }) => leaveRepository.decide(v.id, v.decision, v.note),
      onSuccess: refresh,
    }),
    cancel: useMutation({ mutationFn: (id: string) => leaveRepository.cancel(id), onSuccess: refresh }),
  };
}

export function useLeaveSettingsMutations() {
  const qc = useQueryClient();
  return {
    save: useMutation({
      mutationFn: (s: LeaveSettings) => leaveRepository.setSettings(s),
      onSuccess: () => Promise.all(['leave-settings', ...ROOTS].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
    }),
    createType: useMutation({ mutationFn: (n: string) => leaveRepository.createType(n), onSuccess: () => qc.invalidateQueries({ queryKey: ['leave-types'] }) }),
    archiveType: useMutation({ mutationFn: (id: string) => leaveRepository.archiveType(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['leave-types'] }) }),
  };
}
