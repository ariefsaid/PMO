import React from 'react';
import { ChevronLeftIcon } from 'lucide-react';
import { Dialog, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { Button } from '@/src/components/blocks/ActionButton';

/** A full-screen phone layer (#3237): a back arrow and a title on top, the body scrolls. Used for one request of a queue. */
export const PhoneLayer: React.FC<{ title: string; backLabel: string; onBack: () => void; testId?: string; children: React.ReactNode }> = ({ title, backLabel, onBack, testId, children }) => (
  <Dialog open onOpenChange={(o) => { if (!o) onBack(); }}>
    <DialogPortal>
      <DialogPopup data-testid={testId} className="fixed inset-0 z-[800] flex flex-col bg-surface-canvas outline-none">
        <header className="flex h-14 flex-none items-center gap-1 border-b border-border bg-card px-3 font-semibold">
          <Button variant="ghost" className="min-h-11 min-w-11 px-0" aria-label={backLabel} onClick={onBack}><ChevronLeftIcon className="size-5" aria-hidden="true" /></Button>
          <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </DialogPopup>
    </DialogPortal>
  </Dialog>
);

/** The decision buttons at the foot of a request: side by side across the phone, or at the right on a wide screen. */
export const DecisionBar: React.FC<{ phone: boolean; children: React.ReactNode }> = ({ phone, children }) => (
  <div className={phone ? 'grid grid-cols-2 gap-2 border-t border-border bg-card px-4 pb-5 pt-3' : 'flex justify-end gap-2 border-t border-border p-4'}>{children}</div>
);
