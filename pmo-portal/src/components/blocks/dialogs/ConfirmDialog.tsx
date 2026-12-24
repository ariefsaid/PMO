import React, { useCallback, useEffect, useId, useRef } from 'react';
import { Loader2Icon, TriangleAlertIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/shadcn/button';
import { cn } from '@/src/components/shadcn/cn';
import {
  Dialog,
  DialogDescription,
  DialogOverlay,
  DialogPopup,
  DialogPortal,
  DialogTitle,
} from '@/src/components/shadcn/dialog';
import { FieldError } from '@/src/components/blocks/form';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { acquireBackgroundInert } from '@/src/lib/ui/backgroundInert';
import {
  overlayBackdropClassName,
  overlayBackdropStyle,
  overlayBodyClassName,
  overlayDesktopContainerClassName,
  overlayDefaultDesktopWidthClassName,
  overlayFooterClassName,
  overlayHeaderClassName,
  overlayMobileContainerClassName,
} from '@/src/components/blocks/OverlaySurface';

export type ConfirmTone = 'default' | 'destructive';

export interface ConfirmDialogProps {
  open: boolean;
  /** verb + object, e.g. "Mark deal as lost" */
  title: string;
  /** what will change, in plain language */
  description: React.ReactNode;
  /** verb + object, e.g. "Mark lost" */
  confirmLabel: string;
  /** default "Cancel" */
  cancelLabel?: string;
  /** 'destructive' -> red confirm + alertdialog + scrim; 'default' -> primary confirm */
  tone?: ConfirmTone;
  /** confirm in-flight: spinner + disabled (reuses Button loading); blocks Esc/scrim close */
  loading?: boolean;
  /** A failed write, rendered inside the dialog using the shared form-error primitive. */
  error?: React.ReactNode;
  /** Gate the confirm button — for a dialog that hosts a required input (e.g. an attestation reason).
   *  Cancel/Esc/scrim are NEVER blocked by this: the escape hatch stays open. */
  confirmDisabled?: boolean;
  /** Put the safe cancel action before confirm in the mobile sheet. */
  cancelFirstOnMobile?: boolean;
  /** Phone only: Cancel and the confirm sit side by side at the right, as on a wide screen, instead of stacked at full width. */
  actionsInlineOnMobile?: boolean;
  /** Phone only, opt-in: no grey band behind the title, and Cancel and the confirm sit side by side at equal width. Other callers keep today's sheet. */
  plainSheetOnMobile?: boolean;
  /** Where focus lands on open: Cancel (default, the safe choice) or a field the dialog hosts (ReasonDialog's reason box). */
  initialFocus?: () => HTMLElement | null;
  /** Consumer-owned focus destination if the opener is removed while the dialog is open. */
  restoreFocusFallback?: () => HTMLElement | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Where focus goes when the element focused before the dialog opened is gone: the caller's fallback, else the page main.
 * Focus another part of the page already restored (the form's opener, once the form and this dialog leave together) is
 * left alone: moving it to the page main would overwrite a correct restore.
 */
function restoreTarget(doc: Document, fallback: (() => HTMLElement | null) | undefined): HTMLElement | null {
  const explicit = fallback?.();
  if (explicit) return explicit;
  const live = doc.activeElement;
  if (live instanceof HTMLElement && live !== doc.body && live.isConnected && !live.closest('[inert],[role="alertdialog"],[role="dialog"]')) return null;
  return doc.querySelector<HTMLElement>('[data-app-shell="root"] main');
}

/** Stable PMO confirmation facade backed by the library dialog's focus and dismissal engine. */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel: cancelLabelProp,
  tone = 'default',
  loading = false,
  error,
  confirmDisabled = false,
  cancelFirstOnMobile = false,
  actionsInlineOnMobile = false,
  plainSheetOnMobile = false,
  initialFocus,
  restoreFocusFallback,
  onConfirm,
  onCancel,
}) => {
  const { t } = useTranslation();
  const cancelLabel = cancelLabelProp ?? t('entityForm.cancel', 'Cancel');
  const isDestructive = tone === 'destructive';
  const titleId = useId();
  const descId = useId();
  const errorId = useId();
  const isDesktop = useIsDesktop();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const setCancelRef = useCallback((element: HTMLButtonElement | null) => {
    cancelRef.current = element;
  }, []);
  const triggerRef = useRef<HTMLElement | null>(null);
  const fallbackRef = useRef(restoreFocusFallback);
  fallbackRef.current = restoreFocusFallback;

  useEffect(() => {
    if (open) {
      triggerRef.current = document.activeElement as HTMLElement | null;
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) return;
    triggerRef.current = null;
    const target = trigger.isConnected ? trigger : restoreTarget(document, fallbackRef.current);
    target?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    triggerRef.current = null;
    window.setTimeout(() => {
      // The element's own document, not the global: after the environment is torn down the global is gone.
      const doc = trigger.ownerDocument;
      if (!doc?.defaultView) return;
      const target = trigger.isConnected ? trigger : restoreTarget(doc, fallbackRef.current);
      target?.focus({ preventScroll: true });
    }, 0);
  }, []);

  useEffect(() => {
    if (!open) return;
    return acquireBackgroundInert();
  }, [open]);

  const handleOpenChange = (nextOpen: boolean, details: { cancel: () => void }) => {
    if (nextOpen) return;
    if (loading) {
      details.cancel();
      return;
    }
    onCancel();
  };

  const buttonClass = isDesktop ? 'touch-target' : plainSheetOnMobile ? 'touch-target h-11 w-full text-control' : actionsInlineOnMobile ? 'touch-target h-11 text-control' : 'touch-target h-11 w-full text-control';
  const cancelButton = (
    <Button
      ref={setCancelRef}
      type="button"
      variant="outline"
      disabled={loading}
      className={buttonClass}
      onClick={onCancel}
    >
      {cancelLabel}
    </Button>
  );
  const confirmButton = (
    <Button
      type="button"
      variant={isDestructive ? 'destructive' : 'default'}
      disabled={confirmDisabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass}
      onClick={onConfirm}
    >
      {loading && <Loader2Icon data-testid="button-spinner" className="size-4 animate-spin" aria-hidden="true" />}
      {confirmLabel}
    </Button>
  );

  return (
    <Dialog open={open} modal="trap-focus" onOpenChange={handleOpenChange}>
      <DialogPortal>
        <div className={cn('fixed inset-0 z-[800] flex', isDesktop ? 'items-center justify-center p-4' : 'items-end')}>
          <DialogOverlay
            data-testid="confirm-scrim"
            className={cn(
              'z-[800] bg-transparent supports-backdrop-filter:backdrop-blur-none',
              overlayBackdropClassName,
            )}
            style={overlayBackdropStyle}
          />
          <DialogPopup
            initialFocus={initialFocus ? () => initialFocus() ?? cancelRef.current : () => cancelRef.current}
            finalFocus={false}
            onKeyDown={(event) => {
              if (event.key === 'Escape') event.stopPropagation();
            }}
            role={isDestructive ? 'alertdialog' : 'dialog'}
            aria-labelledby={titleId}
            aria-describedby={error != null ? `${descId} ${errorId}` : descId}
            aria-modal="true"
            className={cn(
              isDesktop ? overlayDesktopContainerClassName : overlayMobileContainerClassName,
              isDesktop && overlayDefaultDesktopWidthClassName,
              'relative',
            )}
          >
            {!isDesktop && <div aria-hidden className="mx-auto mt-3 mb-3 h-1 w-10 rounded-full bg-border" />}
            <div className={!isDesktop && plainSheetOnMobile ? 'flex items-center gap-2 px-[var(--space-content-inset)] pt-1' : overlayHeaderClassName}>
              {isDestructive && (
                <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md bg-destructive/10 [&_svg]:size-4 [&_svg]:text-destructive">
                  <TriangleAlertIcon aria-hidden="true" />
                </span>
              )}
              <DialogTitle id={titleId} className="min-w-0 flex-1 text-control leading-[var(--line-control)] font-semibold text-popover-foreground">
                {title}
              </DialogTitle>
            </div>
            <div className={overlayBodyClassName}>
              <DialogDescription render={<div />} id={descId} className={cn('text-control text-foreground', isDesktop && 'max-w-[60ch]')}>
                {description}
              </DialogDescription>
              <FieldError id={errorId} className="mt-3">{error}</FieldError>
            </div>
            <div className={overlayFooterClassName}>
              <div data-testid="confirm-action-row" className={cn('flex gap-2', !isDesktop && plainSheetOnMobile && 'w-full *:flex-1', !isDesktop && !plainSheetOnMobile && (actionsInlineOnMobile ? 'w-full justify-end' : 'w-full flex-col'))}>
                {isDesktop ? (
                  <>
                    {cancelButton}
                    {confirmButton}
                  </>
                ) : (
                  cancelFirstOnMobile || actionsInlineOnMobile || plainSheetOnMobile ? (
                    <>
                      {cancelButton}
                      {confirmButton}
                    </>
                  ) : (
                    <>
                      {confirmButton}
                      {cancelButton}
                    </>
                  )
                )}
              </div>
            </div>
          </DialogPopup>
        </div>
      </DialogPortal>
    </Dialog>
  );
};

ConfirmDialog.displayName = 'ConfirmDialog';
