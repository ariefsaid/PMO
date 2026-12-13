import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** A native, keyboard-operable disclosure for secondary panel content. */
export const DisclosurePanel: React.FC<React.DetailsHTMLAttributes<HTMLDetailsElement> & {
  label: React.ReactNode;
  /** A roomier trigger and inset for phone summaries. */
  spacious?: boolean;
}> = ({ label, spacious = false, className, children, ...props }) => (
  <details className={cn('rounded-card border border-border bg-card', spacious ? 'px-4 py-3' : 'p-3 sm:p-4', className)} {...props}>
    <summary className={spacious ? 'min-h-11 cursor-pointer py-2 text-control font-semibold' : 'touch-target cursor-pointer text-sm font-semibold'}>{label}</summary>
    {children}
  </details>
);

/** A native disclosure with a compact trigger and an inline grid of choices. */
export const DisclosurePicker: React.FC<React.DetailsHTMLAttributes<HTMLDetailsElement> & { label: React.ReactNode }> = ({ label, className, children, ...props }) => (
  <details className={cn('relative min-h-10 self-end', className)} {...props}>
    <summary className="touch-target inline-flex cursor-pointer items-center rounded-md border border-border px-3">{label}</summary>
    <div className="mt-2 grid gap-2 rounded-md border border-border bg-card p-3 sm:grid-cols-2">{children}</div>
  </details>
);
