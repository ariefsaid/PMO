import { repositories } from '../repositories';
import { SESSION_QUERY_OPTIONS } from '../queryPolicies';
import type { ImprestFloatFilters } from '../db/imprest';
import type { QcrListFilter } from '../db/quantityChanges';
import type { MaterialRequestPageFilter } from '../repositories/materialRequests';
import type { UsageStandardFilter } from '../repositories/usageStandards';
import type { TransferStatus } from '../repositories/stockTransfers';
import { crewsKey } from './listFirstReads';

/**
 * The site and operations pages' first reads, shared by the pages' hooks and the early route read. The repositories
 * that only these pages use load with the read, so the first download does not carry them for every other page.
 */
export const MATERIAL_REQUEST_QUERY_ROOT = 'material-requests';
export const USAGE_STANDARD_QUERY_ROOT = 'usage-standards';
export const CHECK_IN_REQUESTS_KEY = 'phone-check-in-requests';
export const ATTENDANCE_TARGET_KEY = 'attendance-target';
export const ATTENDANCE_RATE_KEY = 'attendance-rate';
/** The reads that show attendance days: every write of an attendance day refreshes them. */
export const ATTENDANCE_QUERY_ROOTS = ['attendance-day', 'attendance-awaiting'] as const;

/** One download per repository, shared by the reads that start together. A failed download is tried again by the next read. */
const once = <T>(load: () => Promise<T>) => {
  let loading: Promise<T> | undefined;
  return () => (loading ??= load().catch((error) => { loading = undefined; throw error; }));
};
const materialRequests = once(() => import('@/src/lib/repositories/materialRequests').then(({ materialRequestRepository }) => materialRequestRepository));
const usageStandards = once(() => import('@/src/lib/repositories/usageStandards').then(({ usageStandardRepository }) => usageStandardRepository));
const stockTransfers = once(() => import('@/src/lib/repositories/stockTransfers').then(({ stockTransfersRepository }) => stockTransfersRepository));
const crewRepositories = once(() => import('@/src/lib/repositories/crews'));
const phoneCheckIn = once(() => import('@/src/lib/repositories/phoneCheckIn').then(({ phoneCheckInRepository }) => phoneCheckInRepository));

export const materialRequestWaitingQuery = (orgId: string | undefined) => ({
  queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'waiting'] as const,
  queryFn: () => materialRequests().then((repo) => repo.waitingForMe()),
});
export const materialRequestPagesQuery = (orgId: string | undefined, filter: MaterialRequestPageFilter, page: number, pageSize?: number) => ({
  queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'pages', filter, page, ...(pageSize ? [pageSize] : [])],
  queryFn: () => materialRequests().then((repo) => pageSize ? repo.page(filter, page, pageSize) : repo.page(filter, page)),
});
export const materialRequestCountQuery = (orgId: string | undefined, filter: MaterialRequestPageFilter) => ({
  queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'count', filter] as const,
  queryFn: () => materialRequests().then((repo) => repo.count(filter)),
});
export const materialRequestHeadersQuery = (orgId: string | undefined, ids: string[]) => ({
  queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'headers', ids] as const,
  queryFn: () => materialRequests().then((repo) => repo.headers(ids)),
});
export const materialRequestQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'one', id] as const,
  queryFn: () => materialRequests().then((repo) => repo.get(id as string)),
});

export const crewsQuery = (orgId: string | undefined) => ({
  queryKey: crewsKey(orgId),
  queryFn: () => crewRepositories().then(({ crewRepository }) => crewRepository.list()),
});
export const checkInRequestsQuery = (userId: string | undefined) => ({
  queryKey: [CHECK_IN_REQUESTS_KEY, userId] as const,
  queryFn: () => phoneCheckIn().then((repo) => repo.requests()),
});
export const attendanceTargetQuery = (orgId: string | undefined) => ({
  queryKey: [ATTENDANCE_TARGET_KEY, orgId] as const,
  queryFn: () => crewRepositories().then(({ attendanceRateRepository }) => attendanceRateRepository.target()),
  ...SESSION_QUERY_OPTIONS,
});

export const usageStandardsListQuery = (orgId: string | undefined, filter: UsageStandardFilter) => ({
  queryKey: [USAGE_STANDARD_QUERY_ROOT, orgId, 'list', filter] as const,
  queryFn: () => usageStandards().then((repo) => repo.list(filter)),
});
export const usageStandardMatchCountsQuery = (orgId: string | undefined) => ({
  queryKey: [USAGE_STANDARD_QUERY_ROOT, orgId, 'match-counts'] as const,
  queryFn: () => usageStandards().then((repo) => repo.matchCounts()),
});

export const transferSettingsQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-transfer-settings', orgId] as const,
  queryFn: () => stockTransfers().then((repo) => repo.settings.get()),
  staleTime: 60_000,
});
export const stockTransfersQuery = (orgId: string | undefined, status?: TransferStatus) => ({
  queryKey: ['stock-transfers', orgId, status ?? 'all'] as const,
  queryFn: () => stockTransfers().then((repo) => repo.list(status)),
});
export const stockTransferQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['stock-transfer', orgId, id] as const,
  queryFn: () => stockTransfers().then((repo) => repo.get(id!)),
});
export const proofStatusQuery = (orgId: string | undefined, status?: 'outstanding' | 'complete') => ({
  queryKey: ['stock-proof-status', orgId, status ?? 'all'] as const,
  queryFn: () => stockTransfers().then((repo) => repo.proofStatus({ status })),
});

export const safetySummaryQuery = (orgId: string | undefined, project: string | null, month: string | null) => ({
  queryKey: ['safety-days', orgId, 'summary', project, month] as const,
  queryFn: () => repositories.safetyDay.getSummary(project, month),
});
export const safetyTargetsQuery = (orgId: string | undefined) => ({
  queryKey: ['safety-targets', orgId] as const,
  queryFn: () => repositories.safetyDay.getTargets(),
  ...SESSION_QUERY_OPTIONS,
});

export const quantityChangesListQuery = (orgId: string | undefined, filter: QcrListFilter, page: number) => ({
  queryKey: ['quantity-changes', orgId, 'list', filter, page] as const,
  queryFn: () => repositories.quantityChange.list(filter, page),
});

export const imprestFloatsPageQuery = (orgId: string | undefined, page = 1, filters: ImprestFloatFilters = {}, pageSize?: number) => {
  const hasFilters = Object.keys(filters).length > 0;
  return {
    queryKey: pageSize ? ['imprest-floats', orgId, 'pages', filters, page, pageSize] : ['imprest-floats', orgId, 'pages', filters, page],
    queryFn: () => pageSize ? repositories.imprest.listFloats(page, filters, pageSize) : hasFilters ? repositories.imprest.listFloats(page, filters) : repositories.imprest.listFloats(page),
  };
};
/** One site-cash float's record: its own root per read, each listed in `IMPREST_QUERY_ROOTS` so every write refreshes it. */
export const imprestFloatQuery = (orgId: string | undefined, floatId: string | null | undefined) => ({
  queryKey: ['imprest-float', orgId, floatId] as const,
  queryFn: () => repositories.imprest.getFloat(floatId as string),
});
export const imprestFloatChangesQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-float-changes', orgId, floatId] as const,
  queryFn: () => repositories.imprest.listFloatChanges(floatId as string),
});
export const imprestPlansQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-plans', orgId, floatId] as const,
  queryFn: () => repositories.imprest.listPlans(floatId as string),
});
export const imprestPositionQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-position', orgId, floatId] as const,
  queryFn: () => repositories.imprest.getPosition(floatId as string),
});
export const imprestReplenishmentsQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-replenishments', orgId, floatId] as const,
  queryFn: () => repositories.imprest.listReplenishments(floatId as string),
});
export const imprestCountsQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-counts', orgId, floatId] as const,
  queryFn: () => repositories.imprest.listCounts(floatId as string),
});
export const imprestFloatClaimsQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-float-claims', orgId, floatId] as const,
  queryFn: () => repositories.imprest.listFloatClaims(floatId as string),
});
export const imprestPostingStatesQuery = (orgId: string | undefined, floatId: string | undefined) => ({
  queryKey: ['imprest-posting-states', orgId, floatId] as const,
  queryFn: () => repositories.imprest.listPostingStates(floatId as string),
});
