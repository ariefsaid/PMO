import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import {
  overlayBackdropClassName, overlayBackdropStyle, overlayDesktopContainerClassName, overlayFooterClassName,
} from '@/src/components/blocks/OverlaySurface';
import { Dialog, DialogDescription, DialogOverlay, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { cn } from '@/src/components/shadcn/cn';
import { acquireBackgroundInert } from '@/src/lib/ui/backgroundInert';

export interface RequestDialogProps {
  title: string;
  description?: React.ReactNode;
  /** Wide enough for a table. */
  wide?: boolean;
  /** Work that must not be cut off: Escape, the scrim and the close button wait for it. */
  busy?: boolean;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
}

/** A centred dialog of the payment request imports and exports: the shared dialog surface with a body that scrolls. The parent mounts it to open it. */
export function RequestDialog({ title, description, wide = false, busy = false, onClose, footer, children }: RequestDialogProps) {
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
