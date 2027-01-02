import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient, type QueryState } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { threeWayMatchRepository, type BillMatch } from '@/src/lib/repositories/threeWayMatch';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';

/** Whether the organisation has the three-way match on (#2622). Keys carry org_id. */
export function useThreeWayMatchOn(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  const query = useQuery({
    queryKey: ['three-way-match-settings', orgId],
    queryFn: () => threeWayMatchRepository.settings(),
    enabled: enabled && Boolean(orgId),
    staleTime: 5 * 60 * 1000,
  });
  return { on: query.data?.enabled === true, query };
}

type PurchaseMatches = Map<string, BillMatch>;
interface BillMatchRead { data: BillMatch | undefined; isError: boolean; isPending: boolean; refetch: () => Promise<unknown> }
/** Under the `bill-match` key, so every save that refreshes the bills' matches refreshes this read too. */
const purchaseMatchesKey = (orgId: string | undefined) => ['bill-match', orgId, 'purchase'];

/**
 * Each bill's match, read only while the match is on (the database reports `not_applicable` otherwise). With
 * `procurementId`, one request answers for every bill of that purchase (#3065); the bill ids are in its key, so a new bill
 * is read. Without it (one bill's drawer), the bill is read alone and starts from the purchase's answer when there is one.
 */
export function useBillMatches(invoiceIds: readonly string[], enabled: boolean, procurementId?: string): BillMatchRead[] {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  const purchaseAnswer = (id: string) => qc.getQueryCache().findAll({ queryKey: purchaseMatchesKey(orgId) })
    .map((query) => query.state as QueryState<PurchaseMatches>)
    .filter((state) => state.data?.has(id))
    .sort((a, b) => b.dataUpdatedAt - a.dataUpdatedAt)[0];
  const purchase = useQuery({
    queryKey: [...purchaseMatchesKey(orgId), procurementId, [...invoiceIds].sort()],
    queryFn: () => threeWayMatchRepository.purchaseBillMatches(procurementId!),
    enabled: enabled && Boolean(orgId && procurementId) && invoiceIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const readAlone: readonly string[] = procurementId ? [] : invoiceIds;
  const bills = useQueries({
    queries: readAlone.map((id) => ({
      queryKey: ['bill-match', orgId, id],
      queryFn: () => threeWayMatchRepository.billMatch(id),
      enabled: enabled && Boolean(orgId),
      initialData: () => purchaseAnswer(id)?.data?.get(id),
      initialDataUpdatedAt: () => { const answer = purchaseAnswer(id); return answer && !answer.isInvalidated ? answer.dataUpdatedAt : 0; },
      gcTime: 0, // opened again, the drawer starts from the purchase's newest answer
    })),
  });
  if (!procurementId) return bills;
  return invoiceIds.map((id) => ({ data: purchase.data?.get(id), isError: purchase.isError, isPending: purchase.isPending, refetch: purchase.refetch }));
}

/** Approve a held bill's exception; the bill's match (and the purchase's payment gate) refresh. */
export function useApproveBillMatchException() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return useMutation({
    mutationFn: ({ invoiceId, reason }: { invoiceId: string; reason: string }) => threeWayMatchRepository.approveException(invoiceId, reason),
    onSuccess: (match, { invoiceId }) => {
      qc.setQueryData(['bill-match', orgId, invoiceId], match);
      qc.setQueriesData<PurchaseMatches>({ queryKey: purchaseMatchesKey(orgId) }, (all) => (all?.has(invoiceId) ? new Map(all).set(invoiceId, match) : all));
      void qc.invalidateQueries({ queryKey: ['bill-match', orgId, invoiceId] });
      void qc.invalidateQueries({ queryKey: purchaseMatchesKey(orgId) });
      safeTrack(() => { trackJobDone('CF-AP-3'); trackJobDone('CF-FIN-4'); });
    },
  });
}

/** #3232: the payables list's one read: the purchases that the match holds, with the number of the bill on hold. Disabled while the match is off
 *  or the list is empty; each purchase's answer is the gate's own, so this never re-derives the rule in the browser. */
export function usePayablesHoldStates(procurementIds: readonly string[], enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  const idsKey = [...procurementIds].sort().join(',');
  return useQuery<Map<string, string>>({
    queryKey: ['payables-bill-hold', orgId, idsKey],
    queryFn: () => threeWayMatchRepository.payablesHold(procurementIds),
    enabled: enabled && Boolean(orgId) && procurementIds.length > 0,
    staleTime: 60_000,
  });
}
