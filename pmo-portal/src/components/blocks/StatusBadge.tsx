import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { BADGE_TONE, DOT_TONE, type Tone } from './tone';

export interface StatusBadgeProps {
  tone?: Tone;
  /** An optional small icon before the text (late, on hold). */
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** A status as one coloured chip. The colour comes from the badge highlight roles; the words carry the meaning. */
export const StatusBadge: React.FC<StatusBadgeProps> = ({ tone = 'neutral', icon, className, children }) => (
  <span
    data-slot="status-badge"
    data-tone={tone}
    className={cn('inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-md border border-current/20 px-1.5 text-label font-medium whitespace-nowrap tabular-nums [&>svg]:size-3', BADGE_TONE[tone], className)}
  >
    {icon ?? <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOT_TONE[tone])} />}
    {children}
  </span>
);
