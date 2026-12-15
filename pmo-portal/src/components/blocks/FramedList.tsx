import React from 'react';
import { Link } from 'react-router';
import { cn } from '@/src/lib/ui/cn';

/** A divided list with a single boundary around its rows. */
export const FramedList = React.forwardRef<HTMLUListElement, React.HTMLAttributes<HTMLUListElement> & {
  surface?: boolean;
  radius?: 'compact' | 'control' | 'panel';
}>(
  function FramedList({ surface = false, radius = 'compact', className, ...props }, ref) {
    return <ul ref={ref} className={cn('divide-y divide-border border border-border',
      radius === 'compact' ? 'rounded-md' : radius === 'control' ? 'rounded-control' : 'rounded-card',
      surface && 'bg-card', className)} {...props} />;
  },
);

/** A single surface for grouped lists and their headers or tables. */
export const ListFrame = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & { clip?: boolean }>(
  function ListFrame({ clip = false, className, ...props }, ref) {
    return <div ref={ref} className={cn('rounded-card border border-border bg-card', clip && 'overflow-hidden', className)} {...props} />;
  },
);

/** A separately framed row in a list of records. */
export const FramedListItem = React.forwardRef<HTMLLIElement, React.LiHTMLAttributes<HTMLLIElement> & {
  compact?: boolean;
  roomy?: boolean;
  /** A larger plain frame lets the caller choose the row's internal layout. */
  inset?: boolean;
  radius?: 'compact' | 'panel';
  surface?: boolean;
}>(function FramedListItem({ compact = false, roomy = false, inset = false, radius = 'panel', surface = false, className, ...props }, ref) {
  return <li ref={ref} className={cn(
    inset ? 'border border-border p-3' : 'flex flex-col rounded-md border border-border',
    inset && (radius === 'compact' ? 'rounded-md' : 'rounded-card'),
    surface && 'bg-card',
    !inset && (compact ? 'p-2' : 'p-2.5'),
    !inset && (roomy ? 'gap-2' : 'gap-1'),
    className,
  )} {...props} />;
});

/** An inline framed list entry that keeps a label and its remove action together. */
export const RemovableListItem: React.FC<React.LiHTMLAttributes<HTMLLIElement> & { compact?: boolean }> = ({ compact = false, className, ...props }) => (
  <li className={cn('flex items-center rounded-md border border-border', compact ? 'gap-1 px-2 py-1' : 'gap-2 bg-secondary/40 px-2.5 py-1.5 text-sm', className)} {...props} />
);

/** A linked record tile with its destination on the whole surface. */
export const LinkedListTile = React.forwardRef<HTMLAnchorElement, React.ComponentProps<typeof Link> & { surface?: boolean }>(
  function LinkedListTile({ surface = false, className, ...props }, ref) {
    return <Link ref={ref} className={cn('block min-h-11 rounded-md border border-border p-3 text-control', surface && 'bg-card hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2', className)} {...props} />;
  },
);

/** A progress row keeps its actions on a separate line where the label needs the space. */
export function FramedProgressRow({ progress, actions, current = false, children, className, ...props }: React.LiHTMLAttributes<HTMLLIElement> & {
  progress: React.ReactNode;
  actions: React.ReactNode;
  current?: boolean;
}) {
  return <li className={cn('grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 px-3 py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto]', current && 'bg-primary/[0.04] ring-1 ring-primary/15', className)} {...props}>
    {progress}
    {children}
    <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-end gap-2 sm:col-span-1">{actions}</div>
  </li>;
}
