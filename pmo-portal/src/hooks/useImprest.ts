import { createContext, useContext, useEffect, useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useOrgId } from '@/src/hooks/useOrgId';
import type { BudgetCategory, ImprestFloatFilters, ImprestRequesterAction, ImprestRequesterRoute, ImprestRequesterRouteKind, ImprestRouteAsk } from '@/src/lib/db/imprest';
import { EXPENSE_QUERY_ROOTS } from './useExpenseClaims';
import { expenseClaimsAwaitingKey } from './approvalsQueryKeys';
import { useInboxQueryFn } from './inboxQueryFn';
import { imprestAwaitingOf } from '@/src/lib/approvals/inboxMappers';

/** Site imprest (#1515) over the repository seam (ADR-0017). Keys carry org_id (tenant scope). */
export const IMPREST_QUERY_ROOTS = ['imprest-floats', 'imprest-float', 'imprest-position', 'imprest-positions', 'imprest-plan-usage', 'imprest-open-requests', 'imprest-plans',
  'imprest-replenishments', 'imprest-counts', 'imprest-float-choices', 'imprest-float-claims', 'imprest-limit', 'imprest-awaiting', 'imprest-float-changes', 'imprest-posting-states', 'imprest-requester-route', 'imprest-requester-routes'] as const;


export function useImprestFloats() {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['imprest-floats', orgId], queryFn: () => repositories.imprest.listFloats(), enabled: Boolean(orgId) });
}
/** One numbered page of the Site cash list (#843), plus the server count for "Showing 1 to 50 of 205". The previous page stays on screen while the next loads. */
export function useImprestFloatPages(page = 1, filters: ImprestFloatFilters = {}, pageSize?: number) {
  const orgId = useOrgId();
  const hasFilters = Object.keys(filters).length > 0;
  const pages = useQuery({
    queryKey: pageSize ? ['imprest-floats', orgId, 'pages', filters, page, pageSize] : ['imprest-floats', orgId, 'pages', filters, page],
    queryFn: () => pageSize ? repositories.imprest.listFloats(page, filters, pageSize) : hasFilters ? repositories.imprest.listFloats(page, filters) : repositories.imprest.listFloats(page),
    placeholderData: keepPreviousData,
    enabled: Boolean(orgId),
  });
  const count = useQuery({
    queryKey: ['imprest-floats', orgId, 'count', filters],
    queryFn: async () => {
      try {
        return await (hasFilters ? repositories.imprest.countFloats(filters) : repositories.imprest.countFloats());
      } catch {
        return undefined;
      }
    },
    enabled: Boolean(orgId),
  });
  return { ...pages, total: count.data };
}
/** One float by id (a record page must not search the capped list). Its own root (`imprest-float`, listed in IMPREST_QUERY_ROOTS) so every write refreshes it; the shell crumb reads the same key. */
export function useImprestFloat(floatId: string | null | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-float', orgId, floatId],
    queryFn: () => repositories.imprest.getFloat(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
export function useImprestPosition(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-position', orgId, floatId],
    queryFn: () => repositories.imprest.getPosition(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
/**
 * Every float's position in ONE read (#2106, AC-PERF-2106-1). The list shows five figures per row from the same
 * position, so a per-row query was one ledger aggregate per float. This asks for the whole page at once and seeds each
 * float's own `imprest-position` entry, so the record page opened from the list renders from that entry at once.
 */
export function useImprestPositions(floatIds: readonly string[]) {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['imprest-positions', orgId, floatIds],
    queryFn: () => repositories.imprest.getPositions(floatIds),
    enabled: Boolean(orgId) && floatIds.length > 0,
  });
  const positions = query.data;
  useEffect(() => {
    for (const position of positions ?? []) qc.setQueryData(['imprest-position', orgId, position.float_id], position);
  }, [positions, orgId, qc]);
  const byId = useMemo(() => new Map((positions ?? []).map((position) => [position.float_id, position] as const)), [positions]);
  return { ...query, byId };
}
export function useImprestPostingStates(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-posting-states', orgId, floatId],
    queryFn: () => repositories.imprest.listPostingStates(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
export function useImprestPlans(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-plans', orgId, floatId],
    queryFn: () => repositories.imprest.listPlans(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
export function useImprestPlanLines(planId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-plans', orgId, 'lines', planId],
    queryFn: () => repositories.imprest.listPlanLines(planId as string),
    enabled: Boolean(orgId) && Boolean(planId),
  });
}
/** The open purchase requests of the float's project: a read-only suggestion beside the plan. */
export function useImprestOpenRequests(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-open-requests', orgId, floatId],
    queryFn: () => repositories.imprest.getOpenRequests(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
export function useImprestReplenishments(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-replenishments', orgId, floatId],
    queryFn: () => repositories.imprest.listReplenishments(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
export function useImprestFloatChanges(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-float-changes', orgId, floatId],
    queryFn: () => repositories.imprest.listFloatChanges(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
type RouteBatch = UseQueryResult<Record<string, ImprestRequesterRoute | null>>;
/** N9 — set by the site-cash page: its waiting lines read their routes from ONE batch read instead of one read each. */
export const ImprestRequesterRoutesContext = createContext<RouteBatch | null>(null);
/** N9 — every waiting line's route in one read (one key, answers mapped back by record id). The previous answers stay while a changed list loads. */
export function useImprestRequesterRoutes(asks: readonly ImprestRouteAsk[]) {
  const orgId = useOrgId();
  const wanted = [...new Map(asks.map((a) => [`${a.kind}:${a.id}`, a] as const)).entries()].sort(([x], [y]) => (x < y ? -1 : 1));
  return useQuery({
    queryKey: ['imprest-requester-routes', orgId, wanted.map(([k]) => k)],
    queryFn: () => repositories.imprest.getRequesterRoutes(wanted.map(([, a]) => a)),
    enabled: Boolean(orgId) && wanted.length > 0,
    placeholderData: keepPreviousData,
  });
}
/**
 * #1568 — who the database computes as the next decision actor for one site-cash record (a plan, a float limit change
 * or a replenishment). Standalone it reads one record per call; the key carries the org and the expected action (an
 * approval answer must never be served into a payment slot after a transition), and a write refreshes every variant
 * through IMPREST_QUERY_ROOTS' root prefix. Inside the site-cash page's batch (N9) it reads nothing itself: it takes
 * its record's answer from the one batch read, with the same pending / error / answer states.
 */
export function useImprestRequesterRoute(kind: ImprestRequesterRouteKind | null | undefined,
                                          recordId: string | null | undefined,
                                          expectAction: ImprestRequesterAction | null = null) {
  const orgId = useOrgId();
  const batch = useContext(ImprestRequesterRoutesContext);
  const single = useQuery({
    queryKey: ['imprest-requester-route', orgId, kind, recordId, expectAction],
    queryFn: () => repositories.imprest.getRequesterRoute(kind as ImprestRequesterRouteKind, recordId as string),
    enabled: !batch && Boolean(orgId) && Boolean(kind) && Boolean(recordId),
  });
  if (!batch) return single;
  const answered = Boolean(recordId) && batch.data !== undefined && (recordId as string) in batch.data;
  // ponytail: callers read only isError / isPending / data / refetch; the cast keeps one return type for both paths.
  return {
    ...single,
    isError: batch.isError,
    isPending: !batch.isError && (!recordId || batch.isPending || (batch.isPlaceholderData && !answered)),
    data: answered ? (batch.data as Record<string, ImprestRequesterRoute | null>)[recordId as string] : (batch.isError ? undefined : null),
    refetch: batch.refetch,
  } as unknown as typeof single;
}
export function useImprestCounts(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-counts', orgId, floatId],
    queryFn: () => repositories.imprest.listCounts(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
export function useImprestFloatClaims(floatId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-float-claims', orgId, floatId],
    queryFn: () => repositories.imprest.listFloatClaims(floatId as string),
    enabled: Boolean(orgId) && Boolean(floatId),
  });
}
/** `canDecide` false: a role that can never decide site cash asks for nothing (`enabled` false, as for a login with no organisation). */
export function useImprestAwaiting(canDecide = true) {
  const orgId = useOrgId();
  const enabled = Boolean(orgId) && canDecide;
  const queryFn = useInboxQueryFn(() => repositories.imprest.listAwaitingImprest(), imprestAwaitingOf);
  const query = useQuery({ queryKey: ['imprest-awaiting', orgId], queryFn, enabled });
  return { ...query, enabled };
}
export function useImprestProcurementLimit() {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['imprest-limit', orgId], queryFn: () => repositories.imprest.getProcurementLimit(), enabled: Boolean(orgId) });
}
export function useImprestFloatChoices(projectId: string | undefined, category: BudgetCategory | null) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['imprest-float-choices', orgId, projectId, category],
    queryFn: () => repositories.imprest.floatChoices(projectId as string, category),
    enabled: Boolean(orgId) && Boolean(projectId),
  });
}

/** Every write refreshes every imprest read plus the expense reads and the approvals inbox: one set of facts on screens
 *  that sit side by side (a float record's pay moves the position; a replenishment moves the receipts). */
function useImprestMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const root of [...IMPREST_QUERY_ROOTS, ...EXPENSE_QUERY_ROOTS, expenseClaimsAwaitingKey(undefined)[0]]) {
        void qc.invalidateQueries({ queryKey: [root] });
      }
    },
  });
}

type Repo = typeof repositories.imprest;
type Transition = Parameters<Repo['transitionReplenishment']>;
export const useCreatePlan = () => useImprestMutation((a: { floatId: string; month: string }) => repositories.imprest.createPlan(a.floatId, a.month));
export const useSavePlanLine = () => useImprestMutation((a: { planId: string; category: BudgetCategory; amount: number }) =>
  repositories.imprest.savePlanLine(a.planId, a.category, a.amount));
export const useDeletePlanLine = () => useImprestMutation((lineId: string) => repositories.imprest.deletePlanLine(lineId));
export const useSetProcurementLimit = () => useImprestMutation((amount: number) => repositories.imprest.setProcurementLimit(amount));
export const useEstablishFloat = () => useImprestMutation((a: { projectId: string; custodianId: string; amount: number }) =>
  repositories.imprest.establishFloat(a.projectId, a.custodianId, a.amount));
export const useProposeFloatAmount = () => useImprestMutation((a: { floatId: string; amount: number }) =>
  repositories.imprest.proposeFloatAmount(a.floatId, a.amount));
export const useDecideFloatChange = () => useImprestMutation((a: { changeId: string; approve: boolean; notes?: string }) =>
  repositories.imprest.decideFloatChange(a.changeId, a.approve, a.notes));
export const useTransitionPlan = () => useImprestMutation((a: { id: string; to: Parameters<Repo['transitionPlan']>[1]; notes?: string }) =>
  repositories.imprest.transitionPlan(a.id, a.to, a.notes));
export const useRequestReplenishment = () => useImprestMutation((a: { floatId: string; kind?: 'replenishment' | 'funding' }) =>
  repositories.imprest.requestReplenishment(a.floatId, a.kind));
export const useTransitionReplenishment = () => useImprestMutation((a: { id: string; to: Transition[1]; notes?: string; paymentReference?: string }) =>
  repositories.imprest.transitionReplenishment(a.id, a.to, { notes: a.notes, paymentReference: a.paymentReference }));
export const useSetCashAccount = () => useImprestMutation((a: { floatId: string; account: string }) => repositories.imprest.setCashAccount(a.floatId, a.account));
export const useRecordCount = () => useImprestMutation((a: { floatId: string; counted: number; note?: string }) =>
  repositories.imprest.recordCount(a.floatId, a.counted, a.note));
export const useSetClaimFloat = () => useImprestMutation((a: { claimId: string; floatId: string | null }) => repositories.imprest.setClaimFloat(a.claimId, a.floatId));
