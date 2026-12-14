import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** The surface for details revealed beneath a list or approval row. */
export function InlinePreviewPanel({ compact = false, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { compact?: boolean }) {
  return <div className={cn(
    'rounded-lg border border-border bg-secondary/20',
    compact ? 'mb-2 p-2' : 'mx-3.5 mb-3 p-3',
    className,
  )} {...props} />;
}
