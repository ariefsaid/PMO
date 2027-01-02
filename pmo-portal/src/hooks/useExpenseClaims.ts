import { expensePageQuery } from '@/src/lib/routeQueries/useExpenseClaims';
import { expenseClaimLinesQuery, expenseClaimQuery } from '@/src/lib/routeQueries/recordDetails';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  repositories,
  type ExpenseClaimFilters, type ExpenseClaimInput, type ExpenseClaimPatch, type ExpenseClaimRoute,
  type ExpenseClaimStatus, type ExpenseClaimWithRefs, type ExpenseKind, type ExpenseLineInput,
} from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { expenseClaimsAwaitingKey } from './approvalsQueryKeys';
import { useInboxQueryFn } from './inboxQueryFn';
import { expenseClaimsAwaitingOf } from '@/src/lib/approvals/inboxMappers';
export { expenseClaimsAwaitingKey } from './approvalsQueryKeys';

/** Expense claims (#775) over the repository seam (ADR-0017). Keys carry org_id (tenant scope). */
export const EXPENSE_QUERY_ROOTS = [
  'expense-claims', 'expense-claim', 'expense-claim-lines', 'expense-claim-route',
  'expense-advance-outstanding', 'expense-advance-aging', 'expense-claims-awaiting',
] as const;

export interface ExpenseClaimAwaiting {
  claim: ExpenseClaimWithRefs;
  route: ExpenseClaimRoute | null;
}

/** The newest 200 claims of a filter, with `truncated`. `every` reads all of them instead, for a caller that needs the older ones. */
export function useExpenseClaims(filters: ExpenseClaimFilters = {}, { every = false }: { every?: boolean } = {}) {
  return useOrgQuery(every ? ['expense-claims', filters, 'every'] : ['expense-claims', filters], async () => (
    every ? { rows: await repositories.expenseClaim.listEvery(filters), truncated: false } : repositories.expenseClaim.list(filters)
  ));
}

/**
 * One numbered page of the Expenses list (#843), plus a server count for the same filters so the list reads
 * "Showing 1 to 50 of 205". The previous page stays on screen while the next one loads. A failed count leaves `total`
 * unknown rather than claiming the loaded rows are all there are.
 */
export function useExpenseClaimPages(filters: ExpenseClaimFilters = {}, page = 1, pageSize?: number) {
  const orgId = useOrgId();
  const pages = useQuery({
    ...expensePageQuery(orgId, filters, page, pageSize),
    placeholderData: keepPreviousData,
    enabled: Boolean(orgId),
  });
  const count = useQuery({
    queryKey: ['expense-claims', orgId, filters, 'count'],
    queryFn: async () => {
      try {
        return await repositories.expenseClaim.count(filters);
      } catch {
        return undefined;
      }
    },
    enabled: Boolean(orgId),
  });
  return { ...pages, total: count.data };
}

export function useExpenseClaim(id: string | undefined) {
  const orgId = useOrgId();
  return useQuery({ ...expenseClaimQuery(orgId, id), enabled: Boolean(id) && Boolean(orgId) });
}

export function useExpenseClaimLines(id: string | undefined) {
  const orgId = useOrgId();
  return useQuery({ ...expenseClaimLinesQuery(orgId, id), enabled: Boolean(id) && Boolean(orgId) });
}

/** The purchases that the lines of a claim name, by id. A purchase that the person cannot open is absent. Every line shares one read. */
export function useClaimPurchases(ids: readonly string[]) {
  const key = [...new Set(ids)].sort();
  return useOrgQuery(['expense-claim-purchases', key], async () => {
    const { claimPurchaseReads } = await import('@/src/lib/repositories/expenseClaims');
    return claimPurchaseReads.named(key);
  }, { enabled: key.length > 0, select: (rows) => new Map(rows.map((row) => [row.id, row])) });
}

/** The route of ONE Submitted record (detail page). */
export function useExpenseClaimRoute(id: string | undefined, status: ExpenseClaimStatus | undefined) {
  return useOrgQuery(
    ['expense-claim-route', id],
    async () => (await repositories.expenseClaim.routes([id as string]))[0] ?? null,
    { enabled: Boolean(id) && status === 'Submitted' },
  );
}

export function useExpenseAdvanceOutstanding(advanceId: string | null | undefined) {
  return useOrgQuery(['expense-advance-outstanding', advanceId], () => repositories.expenseClaim.outstanding(advanceId as string), { enabled: Boolean(advanceId) });
}

export function useExpenseAdvanceAging() {
  return useOrgQuery(['expense-advance-aging'], () => repositories.expenseClaim.aging());
}

/** Bucket totals over every visible advance (the aggregate read), not a sum of the capped list. */
export function useExpenseAdvanceAgingTotals() {
  return useOrgQuery(['expense-advance-aging', 'totals'], () => repositories.expenseClaim.agingTotals());
}

/** The signed-in user's own outstanding advances, filtered on the server before the page cap (claim form choices).
 *  With `withFloat` each row also carries `floatId`, read from the advance records themselves: `null` is off-float and
 *  `undefined` means that advance's float was not returned (unknown, never off-float). The float read is part of this
 *  one query, so a failure of either shows as the same error and one retry repeats both. */
export function useOwnExpenseAdvances(opts: { withFloat?: boolean } = {}) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  return useQuery({
    queryKey: opts.withFloat ? ['expense-advance-aging', orgId, 'own', userId, 'float'] : ['expense-advance-aging', orgId, 'own', userId],
    queryFn: async () => {
      const own = await repositories.expenseClaim.aging({ claimantId: userId as string });
      if (!opts.withFloat) return own;
      // Loaded when asked for, so the claim-form reads stay out of every other screen that imports this file.
      const { ownAdvanceReads } = await import('@/src/lib/repositories/expenseClaims');
      const floats = await ownAdvanceReads.floats(userId as string, own.rows.map((r) => r.advanceId));
      return { ...own, rows: own.rows.map((r) => ({ ...r, floatId: floats.has(r.advanceId) ? floats.get(r.advanceId) : undefined })) };
    },
    enabled: Boolean(orgId) && Boolean(userId),
  });
}

/**
 * Submitted records with their routes: one list read + ONE routes call. A failed routes read leaves the rows
 * unrouted (the FR-APR-035 fallback): the inbox then shows them to every approval-rank viewer and the RPC still
 * refuses anyone the route excludes.
 */
export function useExpenseClaimsAwaitingDecision(enabled = true) {
  const orgId = useOrgId();
  const queryFn = useInboxQueryFn(async (): Promise<ExpenseClaimAwaiting[]> => {
    const first = await repositories.expenseClaim.list({ status: 'Submitted' });
    // The list stops at the newest 200. A cut list is read again in full, so the oldest waiting claim can be reached (REQ-21).
    const rows = first.truncated ? await repositories.expenseClaim.listEvery({ status: 'Submitted' }) : first.rows;
    const routes = await repositories.expenseClaim.routes(rows.map((r) => r.id)).catch(() => [] as ExpenseClaimRoute[]);
    const byId = new Map(routes.map((r) => [r.claimId, r]));
    return rows.map((claim) => ({ claim, route: byId.get(claim.id) ?? null }));
  }, expenseClaimsAwaitingOf);
  return useQuery({
    queryKey: expenseClaimsAwaitingKey(orgId),
    queryFn,
    enabled: Boolean(orgId) && enabled,
  });
}

interface UpdateArgs { id: string; kind: ExpenseKind; patch: ExpenseClaimPatch }
interface AddLineArgs { claimId: string; input: ExpenseLineInput }
interface UpdateLineArgs { id: string; input: ExpenseLineInput }
interface TransitionArgs { id: string; to: ExpenseClaimStatus; notes?: string | null; paymentReference?: string | null }
interface ReturnArgs { id: string; amount: number; reference: string | null }

/** Every write refreshes every expense read: list, record, lines, route, outstanding, aging and the inbox are
 *  views of one set of facts on screens that sit side by side. */
export function useExpenseClaimMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    for (const root of EXPENSE_QUERY_ROOTS) void qc.invalidateQueries({ queryKey: [root] });
  };
  const create = useMutation({ mutationFn: (input: ExpenseClaimInput) => repositories.expenseClaim.create(input), onSuccess: invalidate });
  const update = useMutation({ mutationFn: ({ id, kind, patch }: UpdateArgs) => repositories.expenseClaim.update(id, kind, patch), onSuccess: invalidate });
  const addLine = useMutation({ mutationFn: ({ claimId, input }: AddLineArgs) => repositories.expenseClaim.addLine(claimId, input), onSuccess: invalidate });
  const updateLine = useMutation({ mutationFn: ({ id, input }: UpdateLineArgs) => repositories.expenseClaim.updateLine(id, input), onSuccess: invalidate });
  const removeLine = useMutation({ mutationFn: (id: string) => repositories.expenseClaim.removeLine(id), onSuccess: invalidate });
  const transition = useMutation({
    mutationFn: ({ id, to, notes, paymentReference }: TransitionArgs) =>
      repositories.expenseClaim.transition(id, to, { notes: notes ?? null, paymentReference: paymentReference ?? null }),
    onSuccess: (_data, { to }) => {
      invalidate();
      if (to === 'Approved' || to === 'Rejected') safeTrack(() => trackJobDone('DIR-2'));
      if (to === 'Paid') safeTrack(() => trackJobDone('AP-4', 'CF-FIN-5'));
      if (to === 'Submitted') safeTrack(() => trackJobDone('ENG-8'));
    },
  });
  const recordReturn = useMutation({
    mutationFn: ({ id, amount, reference }: ReturnArgs) => repositories.expenseClaim.recordReturn(id, amount, reference),
    onSuccess: invalidate,
  });
  return { create, update, addLine, updateLine, removeLine, transition, recordReturn };
}
