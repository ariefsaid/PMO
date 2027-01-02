import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Card } from '@/src/components/shadcn/card';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { PreviewFailure, type PreviewResult } from '@/src/components/documents/types';
import { storageTarget } from '@/src/components/documents/targets/storage';
import { useViewerOnDemand, type ViewerState } from '@/src/components/documents/viewerContext';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { repositories } from '@/src/lib/repositories';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

const DocumentViewerBody = lazyWithPreload(() => import('@/src/components/documents/DocumentViewerBody').then((m) => ({ default: m.DocumentViewerBody })));

export interface FileViewerProps {
  file: PaymentRequestDetail['files'][number];
  onClose: () => void;
}

const targetOf = (file: FileViewerProps['file']) => storageTarget({
  key: file.id, name: file.name, filePath: file.path,
  getSignedUrl: async (path, opts) => {
    const url = await repositories.paymentRequests.fileUrl(path);
    return opts?.download ? `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(file.name)}` : url;
  },
});

/** Shows one file of a request beside the facts that a check compares it with (`repositories.paymentRequests.fileUrl`). A narrow screen shows it over the page. */
export const FileViewer: React.FC<FileViewerProps> = ({ file, onClose }) => {
  const { t } = useTranslation('documentViewer');
  const { t: tr } = useTranslation('paymentRequests');
  const wide = useIsDesktop(1024);
  const overlay = useViewerOnDemand();
  // A new read of the request gives the same file as a new object, and the preview must not start again.
  const target = useMemo(() => targetOf(file), [file.id]); // eslint-disable-line react-hooks/exhaustive-deps -- a stored file never changes under its id
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Exclude<ViewerState, { phase: 'closed' }>>({ phase: 'loading', target });

  useEffect(() => {
    if (!wide) { overlay.open(target); onClose(); return; }
    const controller = new AbortController();
    setState({ phase: 'loading', target });
    target.load(controller.signal).then(
      (result: PreviewResult) => { if (!controller.signal.aborted) setState({ phase: 'ready', target, result }); },
      (err: unknown) => { if (!controller.signal.aborted) setState({ phase: 'failed', target, kind: err instanceof PreviewFailure ? err.kind : 'unavailable' }); },
    );
    return () => controller.abort();
  }, [target, wide, attempt]); // eslint-disable-line react-hooks/exhaustive-deps -- the overlay and onClose are only used at the start

  if (!wide) return null;
  const loading = <ListState variant="loading" shape="detail" rows={4} />;
  return (
    <Card role="region" aria-label={file.name} data-testid="request-file-viewer" className="h-[min(44rem,calc(100dvh-8rem))] gap-0 py-0">
      <div className="flex items-center gap-2 border-b border-border px-[var(--space-content-inset)] py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{file.name}</h2>
        <Button type="button" variant="ghost" iconOnly aria-label={t('viewer.download', 'Download')} onClick={() => void target.download?.().catch(() => setState({ phase: 'failed', target, kind: 'unavailable' }))}><Icon name="download" aria-hidden /></Button>
        <Button type="button" variant="ghost" iconOnly aria-label={tr('documents.closeFile', 'Close the file')} onClick={onClose}><Icon name="x" aria-hidden /></Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
        {state.phase === 'loading' ? loading : (
          <React.Suspense fallback={loading}>
            <DocumentViewerBody state={state} t={t} onRetry={() => setAttempt((n) => n + 1)} onRenderError={() => setState({ phase: 'failed', target, kind: 'unavailable' })} />
          </React.Suspense>
        )}
      </div>
    </Card>
  );
};
