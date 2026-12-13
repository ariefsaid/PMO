import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** A divided list with a single boundary around its rows. */
export const FramedList = React.forwardRef<HTMLUListElement, React.HTMLAttributes<HTMLUListElement> & {
  surface?: boolean;
  radius?: 'compact' | 'control' | 'panel';
}>(
  function FramedList({ surface = false, radius = 'compact', className, ...props }, ref) {
    return <ul ref={ref} className={cn('divide-y divide-border border border-border',
      radius === 'compact' ? 'rounded-md' : radius === 'control' ? 'rounded-control' : 'rounded-lg',
      surface && 'bg-card', className)} {...props} />;
  },
);

/** A separately framed row in a list of records. */
export const FramedListItem = React.forwardRef<HTMLLIElement, React.LiHTMLAttributes<HTMLLIElement> & {
  compact?: boolean;
  roomy?: boolean;
  /** A larger plain frame lets the caller choose the row's internal layout. */
  inset?: boolean;
}>(function FramedListItem({ compact = false, roomy = false, inset = false, className, ...props }, ref) {
  return <li ref={ref} className={cn(
    inset ? 'rounded-lg border border-border p-3' : 'flex flex-col rounded-md border border-border',
    !inset && (compact ? 'p-2' : 'p-2.5'),
    !inset && (roomy ? 'gap-2' : 'gap-1'),
    className,
  )} {...props} />;
});
