import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { KPIRow } from '@/src/components/blocks/figures';

/**
 * The receivables page frame. On a desktop the invoices view sits in one white card on the grey page:
 * title band, figure tiles, balances by age, then the toolbar and grid. A phone, and the payments view
 * (whose list draws its own frame), stay unframed.
 */
export function ReceivablesCard({ framed, children }: { framed: boolean; children: React.ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col', framed && 'md:rounded-xl md:border md:border-border md:bg-card md:px-5 md:pt-5 md:[--data-grid-surface:var(--card)]')}>
      {children}
    </div>
  );
}

/** The figure tiles: separate tiles in one row, two per row on a phone. */
export function ReceivablesTiles({ label, columns, children }: { label: string; columns: string; children: React.ReactNode }) {
  return <KPIRow band aria-label={label} className={columns}>{children}</KPIRow>;
}

/** ListPage's toolbar, drawn flush inside the card instead of as its own box. */
export const FLUSH_TOOLBAR = 'md:border-0! md:bg-transparent! md:px-0! md:pt-0!';
/** The grid runs to the card's edges. */
export const GRID_BLEED = 'md:-mx-5 md:w-[calc(100%+2.5rem)] md:rounded-b-xl';
