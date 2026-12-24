import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { documentCategoryLabel } from '@/src/lib/documentCategories';
import { i18next } from '@/src/lib/i18n';
import { repositories, type DocStatus } from '@/src/lib/repositories';
import { statusLabel } from '@/src/lib/status/statusMap';

type Translate = Parameters<typeof statusLabel>[2] & Parameters<typeof documentCategoryLabel>[0];

export const DOCUMENT_PAGE_SIZE = 50;

/** The translated names the register searches and sorts by. They are part of the register read's key. */
export const documentCategoryNames = (t: Translate): Record<string, string> => Object.fromEntries(
  ['Drawing', 'Specification', 'Report', 'Transmittal', 'Submittal', 'Certificate', 'Other', 'Reference', 'Delivery record']
    .map((name) => [name, documentCategoryLabel(t, name)]),
);
export const documentStatusNames = (t: Translate): Record<string, string> => Object.fromEntries(
  ['Draft', 'Issued', 'Approved', 'Rejected', 'Closed', 'Superseded'].map((status) => [status, statusLabel('document', status as DocStatus, t)]),
);

/** The register read as the tab opens without address filters. */
export const documentRegisterFirstPage = (t: Translate): DocumentRegisterPageOptions => ({
  page: 1, pageSize: DOCUMENT_PAGE_SIZE, search: '', category: '', status: '', source: '', sortKey: 'title', sortDirection: 'asc',
  grouped: false, drawerId: null, categoryLabels: documentCategoryNames(t), statusLabels: documentStatusNames(t),
  revisionLabel: t('project:projectDetail.documents.revLabel', 'Rev'),
});

/** The tab's own read and key. The names must be translated first, because the key holds them. */
export async function documentRegisterFirstPageQuery(orgId: string | undefined, projectId: string) {
  if (!i18next.isInitialized) await new Promise<void>((started) => i18next.on('initialized', () => started()));
  await i18next.loadNamespaces(['project', 'status']);
  const options = documentRegisterFirstPage(i18next.getFixedT(null, 'project'));
  return { queryKey: ['project-documents', orgId, projectId, 'register', options] as const, queryFn: () => repositories.document.listRegisterPage(projectId, options) };
}
