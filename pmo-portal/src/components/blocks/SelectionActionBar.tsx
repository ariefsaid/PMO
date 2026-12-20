import React from 'react';

/** Shared selection summary and action container; callers retain their own eligibility and actions. */
export function SelectionActionBar({ label, summary, children }: {
  label: string;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  return <div role="group" aria-label={label} className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
    <span aria-live="polite" className="text-control font-medium tabular-nums">{summary}</span>
    <span className="flex-1" />
    {children}
  </div>;
}
