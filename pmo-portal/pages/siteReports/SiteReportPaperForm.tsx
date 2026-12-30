import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { InsetSection, RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { repositories } from '@/src/lib/repositories';
import { useDailySiteReportMutations } from '@/src/hooks/useDailySiteReports';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { DsrPhoto, DsrReport } from '@/src/lib/db/dailySiteReports';

/** The camera picker for the paper form photo: on a phone the file input opens the camera. A failed upload says so and can be tried again. */
function usePaperFormPicker(report: DsrReport | undefined, enabled: boolean) {
  const { t } = useTranslation('siteReport');
  const { uploadPhoto } = useDailySiteReportMutations();
  const input = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState<{ file: File; message: string; retryable: boolean } | null>(null);
  const send = async (file: File) => {
    if (!report) return;
    setFailed(null);
    try { await uploadPhoto.mutateAsync({ report, file, kind: 'paper_form' }); } catch (err) {
      const { headline, classification } = classifyMutationError(err);
      setFailed({ file, message: headline || t('paper.uploadFailed', 'The photo could not be added.'), retryable: classification !== 'override' });
    }
  };
  const node = enabled ? (
    <>
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label={t('photos.file', 'Photo file')} data-testid="dsr-paper-form-input"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} />
      {failed && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-foreground">
          {failed.message}
          {failed.retryable && <Button variant="outline" size="sm" onClick={() => void send(failed.file)}>{t('photos.retry', 'Retry')}</Button>}
        </p>
      )}
    </>
  ) : null;
  return { open: () => input.current?.click(), node, pending: uploadPhoto.isPending };
}

/**
 * The paper form beside the lines (pictures sr-entry and sr-phone). It shows the report's latest paper-form photo, so the person types the lines
 * from the sheet they hold. With no photo it says that one is needed before the report is sent. The photo is read through one signed address,
 * and only while the panel is on screen. The photos section below keeps adding and removing photos.
 */
export const SiteReportPaperForm: React.FC<{ photos: DsrPhoto[]; reportId: string; report?: DsrReport; className?: string }> = ({ photos, reportId, report, className }) => {
  const { t } = useTranslation('siteReport');
  const paper = [...photos].filter((p) => p.kind === 'paper_form').sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  const url = useQuery({
    queryKey: ['daily-site-reports', 'paper-form-url', reportId, paper?.file_path ?? null],
    queryFn: () => repositories.dailySiteReport.photoUrl(paper!.file_path),
    enabled: Boolean(paper),
    staleTime: 30_000,
    gcTime: 30_000,
  });
  const enlarge = () => { if (url.data) window.open(url.data, '_blank', 'noopener'); };
  const picker = usePaperFormPicker(report, !paper && Boolean(report));

  return (
    <RecordSection title={t('paper.title', 'Paper form')} className={className} data-testid="dsr-paper-form"
      actions={paper ? <Button variant="outline" size="sm" onClick={enlarge} disabled={!url.data}>{t('paper.enlarge', 'Enlarge')}</Button> : undefined}>
      {paper ? (
        url.data
          ? <InsetSection as="div" variant="surface" compact><img src={url.data} alt={t('paper.alt', 'Photo of the paper form')} className="max-h-96 w-full object-contain" data-testid="dsr-paper-form-image" /></InsetSection>
          : url.isError
            ? <p role="alert" className="text-sm text-foreground">{t('paper.error', 'The photo could not be opened.')} <Button variant="ghost" size="sm" onClick={() => void url.refetch()}>{t('common:ui.listState.retry', 'Retry')}</Button></p>
            : <p role="status" className="text-sm text-muted-foreground">{t('paper.loading', 'Loading the photo…')}</p>
      ) : (
        <InsetSection as="div" variant="plain" className="flex flex-col items-center gap-3 border-dashed py-8 text-center" data-testid="dsr-paper-form-empty">
          <p className="font-medium text-foreground">{t('paper.needed', 'A photo is needed before the report is sent')}</p>
          <Button variant="outline" onClick={picker.open} loading={picker.pending}>{t('paper.add', 'Add a photo of the paper form')}</Button>
          {picker.node}
        </InsetSection>
      )}
    </RecordSection>
  );
};

/** On a phone the panel does not fit beside the lines: a button opens the photo (picture sr-phone). */
export const PaperFormLink: React.FC<{ photos: DsrPhoto[]; reportId: string; report?: DsrReport }> = ({ photos, reportId, report }) => {
  const { t } = useTranslation('siteReport');
  const paper = [...photos].filter((p) => p.kind === 'paper_form').sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  const open = async () => {
    if (!paper) return;
    const url = await repositories.dailySiteReport.photoUrl(paper.file_path).catch(() => null);
    if (url) window.open(url, '_blank', 'noopener');
  };
  const picker = usePaperFormPicker(report, !paper && Boolean(report));
  if (!paper) {
    return report ? (
      <div className="mb-3 space-y-2">
        <Button variant="outline" className="w-full" onClick={picker.open} loading={picker.pending} data-testid={`dsr-paper-form-add-${reportId}`}>{t('paper.add', 'Add a photo of the paper form')}</Button>
        {picker.node}
      </div>
    ) : null;
  }
  return <Button variant="outline" className="mb-3 w-full" onClick={() => void open()} data-testid={`dsr-paper-form-link-${reportId}`}>{t('paper.view', 'View paper form')}</Button>;
};
