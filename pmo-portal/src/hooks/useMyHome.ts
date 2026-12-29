import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { myHomeRepository } from '@/src/lib/repositories/myHome';
import { repositories } from '@/src/lib/repositories';
import type { NotificationCursor } from '@/src/lib/db/notifications';
import { useAuth } from '@/src/auth/useAuth';

export const MY_HOME_KEY = 'my-home';

export function useMyHome() {
  const { currentUser } = useAuth();
  return useQuery({ queryKey: [MY_HOME_KEY, currentUser?.id], queryFn: ({ signal }) => myHomeRepository.get(signal), enabled: Boolean(currentUser?.id) });
}

/** The notices sent to the person, newest first (the shell bell's data path). The page calls this beside `useMyHome` so the read starts with
 *  the home read; the Notices section reads the same query, so it never waits for the home to answer first. */
export function useMyNotices() {
  const { currentUser } = useAuth();
  return useInfiniteQuery({
    queryKey: ['my-notices', currentUser?.id],
    queryFn: ({ pageParam }) => repositories.notification.listPage(pageParam ? { cursor: pageParam } : undefined),
    initialPageParam: null as NotificationCursor | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(currentUser?.id),
  });
}

/** Transfers sent to the person, waiting for their count (the same list on the full home and on the phone home). */
export function useMyDeliveries() {
  const { currentUser } = useAuth();
  return useQuery({ queryKey: ['my-deliveries', currentUser?.id], queryFn: () => myHomeRepository.deliveries(currentUser!.id), enabled: Boolean(currentUser?.id) });
}

export function useMyTaskStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'To Do' | 'In Progress' | 'Done' | 'Blocked' }) => myHomeRepository.setTaskStatus(id, status),
    onSuccess: () => qc.invalidateQueries({ queryKey: [MY_HOME_KEY] }),
  });
}

export function useSeatReport(enabled: boolean) {
  return useQuery({ queryKey: ['org-seat-report'], queryFn: () => myHomeRepository.seatReport(), enabled, retry: false });
}

export const MY_ABSENCE_KEY = 'my-absence';

/** The absence report of the signed-in person for a day. `personId` is the person's own workforce record (`my_worker_id`); null waits. */
export function useMyAbsence(today: string, personId: string | null) {
  const { currentUser } = useAuth();
  return useQuery({ queryKey: [MY_ABSENCE_KEY, currentUser?.id, today, personId], queryFn: () => myHomeRepository.myAbsence(today, personId!), enabled: Boolean(currentUser?.id && today && personId) });
}

export function useReportAbsence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reason, note }: { reason: 'sick' | 'other'; note: string }) => myHomeRepository.reportAbsence(reason, note),
    onSuccess: () => qc.invalidateQueries({ queryKey: [MY_ABSENCE_KEY] }),
  });
}

export function useWithdrawAbsence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => myHomeRepository.withdrawAbsence(),
    onSuccess: () => qc.invalidateQueries({ queryKey: [MY_ABSENCE_KEY] }),
  });
}
