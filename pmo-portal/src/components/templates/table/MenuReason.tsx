import React from 'react';
import { Icon } from '@/src/components/blocks/Icon';

/** The foot of a row menu: one line that says why the menu holds fewer actions. The popup names it with `aria-describedby`. */
export const MenuReason: React.FC<{ id?: string; children: string }> = ({ id, children }) => (
  <div id={id} role="presentation" className="mt-1 flex max-w-60 items-start gap-1.5 border-t border-border px-2 pb-1 pt-2 text-xs text-muted-foreground">
    <span className="flex h-lh shrink-0 items-center"><Icon name="info" aria-hidden className="size-3.5" /></span>
    <span>{children}</span>
  </div>
);
