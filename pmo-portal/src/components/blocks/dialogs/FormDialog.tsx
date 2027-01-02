import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import {
  overlayBackdropClassName, overlayBackdropStyle, overlayDesktopContainerClassName, overlayFooterClassName,
} from '@/src/components/blocks/OverlaySurface';
import { Dialog, DialogContent, DialogDescription, DialogOverlay, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { cn } from '@/src/components/shadcn/cn';
import { acquireBackgroundInert } from '@/src/lib/ui/backgroundInert';

export interface FormDialogProps {
  title: React.ReactNode;
  /** `plain`: a small window without lines. `ruled`: a header with a close button and a footer, each with a line. */
  frame?: 'plain' | 'ruled';
  /** The content says the title itself, so only a screen reader hears it. Plain frame only. */
  titleHidden?: boolean;
  description?: React.ReactNode;
  /** Wide enough for a table. */
  wide?: boolean;
  /** Work that must not be cut off: Escape, the scrim and the close button wait for it. */
  busy?: boolean;
  onClose: () => void;
  footer: React.ReactNode;
  children?: React.ReactNode;
}

/** A centred window with a body that scrolls and its buttons at the end. The parent mounts it to open it. */
export function FormDialog({ title, description, wide = false, busy = false, onClose, footer, children, frame = 'plain', titleHidden = false }: FormDialogProps) {
  return frame === 'ruled' ? <RuledDialog title={title} description={description} wide={wide} busy={busy} onClose={onClose} footer={footer}>{children}</RuledDialog> : (
  <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <DialogContent showCloseButton={false} className={cn('max-h-[calc(100dvh-2rem)] gap-4 p-6 text-control max-sm:p-4', titleHidden ? 'grid-rows-[minmax(0,1fr)_auto]' : 'grid-rows-[auto_minmax(0,1fr)_auto]', wide ? 'sm:max-w-[620px]' : 'sm:max-w-[562px]')}>
      <DialogTitle className={titleHidden ? 'sr-only' : 'leading-6 font-semibold'}>{title}</DialogTitle>
      <div className="-mx-6 -my-1 grid min-h-0 content-start gap-4 overflow-y-auto px-6 py-1 max-sm:-mx-4 max-sm:px-4">{children}</div>
      <div className="flex flex-wrap justify-end gap-2 max-sm:[&>*]:min-h-11 max-sm:[&>*]:flex-1">{footer}</div>
    </DialogContent>
  </Dialog>);
}

function RuledDialog({ title, description, wide = false, busy = false, onClose, footer, children }: FormDialogProps) {
  const { t } = useTranslation('import');
  React.useEffect(() => acquireBackgroundInert(), []);
  return (
    <Dialog open modal="trap-focus" onOpenChange={(open, details) => {
      if (open) return;
      details.cancel();
      if (!busy) onClose();
    }}>
      <DialogPortal>
        <div className="fixed inset-0 z-[800] flex items-center justify-center p-4">
          <DialogOverlay className={cn('z-[800] bg-transparent supports-backdrop-filter:backdrop-blur-none', overlayBackdropClassName)} style={overlayBackdropStyle} />
          <DialogPopup aria-modal="true" className={cn(overlayDesktopContainerClassName, 'flex max-h-[85dvh] flex-col', wide ? 'max-w-[1120px]' : 'max-w-[560px]')}>
            <div className="flex items-start gap-2 border-b border-border px-[var(--space-content-inset)] py-4">
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-section font-semibold text-popover-foreground">{title}</DialogTitle>
                {description && <DialogDescription render={<p />} className="mt-0.5 text-control text-muted-foreground">{description}</DialogDescription>}
              </div>
              <Button variant="ghost" iconOnly aria-label={t('import:wizard.close', 'Close')} onClick={onClose} disabled={busy}><Icon name="x" /></Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[var(--space-content-inset)] py-4 text-control text-foreground">{children}</div>
            <div className={overlayFooterClassName}>{footer}</div>
          </DialogPopup>
        </div>
      </DialogPortal>
    </Dialog>
  );
}
