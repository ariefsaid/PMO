import { useMutation, useQueryClient } from '@tanstack/react-query';
import { leaveRepository, type LeaveRequestInput, type LeaveSettings } from '@/src/lib/repositories/leave';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { useLeaveAvailability, useLeaveEnabled, useLeaveQuery } from '@/src/hooks/useLeaveEnabled';
import { useInboxQueryFn } from './inboxQueryFn';
import { leaveOf } from '@/src/lib/approvals/leaveInboxMapper';

/** The settings read and the on/off hooks live in `useLeaveEnabled` (#3534) so the rail skips the inbox. Re-exported here. */
export { useLeaveEnabled, useLeaveSettings } from '@/src/hooks/useLeaveEnabled';

/** Leave requests (#2708) over the repository seam (ADR-0017). Keys carry org_id. Off means off: every read below the
 *  settings read waits for `enabled`, so an organisation that never switched it on makes no leave call but one. */
const ROOTS = ['leave-requests', 'leave-on-date'] as const;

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
