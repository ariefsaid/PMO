import { useContext, useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientContext, useInfiniteQuery, useMutation, useQuery, type QueryKey } from '@tanstack/react-query';
import { medicalReleaseRepository } from '@/src/lib/repositories/medicalRelease';
import { useOptionalOrgId } from '@/src/hooks/useOrgId';
import { useInboxQueryFn } from './useApprovalsInbox';
import { medicalCanEnterOf, medicalOf } from '@/src/lib/approvals/inboxMappers';

/** Medical releases over the repository seam (ADR-0017). Keys carry org_id. The holds read sits on shared roster chrome, so
 *  outside a query provider or a session it is simply off: no throw, no request (as the leave reads). */
const ROOTS = ['medical-releases', 'medical-release-holds'] as const;
const IDLE_CLIENT = new QueryClient();
function useReleaseQuery<T>(key: QueryKey, fn: () => Promise<T>, enabled: boolean) {
  const qc = useContext(QueryClientContext);
  return useQuery({ queryKey: key, queryFn: fn, enabled: enabled && Boolean(qc) }, qc ?? IDLE_CLIENT);
}

export function useMedicalReleases() {
  const orgId = useOptionalOrgId();
  const visible = useInboxQueryFn(() => medicalReleaseRepository.visible(), medicalOf);
  return useReleaseQuery(['medical-releases', orgId], visible, Boolean(orgId));
}

export function useCanEnterRelease(): boolean {
  const orgId = useOptionalOrgId();
  const canEnter = useInboxQueryFn(() => medicalReleaseRepository.canEnter(), medicalCanEnterOf);
  return useReleaseQuery(['medical-release-can-enter', orgId], canEnter, Boolean(orgId)).data === true;
}

/** Type-ahead over the people a release can be opened for: one bounded server page at a time, read only while the picker is open.
 *  The query is in the key, so a slow answer to earlier text never replaces the current rows. Spread into `<Combobox serverSearch>`. */
export function useReleasePeopleSearch() {
  const orgId = useOptionalOrgId();
  const qc = useContext(QueryClientContext);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const q = useInfiniteQuery({
    queryKey: ['medical-release-people', orgId, search],
    queryFn: ({ pageParam }) => medicalReleaseRepository.searchPeople({ query: search, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.reduce((n, p) => n + p.rows.length, 0) : undefined),
    enabled: Boolean(orgId) && open && Boolean(qc),
  }, qc ?? IDLE_CLIENT);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((p) => p.rows) ?? []).filter((r) => !seen.has(r.id) && seen.add(r.id));
  }, [q.data]);
  const status: 'loading' | 'ready' | 'error' = q.isError ? 'error' : q.isPending || typed.trim() !== search ? 'loading' : 'ready';
  return {
    rows, status, onQueryChange: setTyped, onOpenChange: setOpen, onRetry: () => void q.refetch(),
    hasMore: Boolean(q.hasNextPage), onLoadMore: () => { if (!q.isFetchingNextPage) void q.fetchNextPage(); },
  };
}

/** Who is held from rostering on a date, by person id. Empty while nobody has an open release. */
export function useReleaseHolds(date: string | null) {
  const orgId = useOptionalOrgId();
  return useReleaseQuery(['medical-release-holds', orgId, date], () => medicalReleaseRepository.holds(date as string), Boolean(orgId && date));
}

export function useMedicalReleaseMutations() {
  const qc = useContext(QueryClientContext) ?? IDLE_CLIENT;   // the Approvals page mounts this section; outside a provider it is idle, as the reads are
  const refresh = () => Promise.all(ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] })));
  return {
    create: useMutation({
      mutationFn: (v: { personId: string; date: string; note: string | null }) => medicalReleaseRepository.create(v.personId, v.date, v.note),
      onSuccess: refresh,
    }, qc),
    decide: useMutation({
      mutationFn: (v: { id: string; decision: 'Approved' | 'Deferred'; note: string | null }) => medicalReleaseRepository.decide(v.id, v.decision, v.note),
      onSuccess: refresh,
    }, qc),
    withdraw: useMutation({
      mutationFn: (v: { id: string; reason: string }) => medicalReleaseRepository.withdraw(v.id, v.reason),
      onSuccess: refresh,
    }, qc),
    reassign: useMutation({
      mutationFn: (id: string) => medicalReleaseRepository.reassign(id),
      onSuccess: refresh,
    }, qc),
  };
}
