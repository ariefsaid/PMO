import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** A native, keyboard-operable disclosure for secondary panel content. */
export const DisclosurePanel: React.FC<React.DetailsHTMLAttributes<HTMLDetailsElement> & {
  label: React.ReactNode;
  /** A roomier trigger and inset for phone summaries. */
  spacious?: boolean;
}> = ({ label, spacious = false, className, children, ...props }) => (
  <details className={cn('rounded-lg border border-border bg-card', spacious ? 'px-4 py-3' : 'p-3 sm:p-4', className)} {...props}>
    <summary className={spacious ? 'min-h-11 cursor-pointer py-2 text-control font-semibold' : 'touch-target cursor-pointer text-sm font-semibold'}>{label}</summary>
    {children}
  </details>
);
