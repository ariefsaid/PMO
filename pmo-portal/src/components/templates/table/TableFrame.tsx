import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** The seamed surface beneath a list toolbar, shared by the table and its other states. */
export const TableFrame = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & {
  framed?: boolean;
  clip?: boolean;
  /** Standalone table surfaces have a complete border rather than a toolbar seam. */
  inset?: boolean;
  /** A top seam under a list heading, enclosing controls and rows. */
  topSeam?: boolean;
}>(function TableFrame({ framed = true, clip = false, inset = false, topSeam = false, className, ...props }, ref) {
  return <div ref={ref} className={cn(
    className,
    framed && (topSeam ? 'rounded-t-xl border-t bg-card' : inset ? 'rounded-md border border-border' : 'rounded-b-lg border border-border bg-card'),
    clip && 'overflow-hidden',
  )} {...props} />;
});

/** A table header that stays in view within a scrolling review frame. */
export const StickyTableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement> & { surface?: 'card' | 'muted' }> = ({ surface = 'card', className, ...props }) => (
  <thead className={cn('sticky top-0', surface === 'card' ? 'bg-card' : 'bg-muted', className)} {...props} />
);

/** A row heading that stays visible while a wide table scrolls horizontally. */
export const StickyRowHeader: React.FC<React.ThHTMLAttributes<HTMLTableCellElement> & { surface?: 'card' | 'muted' }> = ({ surface = 'card', className, ...props }) => (
  <th scope="row" className={cn('sticky left-0 px-3 py-2 text-left', surface === 'card' ? 'z-[1] bg-card font-medium text-foreground' : 'bg-muted', className)} {...props} />
);
