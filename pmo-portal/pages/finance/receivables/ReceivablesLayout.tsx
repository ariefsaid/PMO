import { cn } from '@/src/components/shadcn/cn';
import React from 'react';
import { KPIRow } from '@/src/components/blocks/figures';

/** On a phone the divider between the two figure columns stops short of the top and bottom edges. */
const PHONE_INSET_DIVIDER = "max-sm:[&>*]:border-r-0 max-sm:[&>*:nth-child(odd)]:after:absolute max-sm:[&>*:nth-child(odd)]:after:end-0 max-sm:[&>*:nth-child(odd)]:after:inset-y-3 max-sm:[&>*:nth-child(odd)]:after:w-px max-sm:[&>*:nth-child(odd)]:after:bg-border max-sm:[&>*:nth-child(odd)]:after:content-['']";

/** The figure tiles: separate tiles in one row, two per row on a phone. */
export function ReceivablesTiles({ label, columns, children }: { label: string; columns: string; children: React.ReactNode }) {
  return <KPIRow band stackCaptions aria-label={label} className={cn(columns, PHONE_INSET_DIVIDER)}>{children}</KPIRow>;
}

/** ListPage's toolbar, drawn flush inside the card instead of as its own box. */
export const FLUSH_TOOLBAR = 'md:border-0! md:bg-transparent! md:px-3! md:pt-0!';
