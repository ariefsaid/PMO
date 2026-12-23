import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** Shared selection summary and action container; callers retain their own eligibility and actions. */
export function SelectionActionBar({ label, summary, children, className }: {
  label: string;
  summary: React.ReactNode;
  children: React.ReactNode;
  /** Layout override from the caller, such as keeping the text and the actions on one line. */
  className?: string;
}) {
  return <div role="group" aria-label={label} className={cn('flex min-w-0 flex-1 flex-wrap items-center gap-3', className)}>
    <span aria-live="polite" className="min-w-0 text-control font-medium tabular-nums">{summary}</span>
    <span className="flex-1" />
    {children}
  </div>;
}
