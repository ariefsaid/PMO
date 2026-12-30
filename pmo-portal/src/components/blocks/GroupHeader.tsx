import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/src/components/shadcn/cn';
import { DOT_TONE, type Tone } from './tone';

export interface GroupHeaderProps {
  label: React.ReactNode;
  tone?: Tone;
  /** One line that says what the group asks of the reader ("Your move: ..."). */
  hint?: React.ReactNode;
  count?: React.ReactNode;
  /** Keep the hint on a phone, where the caller passes a short one. */
  hintOnPhone?: boolean;
  /** A pill before the count (the overdue count in the approvals queue). */
  badge?: React.ReactNode;
  className?: string;
}

/** The line that opens a group of rows: a coloured dot, the group name, a hint and the row count. */
export const GroupHeader: React.FC<GroupHeaderProps> = ({ label, tone = 'neutral', hint, count, hintOnPhone = false, badge, className }) => (
  <span data-group-tone={tone} className={cn('inline-flex min-w-0 items-center gap-2', className)}>
    <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground in-aria-[expanded=false]:-rotate-90" />
    <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT_TONE[tone])} />
    <span className="whitespace-nowrap font-semibold text-foreground">{label}</span>
    {hint && <span className={cn('truncate text-label font-normal text-muted-foreground', !hintOnPhone && 'max-sm:hidden')}>{hint}</span>}
    {badge}
    {count !== undefined && <span className="shrink-0 text-label font-normal tabular-nums text-muted-foreground">{count}</span>}
  </span>
);
