import React from 'react';
import { cn } from '@/src/components/ui/cn';

/**
 * The body region of a list page: the lines that qualify the list (hidden figures, a shared basis,
 * a shared manager), the list itself, its footnote, and the sections that follow it. It owns every
 * gap between them so a list page sets no spacing of its own.
 */
export function ListBody({
  notes,
  footnote,
  after,
  children,
  className,
  ...rest
}: {
  /** Muted lines directly above the list; null entries take no room. */
  notes?: React.ReactNode;
  /** One muted line directly under the list. */
  footnote?: React.ReactNode;
  /** Sections below the list (a summary block), a section gap away. */
  after?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)} {...rest}>
      {notes && <div className="flex flex-col gap-2 px-3 pt-2 text-control text-muted-foreground empty:hidden">{notes}</div>}
      {children}
      {footnote && <div className="px-3 pb-2 text-control text-muted-foreground">{footnote}</div>}
      {after && <div className="mt-4 flex flex-col gap-6 px-3 pb-3 [--panel-inset:var(--table-cell-inset)]">{after}</div>}
    </div>
  );
}

/** Record cards in an auto-filling grid (cards view of a list): one gap, columns at least 320px wide. */
export function CardGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]', className)}>
      {children}
    </div>
  );
}
