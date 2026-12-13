import React from 'react';
import { Card } from '@/src/components/shadcn/card';
import { cn } from '@/src/components/shadcn/cn';

export interface StatusNoticeProps extends React.HTMLAttributes<HTMLDivElement> {
  tone: 'neutral' | 'warning' | 'error';
}

/** A framed status or error message, with the caller owning its announcement role. */
export const StatusNotice = React.forwardRef<HTMLDivElement, StatusNoticeProps>(function StatusNotice({ tone, className, ...props }, ref) {
  return <Card ref={ref} className={cn(
    'gap-0 rounded-md border px-3 py-2 text-sm ring-0',
    tone === 'neutral' && 'border-border bg-muted/40 text-muted-foreground',
    tone === 'warning' && 'border-warning/40 bg-warning/12 text-warning-foreground',
    tone === 'error' && 'border-destructive/30 bg-destructive/[0.06] text-destructive-text',
    className,
  )} {...props} />;
});
