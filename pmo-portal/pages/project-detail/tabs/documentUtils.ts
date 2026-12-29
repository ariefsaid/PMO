import type { DocStatus } from '@/src/lib/db/documents';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';

export const isMicrosoftFolder = (doc: ProjectDocumentRow) => doc.source === 'onedrive' && doc.ms_item_kind === 'folder';

/** Every document status, in the order the filter offers them. */
export const DOC_STATUSES: readonly DocStatus[] = ['Draft', 'Issued', 'Approved', 'Rejected', 'Closed', 'Superseded'];
