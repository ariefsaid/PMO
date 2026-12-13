import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/src/components/shadcn/cn';
import { DOT_TONE, type Tone } from './tone';

export interface GroupHeaderProps {
  label: React.ReactNode;
  tone?: Tone;
  /** One line that says what the group asks of the reader ("Your move: ..."). */
  hint?: React.ReactNode;
  count?: number;
  className?: string;
}

/** The line that opens a group of rows: a coloured dot, the group name, a hint and the row count. */
export const GroupHeader: React.FC<GroupHeaderProps> = ({ label, tone = 'neutral', hint, count, className }) => (
  <span data-group-tone={tone} className={cn('inline-flex min-w-0 items-center gap-2', className)}>
    <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground in-aria-[expanded=false]:-rotate-90" />
    <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT_TONE[tone])} />
    <span className="whitespace-nowrap font-semibold text-foreground">{label}</span>
    {hint && <span className="truncate text-label font-normal text-muted-foreground max-sm:hidden">{hint}</span>}
    {count !== undefined && <span className="text-label font-normal tabular-nums text-muted-foreground">{count}</span>}
  </span>
);
