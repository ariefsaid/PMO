import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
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
  overlayHeaderClassName,
  overlayMobileContainerClassName,
} from '@/src/components/blocks/OverlaySurface';
import type { DocumentViewTarget } from './types';

interface Props {
  target: DocumentViewTarget;
  /** The dialog code did not arrive: say so and offer Retry. */
  failed: boolean;
  onRetry: () => void;
  onClose: () => void;
}

/**
 * What the first preview of a session shows while the viewer dialog's code loads (#3534): the same
 * frame, title and loading state as DocumentViewer, without Base UI. It owns Close, Escape, the scrim
 * press and the Tab order itself, so the first press is never dead. DocumentViewer replaces it.
 */
export function DocumentViewerPending({ target, failed, onRetry, onClose }: Props) {
  const { t } = useTranslation('documentViewer');
  const { t: tc } = useTranslation();
  const isDesktop = useIsDesktop();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => acquireBackgroundInert(), []);
  useEffect(() => {
    // Capture on the document: a record drawer underneath must not also see this Escape, and Tab must
    // not walk into the page behind the scrim.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      } else if (event.key === 'Tab') {
        const stops = [...(panelRef.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        if (stops.length === 0) return;
        event.preventDefault();
        const at = stops.indexOf(document.activeElement as HTMLElement);
        stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const facts = [target.detail, t('viewer.sourceLabel', 'Source: {{place}}', { place: target.sourceLabel })].filter(Boolean).join(' · ');

  return createPortal(
    <div data-overlay-layer className={cn('fixed inset-0 z-[800] flex', isDesktop ? 'p-6 lg:p-8' : '')}>
      <div data-testid="viewer-scrim" className={cn('z-[800]', overlayBackdropClassName)} style={overlayBackdropStyle} onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          isDesktop ? overlayDesktopContainerClassName : overlayMobileContainerClassName,
          'flex h-full w-full flex-col overflow-hidden outline-none',
          !isDesktop && 'rounded-none border-0',
        )}
      >
        <div className={overlayHeaderClassName}>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} title={target.name} className="truncate text-control font-semibold text-popover-foreground">{target.name}</h2>
            <div title={facts} className="truncate text-support text-muted-foreground">{facts}</div>
          </div>
          <Button ref={closeRef} variant="ghost" iconOnly aria-label={tc('entityForm.close', 'Close')} onClick={onClose}>
            <Icon name="x" />
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-[var(--space-content-inset)] py-[var(--space-content-inset)]">
          {failed ? (
            // Same look as a failed read in DocumentViewerBody.
            <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-border bg-muted/50 p-4">
              <p className="flex items-start gap-2 text-control text-foreground">
                <Icon name="alert" className="mt-0.5 shrink-0 text-muted-foreground" />
                <span>{t('failure.unavailable', "The preview couldn't be loaded. Try again.")}</span>
              </p>
              <Button variant="outline" onClick={onRetry}><Icon name="refresh" />{t('viewer.retry', 'Retry')}</Button>
            </div>
          ) : (
            <ListState variant="loading" shape="detail" rows={4} loadingLabel={t('viewer.loading', 'Loading preview…')} loadingRole="status" />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
