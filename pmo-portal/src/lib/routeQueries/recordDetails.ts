import { repositories } from '@/src/lib/repositories';
import { procurementDetailKey } from '@/src/hooks/procurementQueryKeys';

/**
 * The first read of each detail page, built once so the route preload and the page hook share one key and one
 * read. A preload that used another key would make the page ask a second time.
 */
export const procurementDetailQuery = (orgId: string | undefined, id: string | undefined, userId: string | undefined, role: string | undefined) => ({
  queryKey: [...procurementDetailKey(orgId, id), userId, role] as const,
  queryFn: () => repositories.procurement.get(id!),
});

export const meetingQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['meeting', orgId, id] as const,
  queryFn: () => repositories.meeting.get(id!),
});

export const incidentQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['incident', orgId, id] as const,
  queryFn: () => repositories.incident.get(id!),
});

export const siteReportQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['daily-site-reports', orgId, 'detail', id] as const,
  queryFn: () => repositories.dailySiteReport.get(id as string),
});

export const personQuery = (orgId: string | undefined, id: string) => ({
  queryKey: ['people', orgId, id] as const,
  queryFn: () => repositories.documentExpiry.getPerson(id),
});

export const subjectDocumentsQuery = (orgId: string | undefined, kind: Parameters<typeof repositories.documentExpiry.listForSubject>[0], subjectId: string) => ({
  queryKey: ['document-expiry', orgId, 'subject', kind, subjectId] as const,
  queryFn: () => repositories.documentExpiry.listForSubject(kind, subjectId),
});

export const salesInvoiceQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['salesInvoice', orgId, id] as const,
  queryFn: () => repositories.revenue.getInvoice(id!),
});

export const incomingPaymentQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['incomingPayment', orgId, id] as const,
  queryFn: () => repositories.revenue.getPayment(id!),
});

export const quantityChangeQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['quantity-changes', orgId, 'detail', id] as const,
  queryFn: () => repositories.quantityChange.get(id!),
});

export const certificateViewQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['subcontract-certificates', orgId, 'view', id] as const,
  queryFn: () => repositories.subcontractCertificates.view(id!),
});

/** The material completion read of one work order; its code loads with the read, not with the start-up file. */
export const materialCompletionQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['wo-material-completion', orgId, id ?? null] as const,
  queryFn: () => import('@/src/lib/repositories/stockSiteWork').then(({ stockSiteWorkRepository }) => stockSiteWorkRepository.completion(id!)),
});
