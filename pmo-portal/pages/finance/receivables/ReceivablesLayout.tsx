import React from 'react';
import { KPIRow } from '@/src/components/blocks/figures';

/** The figure tiles: separate tiles in one row, two per row on a phone. */
export function ReceivablesTiles({ label, columns, children }: { label: string; columns: string; children: React.ReactNode }) {
  return <KPIRow band aria-label={label} className={columns}>{children}</KPIRow>;
}

/** ListPage's toolbar, drawn flush inside the card instead of as its own box. */
export const FLUSH_TOOLBAR = 'md:border-0! md:bg-transparent! md:px-3! md:pt-0!';
