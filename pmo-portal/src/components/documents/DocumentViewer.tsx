import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Suspense, useEffect, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { Dialog } from '@base-ui/react/dialog';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/lib/ui/cn';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { acquireBackgroundInert } from '@/src/lib/ui/backgroundInert';
import {
  overlayBackdropClassName,
  overlayBackdropStyle,
  overlayDesktopContainerClassName,
  overlayFooterClassName,
  overlayHeaderClassName,
  overlayMobileContainerClassName,
} from '@/src/components/blocks/OverlaySurface';
import { AppError } from '@/src/lib/appError';
import type { ViewerState } from './viewerContext';
import type { DocumentViewTarget } from './types';

const DocumentViewerBody = lazyWithPreload(() => import('./DocumentViewerBody').then((module) => ({ default: module.DocumentViewerBody })));

/** The authorized download and its failure line. One instance per open document; the line is shown in the body. */
function useDownload(target: DocumentViewTarget, t: TFunction) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setError(null); }, [target.key]);

  async function download() {
    if (!target.download) return;
    setDownloading(true);
    setError(null);
    try {
      await target.download();
    } catch (err) {
      // FR-010: say why. A sanitized AppError carries its own reason; anything else is the generic line.
      setError(err instanceof AppError ? err.message : t('viewer.downloadFailed', 'The file could not be downloaded.'));
    } finally {
      setDownloading(false);
    }
  }
  return { downloading, error, download };
}

function Actions({ target, hideDownload, downloading, onDownload, mobile, t }: {
  target: DocumentViewTarget; hideDownload: boolean; downloading: boolean; onDownload: () => void; mobile: boolean; t: TFunction;
}) {
  const place = target.sourceLabel;
  const size = mobile ? undefined : 'sm';
  const touch = mobile ? 'touch-target h-11 flex-1 text-control' : undefined;
  return (
    <>
      {target.download && !hideDownload && (
        <Button variant="outline" size={size} className={touch} loading={downloading} onClick={onDownload}>
          <Icon name="download" />
          {t('viewer.download', 'Download')}
        </Button>
      )}
      {target.openInSource && (
        <a
          href={target.openInSource.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses('outline', size ?? 'default', touch)}
        >
          <Icon name="eye" />
          {t('viewer.openInSource', 'Open in {{place}}', { place })}
        </a>
      )}
    </>
  );
}

export interface DocumentViewerProps {
  state: ViewerState;
  onClose: () => void;
  onRetry: () => void;
  onRenderError: () => void;
  /** The dialog replaces the loading panel of a first preview (#3534): it appears without the entry animation. */
  instant?: boolean;
}

/**
 * The viewer dialog: a document is read, so it takes nearly the whole viewport on a desktop and the whole screen
 * on a phone. Pure rendering of the provider's state: it never fetches and never writes a record. Focus trap,
 * Escape, backdrop dismissal and the exit transition come from Base UI's Dialog, as in ConfirmDialog.
 */
export function DocumentViewer({ state, ...rest }: DocumentViewerProps) {
  return state.phase === 'closed' ? null : <ViewerDialog state={state} {...rest} />;
}

function ViewerDialog({ state, onClose, onRetry, onRenderError, instant }: DocumentViewerProps & { state: Exclude<ViewerState, { phase: 'closed' }> }) {
  const { t } = useTranslation('documentViewer');
  const { t: tc } = useTranslation();
  const isDesktop = useIsDesktop();
  const closeRef = useRef<HTMLButtonElement>(null);
  const { target } = state;
  const { downloading, error: downloadError, download } = useDownload(target, t);

  useEffect(() => acquireBackgroundInert(), []);

  const hideDownload = state.phase === 'failed' && state.kind === 'no_file';
  const facts = [target.detail, t('viewer.sourceLabel', 'Source: {{place}}', { place: target.sourceLabel })].filter(Boolean).join(' · ');
  const actions = <Actions target={target} hideDownload={hideDownload} downloading={downloading} onDownload={() => void download()} mobile={!isDesktop} t={t} />;

  return (
    <Dialog.Root open modal="trap-focus" onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        {/* Same band as the other modals (800/810): it opens above a record drawer (780/790) and closing returns to it. */}
        <div data-overlay-layer className={cn('fixed inset-0 z-[800] flex', isDesktop ? 'p-6 lg:p-8' : '')}>
          <Dialog.Backdrop data-testid="viewer-scrim" className={cn('z-[800]', overlayBackdropClassName)} style={instant ? { ...overlayBackdropStyle, animation: 'none' } : overlayBackdropStyle} />
          <Dialog.Popup
            initialFocus={closeRef}
            finalFocus={false}
            onKeyDown={(event) => {
              // A record drawer underneath must not also see this Escape.
              if (event.key === 'Escape') event.stopPropagation();
            }}
            aria-modal="true"
            style={instant ? { animation: 'none' } : undefined}
            className={cn(
              isDesktop ? overlayDesktopContainerClassName : overlayMobileContainerClassName,
              'flex h-full w-full flex-col overflow-hidden outline-none',
              !isDesktop && 'rounded-none border-0',
            )}
          >
            <div className={overlayHeaderClassName}>
              <div className="min-w-0 flex-1">
                <Dialog.Title title={target.name} className="truncate text-control font-semibold text-popover-foreground">
                  {target.name}
                </Dialog.Title>
                <Dialog.Description render={<div />} title={facts} className="truncate text-support text-muted-foreground">
                  {facts}
                </Dialog.Description>
              </div>
              {isDesktop && actions}
              <Dialog.Close ref={closeRef} render={<Button variant="ghost" iconOnly aria-label={tc('entityForm.close', 'Close')} />}>
                <Icon name="x" />
              </Dialog.Close>
            </div>

            {/* Body: the document takes all the width and the height left; it scrolls when a notice or recovery UI is stacked with it. */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-[var(--space-content-inset)] py-[var(--space-content-inset)]">
              {downloadError && <p role="alert" className="shrink-0 text-support text-destructive-text">{downloadError}</p>}
              {target.latestNotice && (
                <p className="shrink-0 rounded-lg border border-border bg-muted/50 px-3 py-2 text-support text-foreground">
                  {t('viewer.latestNotice', 'Latest in {{place}}. This is not the approved version.', { place: target.sourceLabel })}
                </p>
              )}
              {state.phase === 'loading' && (
                <ListState variant="loading" shape="detail" rows={4} loadingLabel={t('viewer.loading', 'Loading preview…')} loadingRole="status" />
              )}
              {state.phase !== 'loading' && (
                <Suspense fallback={<ListState variant="loading" shape="detail" rows={4} loadingLabel={t('viewer.loading', 'Loading preview…')} loadingRole="status" />}>
                  <DocumentViewerBody state={state} onRetry={onRetry} onRenderError={onRenderError} t={t} />
                </Suspense>
              )}
              {target.extra}
            </div>

            {/* A phone has no room for actions beside the title: they sit at the bottom, within thumb reach. */}
            {!isDesktop && (target.download || target.openInSource) && !(hideDownload && !target.openInSource) && (
              <div className={cn(overlayFooterClassName, 'flex-nowrap')}>{actions}</div>
            )}
          </Dialog.Popup>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
