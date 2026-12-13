import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** A compact row pairing a person's details with a status or recovery action. */
export function AttentionRow({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn(
    'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2.5',
    className,
  )} {...props} />;
}
