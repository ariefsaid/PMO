import React from 'react';
import { Card } from '@/src/components/shadcn/card';
import { cn } from '@/src/components/shadcn/cn';

export interface StatusNoticeProps extends React.HTMLAttributes<HTMLDivElement> {
  tone: 'plain' | 'neutral' | 'warning' | 'error';
  /** Roomier notices for page-level status and recovery guidance. */
  density?: 'tight' | 'compact' | 'inset' | 'roomy';
  /** The lighter error frame used for inline operation failures. */
  subtle?: boolean;
  /** Align an icon and message in a compact row. */
  layout?: 'stack' | 'row';
  /** Keep nested controls in the standard foreground colour. */
  foreground?: boolean;
  /** Keep text and recovery controls in normal block flow. */
  flow?: boolean;
}

/** A framed status or error message, with the caller owning its announcement role. */
export const StatusNotice = React.forwardRef<HTMLDivElement, StatusNoticeProps>(function StatusNotice({ tone, density = 'compact', subtle = false, layout = 'stack', foreground = false, flow = false, className, ...props }, ref) {
  return <Card ref={ref} className={cn(
    'gap-0 rounded-md border px-3 py-2 text-sm ring-0',
    density === 'tight' && 'gap-1.5 p-2',
    density === 'inset' && 'overflow-visible rounded-lg p-3 text-control',
    density === 'roomy' && 'overflow-visible rounded-lg px-3.5 py-3 text-control',
    tone === 'plain' && 'border-border bg-card text-foreground',
    tone === 'neutral' && 'border-border bg-muted/40 text-muted-foreground',
    tone === 'warning' && 'border-warning/40 bg-warning/12 text-warning-foreground',
    tone === 'error' && (subtle
      ? 'block overflow-visible border-destructive/25 bg-destructive/[0.04] text-destructive-text'
      : 'border-destructive/30 bg-destructive/[0.06] text-destructive-text'),
    foreground && 'text-foreground',
    layout === 'row' && 'flex-row items-start gap-2.5',
    flow && 'block overflow-visible',
    className,
  )} {...props} />;
});
