import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** A waiting or neutral decision surface, with the caller owning any announcement role. */
export const DecisionSurface: React.FC<React.HTMLAttributes<HTMLElement> & { as?: 'div' | 'p'; tone: 'waiting' | 'neutral' | 'caution'; roomy?: boolean }> = ({ as: Element = 'div', tone, roomy = false, className, ...props }) => (
  <Element className={cn(tone === 'caution' ? 'rounded-md border border-warning/40 bg-warning-subtle p-3 text-control' : tone === 'waiting'
    ? roomy ? 'rounded-xl border border-warning/25 bg-waiting-surface px-4 py-4' : 'rounded-lg border border-warning/30 bg-waiting-surface px-3.5 py-3'
    : 'rounded-lg border border-border bg-surface px-3.5 py-3', className)} {...props} />
);

export interface DecisionNoticeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  tone: 'returned' | 'withdrawn';
  title: React.ReactNode;
  reason: React.ReactNode;
}

/** A record decision and its reason, announced together when shown. */
export const DecisionNotice: React.FC<DecisionNoticeProps> = ({ tone, title, reason, className, ...props }) => (
  <DecisionSurface tone={tone === 'returned' ? 'waiting' : 'neutral'} role="status" className={className} {...props}>
    <div className={tone === 'returned' ? 'font-semibold text-warning-foreground' : 'font-semibold text-foreground'}>{title}</div>
    <div className="text-foreground">{reason}</div>
  </DecisionSurface>
);
