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
