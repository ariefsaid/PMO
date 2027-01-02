import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useExternalDomainOwnership } from '@/src/hooks/useExternalDomainOwnership';
import { repositories, type ProcurementWithRefs, type ProjectCommittedSpend } from '@/src/lib/repositories';
import { procurementsKey, requestedProcurementsKey } from './approvalsQueryKeys';
import { useOrgReadsErpLedger } from './useOrgReadsErpLedger';
import { useInboxQueryFn } from './inboxQueryFn';
import { requestedProcurementsOf } from '@/src/lib/approvals/inboxMappers';
import type { ProjectFinances } from '@/src/lib/projectFinances';
import { projectFinancesQuery } from '@/src/lib/projectRouteQueries';
import { projectProcurementsQuery } from '@/src/lib/routeQueries/projectArea';
import { vendorInvoicedProcurementsQuery } from '@/src/lib/routeQueries/financeReads';

export { procurementsKey } from './approvalsQueryKeys';

/**
 * Org-scoped procurement list. queryKey includes org_id so cache is tenant-scoped (FR-QRY-PROC-001).
 * `withRefs` (#769) is the Procurement index only: it adds the record-reference embeds for search/export
 * under its own cache key, so Approvals/dashboards keep the lean payload. Both keys share the
 * `['procurements', orgId]` prefix, so existing invalidations still refetch it. `lean` is the dashboards' list (PERF-DASH-1). `withSharedDetails`
 * adds the batched money/stage inputs needed by the shared procurement block under a third cache key.
 * `status: 'Requested'` is the approvals queue (Approvals page, nav count, approval tiles): the default row, server-filtered, under its own key.
 */
export function useProcurements(opts?: { narrow?: 'search' | 'link'; withRefs?: boolean; withSharedDetails?: boolean; lean?: boolean; homeReadyToPay?: boolean; status?: 'Requested' | 'Vendor Invoiced'; enabled?: boolean; scopeUserId?: string }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const withRefs = opts?.withRefs === true;
  const withSharedDetails = opts?.withSharedDetails === true;
  const lean = opts?.lean === true;
  const requested = opts?.status === 'Requested';
  // Payables: the lean rows of vendor-invoiced purchases only, the one status a payable can have.
  const invoiced = lean && opts?.status === 'Vendor Invoiced' && !opts?.narrow && !opts?.homeReadyToPay ? vendorInvoicedProcurementsQuery(orgId) : undefined;
  const ownRead = (context?: { signal?: AbortSignal }) => repositories.procurement.list({ signal: context?.signal, ...(opts?.narrow ? { narrow: opts.narrow } : opts?.homeReadyToPay ? { homeReadyToPay: true } : requested ? { status: 'Requested' } : lean ? { lean: true } : withSharedDetails
    ? { withRefs: true, withSharedDetails: true, ...(opts?.scopeUserId ? { scope: { userId: opts.scopeUserId } } : {}) }
    : withRefs ? { withRefs: true } : {}) });
  // N7: on the Approvals page the Requested queue comes from the one shared inbox read.
  const inboxRead = useInboxQueryFn(ownRead, requestedProcurementsOf);
  return useQuery<ProcurementWithRefs[]>({
    queryKey: invoiced?.queryKey ?? (opts?.narrow ? ['procurements', orgId, 'narrow', opts.narrow] : opts?.homeReadyToPay ? ['procurements', orgId, 'home-ready-to-pay'] : requested ? requestedProcurementsKey(orgId) : procurementsKey(orgId, withRefs, withSharedDetails, lean, opts?.scopeUserId)),
    queryFn: invoiced?.queryFn ?? (requested ? inboxRead : ownRead),
    enabled: Boolean(orgId) && opts?.enabled !== false,
  });
}

/**
 * Procurement for ONE project, filtered server-side. Keyed `['procurements', orgId, 'by-project', id]`, i.e. under the `['procurements', orgId]` prefix, so every
 * existing invalidation refetches it; the Overview and Procurement tabs share one cache entry.
 */
export function useProjectProcurements(projectId: string | null | undefined, opts?: { openCommitments?: boolean }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  // `openCommitments: false` is for a list that shows no commitment figure (the Procurement tab): its rows do not
  // wait for that read. It has its own key under the same prefix, so every invalidation refetches it. Money readers
  // keep the default, whose rows carry `open_commitment`.
  const rowsOnly = opts?.openCommitments === false;
  return useQuery<ProcurementWithRefs[]>({
    ...projectProcurementsQuery(orgId, projectId, rowsOnly),
    enabled: Boolean(orgId && projectId),
  });
}

/**
 * Committed spend for one project: the SQL open-commitment position, including the ERP ledger
 * treatment in ADR-0093. Powers the DecisionSupportPanel. Org-scoped via RLS.
 */
export type CommitmentSource = 'pmo' | 'not-tracked' | 'unavailable';
export type CommittedOtherCurrencies = ProjectCommittedSpend['otherCurrencies'];
const NO_OTHER_CURRENCIES: CommittedOtherCurrencies = [];

export function useProjectCommittedSpend(projectId: string | null | undefined, includeOwnership = false) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const query = useQuery<ProjectCommittedSpend>({
    queryKey: ['project-committed-spend', orgId, projectId],
    queryFn: () => repositories.procurement.getProjectCommittedSpend(projectId as string),
    enabled: Boolean(orgId && projectId),
  });
  // Reads the cache only, and follows it: the label changes when the project's finances arrive.
  const labour = useQuery<ProjectFinances>({ ...projectFinancesQuery(orgId, projectId ?? ''), enabled: false }).data?.actuals?.labour;
  const ownership = useExternalDomainOwnership(includeOwnership);
  const ledger = useOrgReadsErpLedger(includeOwnership);
  const commitmentSource: CommitmentSource | undefined = !includeOwnership
    ? undefined
    : ownership.isPending || ownership.isError || !ownership.data
      ? 'unavailable'
      : ownership.data.some((row) => row.domain === 'procurement') ? 'not-tracked' : 'pmo';
  const ledgerBasis = !includeOwnership || ledger.isPending || ledger.isError || ledger.data === undefined
    ? 'unavailable' as const
    : ledger.data ? 'erp' as const : 'pmo' as const;
  // `data` stays the project-currency figure every consumer formats with the project currency; amounts in other
  // currencies travel beside it so a consumer can say they exist instead of folding them into that figure.
  return {
    ...query, data: query.data?.amount, otherCurrencies: query.data?.otherCurrencies ?? NO_OTHER_CURRENCIES,
    commitmentSource, ledgerBasis, ownershipPending: ownership.isPending, ownershipError: ownership.isError,
    ledgerPending: includeOwnership && ledger.isPending, ledgerError: includeOwnership && ledger.isError,
    // Words only: what the project's finances say, when this session already holds them. No read starts here.
    spendingIncludesLabour: labour !== undefined && !labour.unknown,
  };
}

/**
 * Reserved spend for ONE project (ADR-0034): Σ total_value in Approved/Vendor Quoted/Quote Selected —
 * approved-but-not-yet-ordered demand. Powers the DecisionSupportPanel's Reserved/Available figures.
 * Org-scoped via RLS; query key carries orgId so the cache is tenant-scoped.
 */
export function useProjectReservedSpend(projectId: string | null | undefined) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const query = useQuery({
    queryKey: ['project-reserved-spend', orgId, projectId],
    queryFn: () => repositories.procurement.getProjectReservedSpend(projectId as string),
    enabled: Boolean(orgId && projectId),
  });
  return { ...query, data: query.data?.amount, projectCurrency: query.data?.projectCurrency,
    budgetCurrency: query.data?.budgetCurrency, otherCurrencies: query.data?.otherCurrencies ?? [] };
}

/** Home's supplier figures, summed by the server (2814). Under the `['procurements', orgId]` prefix, so every procurement invalidation refetches it. */
export function useSupplierPayablesTotals(today: string | null, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['procurements', orgId, 'supplier-totals', today],
    queryFn: () => repositories.procurement.getSupplierPayablesTotals(today as string),
    enabled: enabled && Boolean(orgId && today),
  });
}
