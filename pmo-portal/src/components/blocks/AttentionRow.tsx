import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** A compact row pairing a person's details with a status or recovery action. */
export function AttentionRow({ layout = 'spread', justify = 'between', className, ...props }: React.HTMLAttributes<HTMLDivElement> & { layout?: 'spread' | 'inline'; justify?: 'between' | 'start' }) {
  return <div className={cn(
    layout === 'inline' ? 'flex flex-wrap items-center gap-2 rounded-md border border-border p-2.5' : 'flex flex-wrap items-center gap-2 rounded-card border border-border bg-card px-3 py-2.5',
    layout === 'spread' && justify === 'between' && 'justify-between',
    className,
  )} {...props} />;
}

/** A queue's waiting count or caught-up state, with room for its own actions. */
export function QueueSummary({ tone, layout = 'split', className, ...props }: React.HTMLAttributes<HTMLDivElement> & {
  tone: 'waiting' | 'empty';
  layout?: 'split' | 'inline';
}) {
  return <div className={cn(
    'rounded-lg',
    tone === 'empty' ? 'space-y-2 border border-border bg-card p-4' : 'bg-waiting-surface',
    tone === 'waiting' && (layout === 'split'
      ? 'flex flex-wrap items-center justify-between gap-3 border border-border px-4 py-3'
      : 'flex w-full flex-wrap items-baseline gap-x-2 gap-y-1 p-4'),
    className,
  )} {...props} />;
}
