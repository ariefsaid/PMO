import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { useDailySiteReportMutations } from '@/src/hooks/useDailySiteReports';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDay } from '@/src/lib/format';
import type { DsrPhoto, DsrReport } from '@/src/lib/db/dailySiteReports';

/**
 * FR-DSR-008: the paper form's photo (required to validate, not to save) and other site photos, in the private
 * bucket. On a phone the picker opens the camera. A failed upload keeps the draft and offers Retry.
 *
 * #3297: a wrong paper-form photo on a submitted report can be removed by its uploader or an Admin, and the
 * removal is written to the report history. The report keeps one, so the control hides on the last one.
 */
export const SiteReportPhotos: React.FC<{
  report: DsrReport;
  photos: DsrPhoto[];
  canWrite: boolean;
  /** #3297: who is looking, so the removal control follows the database's uploader-or-Admin rule. */
  currentUserId?: string | null;
  isAdmin?: boolean;
}> = ({ report, photos, canWrite, currentUserId = null, isAdmin = false }) => {
  const { t } = useTranslation('siteReport');
  const { uploadPhoto, removePhoto } = useDailySiteReportMutations();
  const input = useRef<HTMLInputElement>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [kind, setKind] = useState<DsrPhoto['kind']>('paper_form');
  const [failed, setFailed] = useState<{ file: File; kind: DsrPhoto['kind']; message: string; retryable: boolean } | null>(null);
  const [removing, setRemoving] = useState<DsrPhoto | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // #2897 / #3162: photos are accepted while the report is editable; a submitted report awaiting validation takes
  // only the paper-form photo (the server's rule, dsr_photo_addable). The section offers exactly that, whatever the
  // caller passes; a refusal read on a submitted report says the rule instead of a generic failure.
  const editable = report.status === 'draft' || report.status === 'returned';
  const allowed = (k: DsrPhoto['kind']) => canWrite && (editable || (awaiting && k === 'paper_form'));
  const awaiting = report.status === 'submitted' || report.status === 'waiting_check';
  const writable = allowed('paper_form');
  const submittedNote = () => t('photos.submittedOnly', 'Photos can be added only before the report is submitted.');
  const paperForms = photos.filter((p) => p.kind === 'paper_form').length;

  // The database allows its uploader or an Admin, and refuses the last paper-form photo. The control follows.
  const mayRemove = (p: DsrPhoto) => p.kind === 'paper_form' && awaiting && paperForms > 1
    && (isAdmin || (currentUserId !== null && p.uploaded_by_id === currentUserId));

  const send = async (file: File) => {
    if (!allowed(kind)) {
      setFailed({ file, kind, message: submittedNote(), retryable: false });
      return;
    }
    setFailed(null);
    try {
      await uploadPhoto.mutateAsync({ report, file, kind });
    } catch (err) {
      // 42501 on this path is the database's submitted-report rule (see uploadPhoto); the mapped
      // sentence replaces the generic permission headline, and a retry cannot change it.
      const { headline, classification } = classifyMutationError(err, { '42501': submittedNote() });
      setFailed({ file, kind, message: headline, retryable: classification !== 'override' });
    }
  };
  const open = async (path: string) => {
    setOpenError(null);
    try { const url = await repositories.dailySiteReport.photoUrl(path); window.open(url, '_blank', 'noopener'); } catch (err) { setOpenError(classifyMutationError(err).headline); }
  };
  const pick = (k: DsrPhoto['kind']) => { setKind(k); input.current?.click(); };
  const remove = async () => {
    if (!removing) return;
    setRemoveError(null);
    try {
      await removePhoto.mutateAsync(removing);
      setRemoving(null);
    } catch (err) {
      setRemoveError(classifyMutationError(err).headline);
    }
  };

  return (
    <RecordSection title={t('photos.title', 'Photos')} data-testid="dsr-photos"
      actions={writable ? (
        <span className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => pick('paper_form')} loading={uploadPhoto.isPending && kind === 'paper_form'}>{t('photos.addForm', 'Photo of paper form')}</Button>
          {editable && <Button variant="ghost" onClick={() => pick('other')} loading={uploadPhoto.isPending && kind === 'other'}>{t('photos.addOther', 'Other photo')}</Button>}
        </span>
      ) : undefined}>
      {writable && <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label={t('photos.file', 'Photo file')}
        data-testid="dsr-photo-input"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} />}
      {failed && (
        <p role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-foreground">
          {allowed(failed.kind) ? failed.message : submittedNote()}
          {allowed(failed.kind) && failed.retryable && <Button variant="outline" size="sm" onClick={() => void send(failed.file)}>{t('photos.retry', 'Retry')}</Button>}
        </p>
      )}
      {openError && <p role="alert">{openError}</p>}
      {photos.length === 0 ? (
        <p className="text-muted-foreground">{t('photos.none', 'No photos yet')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {photos.map((p) => (
            <li key={p.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
              <button type="button" className="text-left text-primary-text hover:underline" onClick={() => void open(p.file_path)}>
                {p.file_path.split('/').pop()}
              </button>
              <span className="flex items-center gap-2">
                {p.kind === 'paper_form' && <StatusPill variant="neutral">{t('photos.paperForm', 'Paper form')}</StatusPill>}
                <span className="tabular-nums text-muted-foreground">{formatDay(p.created_at)}</span>
                {mayRemove(p) && (
                  <Button variant="ghost" size="sm" aria-label={`${t('photos.remove', 'Remove')} ${p.file_path.split('/').pop()}`}
                    onClick={() => { setRemoveError(null); setRemoving(p); }}>{t('photos.remove', 'Remove')}</Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        tone="destructive"
        title={t('photos.removeTitle', 'Remove the paper-form photo?')}
        description={t('photos.removeBody', 'The removal is kept in the report history.')}
        confirmLabel={t('photos.removeConfirm', 'Remove photo')}
        loading={removePhoto.isPending}
        error={removeError}
        onCancel={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </RecordSection>
  );
};
