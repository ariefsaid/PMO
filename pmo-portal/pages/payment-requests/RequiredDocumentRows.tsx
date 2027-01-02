import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/src/components/blocks/Toast';
import { usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { formatDay } from '@/src/lib/format';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useRefusalText } from '@/src/lib/refusals';
import { OTHER_FILES, versionOf } from './documentFiles';
import { DocumentRows, type DocumentRowFile } from './DocumentRows';
import { FileViewer } from './FileViewer';

export interface RequiredDocumentRowsProps {
  documents: PaymentRequestDetail['documents'];
  files: PaymentRequestDetail['files'];
  requestId: string;
  /** False once the request is sent and not returned. */
  canEdit: boolean;
  /** Shows a file in the place that the page chose. Without it the file opens under the rows. */
  onView?: (file: PaymentRequestDetail['files'][number]) => void;
  /** The file that stands open in that place. */
  openFileId?: string;
  /** When the request was last sent. A newer version attached after it is marked. */
  sentAt?: string;
}

/** One row for each required document, with its files. While the request can change, each change goes to the server at once. */
export const RequiredDocumentRows: React.FC<RequiredDocumentRowsProps> = ({ documents, files, requestId, canEdit, onView, openFileId, sentAt }) => {
  const { t } = useTranslation('paymentRequests');
  const { toast } = useToast();
  const refusalOf = useRefusalText();
  const { upload, attach, detach } = usePaymentRequestMutations();
  const [viewed, setViewed] = useState<PaymentRequestDetail['files'][number] | null>(null);
  const [failed, setFailed] = useState<{ documentId: string; file: File; replaces?: string }[]>([]);

  const change = async (work: () => Promise<unknown>) => {
    try { await work(); } catch (err) { const { headline, detail } = refusalOf(err); toast(headline, detail, 'warning'); }
  };
  const store = async (documentId: string, file: File, replaces?: string) => {
    try { await upload.mutateAsync({ requestId, file, documentIds: documentId === OTHER_FILES ? [] : [documentId], replacesFileId: replaces ?? null }); }
    catch { setFailed((now) => [...now, { documentId, file, replaces }]); }
  };
  const rowFile = (file: PaymentRequestDetail['files'][number]): DocumentRowFile => {
    const version = versionOf(file, files);
    const before = sentAt && file.uploaded_at > sentAt ? files.find((f) => f.id === file.replaces_file_id) : undefined;
    return { key: file.id, name: file.name, canView: true, detail: version > 1 ? t('documents.version', 'version {{version}}', { version }) : undefined,
      changed: before && { earlierKey: before.id, earlierName: before.name, label: t('documents.earlier', 'Version {{version}}, {{date}}:', { version: version - 1, date: formatDay(before.uploaded_at) }) } };
  };
  const failedOf = (documentId: string): DocumentRowFile[] => failed.flatMap((f, i) => (f.documentId === documentId ? [{ key: `failed-${i}`, name: f.file.name, state: 'failed' as const }] : []));
  const saved = (key: string) => files.find((f) => f.id === key);
  const used = new Set(documents.flatMap((d) => d.file_ids));
  const older = new Set(files.flatMap((f) => f.replaces_file_id ?? []));

  return (
    <>
      <DocumentRows canEdit={canEdit} openKey={openFileId} busy={upload.isPending || attach.isPending || detach.isPending}
        rows={documents.map((d) => ({ id: d.id, name: d.name, note: d.note, files: [...d.file_ids.flatMap((id) => saved(id) ?? []).map(rowFile), ...failedOf(d.id)] }))}
        others={[...files.filter((f) => !used.has(f.id) && !older.has(f.id)).map(rowFile), ...failedOf(OTHER_FILES)]}
        onView={(key) => { const file = saved(key); if (file) (onView ?? setViewed)(file); }}
        onAdd={(documentId, chosen) => { for (const file of chosen) void store(documentId, file); }}
        onReplace={(documentId, key, file) => void store(documentId, file, saved(key)?.id)}
        onUseFor={(documentId, key) => { const file = saved(key); if (file) void change(() => attach.mutateAsync({ requestId, path: file.path, name: file.name, size: file.size, mime: file.mime, documentIds: [documentId] })); }}
        onRemove={(documentId, key) => { if (saved(key)) void change(() => detach.mutateAsync({ documentId, fileId: key })); else setFailed((now) => now.filter((_, i) => `failed-${i}` !== key)); }}
        onRetry={(key) => { const at = Number(key.replace('failed-', '')); const again = failed[at]; setFailed((now) => now.filter((_, i) => i !== at)); if (again) void store(again.documentId, again.file, again.replaces); }} />
      {viewed && <div className="p-[var(--space-content-inset)]"><FileViewer file={viewed} onClose={() => setViewed(null)} /></div>}
    </>
  );
};
