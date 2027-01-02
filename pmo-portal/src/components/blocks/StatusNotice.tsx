import React from 'react';
import { Card } from '@/src/components/shadcn/card';
import { cn } from '@/src/components/shadcn/cn';

export interface StatusNoticeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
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
  /** A 16 px icon before the text, level with its first line. It sets `layout="row"`. An element, so this block loads no icon set. */
  icon?: React.ReactElement;
  /** A bold line above the text. */
  title?: React.ReactNode;
  /** A time or a button after the text. On a phone it stands below the text. It sets `layout="row"`. */
  end?: React.ReactNode;
}

/** A framed status or error message, with the caller owning its announcement role. */
export const StatusNotice = React.forwardRef<HTMLDivElement, StatusNoticeProps>(function StatusNotice({ tone, density = 'compact', subtle = false, layout = 'stack', foreground = false, flow = false, icon, title, end, className, children, ...props }, ref) {
  const hasEnd = end != null;
  const inRow = icon != null || hasEnd;
  const text = title == null ? children : <><p className="font-semibold">{title}</p>{children}</>;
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
    (layout === 'row' || inRow) && 'flex-row items-start gap-2.5',
    hasEnd && 'max-sm:flex-wrap',
    flow && 'block overflow-visible',
    className,
  )} {...props}>
    {icon != null && <span className={cn('flex h-lh shrink-0 items-center [&_svg]:size-4', tone === 'error' ? 'text-destructive-text' : 'text-muted-foreground')}>{icon}</span>}
    {inRow ? <div className="min-w-0 flex-1">{text}</div> : text}
    {hasEnd && <span className="shrink-0 text-muted-foreground max-sm:basis-full max-sm:pl-6">{end}</span>}
  </Card>;
});
