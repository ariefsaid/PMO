import { repositories, type ProcurementWithRefs } from '@/src/lib/repositories';
import { MONEY_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { IncidentStatus } from '@/src/lib/db/incidents';

/**
 * The keys and reads the project page's sections share with the early route read (`projectAreaReads`), so a read
 * started with the navigation is the one the section finds when its code arrives.
 */

/** `rowsOnly`: the list's rows without the open-commitment figures, under its own key. */
export const projectProcurementsQuery = (orgId: string | undefined, projectId: string | null | undefined, rowsOnly = false) => ({
  queryKey: ['procurements', orgId, rowsOnly ? 'by-project-rows' : 'by-project', projectId],
  queryFn: ({ signal }: { signal: AbortSignal }): Promise<ProcurementWithRefs[]> => (rowsOnly
    ? repositories.procurement.listByProject(projectId as string, signal, { openCommitments: false })
    : repositories.procurement.listByProject(projectId as string, signal)),
});

export const erpPurchasesQuery = (orgId: string | undefined, projectId?: string) => ({
  queryKey: ['erp-purchases', orgId, projectId ?? null],
  queryFn: () => repositories.erpPurchases.list(projectId),
});

export const salesInvoicesQuery = (orgId: string | undefined, projectId?: string) => ({
  queryKey: ['salesInvoices', orgId, projectId ?? 'all'],
  queryFn: (): Promise<SalesInvoiceRow[]> => repositories.revenue.listInvoices(projectId ? { projectId } : undefined),
  ...MONEY_QUERY_OPTIONS,
});

export interface IncidentsPageArgs { page: number; pageSize: number; status?: IncidentStatus; search?: string; overdue?: boolean; projectId?: string; workOrderId?: string }

export const incidentsPageQuery = (orgId: string | undefined, args: IncidentsPageArgs) => ({
  queryKey: ['incidents', orgId, 'page', args.status ?? 'all', args.search ?? '', args.overdue ? 'overdue' : 'any', args.projectId ?? '', args.workOrderId ?? '', args.page, args.pageSize],
  queryFn: () => repositories.incident.listPage(args),
});

export const incidentsCountQuery = (orgId: string | undefined, scope: { projectId?: string; workOrderId?: string }) => ({
  queryKey: ['incidents', orgId, 'count', scope.projectId ?? '', scope.workOrderId ?? ''],
  queryFn: () => repositories.incident.count({ projectId: scope.projectId, workOrderId: scope.workOrderId }),
});
