import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { phoneCheckInRepository, type CheckInArgs, type WorkOrderArea } from '@/src/lib/repositories/phoneCheckIn';
import { useAuth } from '@/src/auth/useAuth';
import { ATTENDANCE_QUERY_ROOTS, ATTENDANCE_RATE_KEY, CHECK_IN_REQUESTS_KEY, checkInRequestsQuery } from '@/src/lib/routeQueries/siteReads';

export { CHECK_IN_REQUESTS_KEY };

/** A check-in and its approval both write an attendance day: refresh the attendance views and the decision list. */
function refreshAfterCheckIn(qc: QueryClient) {
  for (const root of [...ATTENDANCE_QUERY_ROOTS, ATTENDANCE_RATE_KEY, CHECK_IN_REQUESTS_KEY, 'waiting-decisions']) void qc.invalidateQueries({ queryKey: [root] });
}

/** The tap: one RPC call; the database decides. */
export function usePhoneCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: CheckInArgs) => phoneCheckInRepository.checkIn(a),
    onSuccess: () => {
      refreshAfterCheckIn(qc);
      void qc.invalidateQueries({ queryKey: ['my-home'] });
    },
  });
}

/** Upload the selfie before the tap; the path it returns goes into `CheckInArgs.photoPath`. */
export function useUploadCheckInPhoto() {
  return useMutation({
    mutationFn: (v: { photo: Blob; orgId: string; userId: string }) => phoneCheckInRepository.uploadPhoto(v.photo, { orgId: v.orgId, userId: v.userId }),
  });
}

/** Short-lived addresses for a few photos at once (the open request and the next one), signed in one call. Never one per row. */
export function useCheckInPhotoUrls(paths: string[]) {
  return useQuery({
    queryKey: ['phone-check-in-photo-urls', ...paths], queryFn: () => phoneCheckInRepository.photoUrls(paths),
    enabled: paths.length > 0, staleTime: 30_000, gcTime: 60_000, retry: false,
  });
}

/** Pending requests the caller may decide. A light account or a non-decider gets an error or an empty list: the list renders nothing. */
export function useCheckInRequests() {
  const { currentUser } = useAuth();
  return useQuery({
    ...checkInRequestsQuery(currentUser?.id),
    enabled: Boolean(currentUser?.id), retry: false,
  });
}

export function useDecideCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; approve: boolean; reason: string | null }) => phoneCheckInRepository.decide(v.id, v.approve, v.reason),
    onSuccess: () => refreshAfterCheckIn(qc),
  });
}

export function useWorkOrderArea(workOrderId: string | null) {
  return useQuery({ queryKey: ['work-order-area', workOrderId], queryFn: () => phoneCheckInRepository.area(workOrderId as string), enabled: Boolean(workOrderId) });
}

export function useSetWorkOrderArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { workOrderId: string; area: WorkOrderArea | null }) => phoneCheckInRepository.setArea(v.workOrderId, v.area),
    onSuccess: (_d, v) => { void qc.invalidateQueries({ queryKey: ['work-order-area', v.workOrderId] }); void qc.invalidateQueries({ queryKey: ['my-home'] }); },
  });
}

export function useSupervisorRole(enabled: boolean) {
  return useQuery({ queryKey: ['phone-check-in-supervisor-role'], queryFn: () => phoneCheckInRepository.supervisorRole(), enabled });
}

export function useSetSupervisorRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (role: string | null) => phoneCheckInRepository.setSupervisorRole(role),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['phone-check-in-supervisor-role'] }); },
  });
}
