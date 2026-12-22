import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Icon } from '@/src/components/blocks/Icon';

/** A native, keyboard-operable disclosure for secondary panel content. */
export const DisclosurePanel: React.FC<React.DetailsHTMLAttributes<HTMLDetailsElement> & {
  label: React.ReactNode;
  /** A roomier trigger and inset for phone summaries. */
  spacious?: boolean;
  /** Draws the panel as a closed card: the label at the left, this (a count, for example) and the arrow at the right. */
  trailing?: React.ReactNode;
  endArrow?: boolean;
}> = ({ label, spacious = false, trailing, endArrow = false, className, children, ...props }) => (
  <details className={cn('group rounded-card border border-border bg-card', spacious ? 'px-4 py-3' : 'p-3 sm:p-4', className)} {...props}>
    <summary className={cn(spacious ? 'min-h-11 cursor-pointer py-2 text-control font-semibold' : 'touch-target cursor-pointer text-sm font-semibold', endArrow && 'flex list-none items-center gap-3 [&::-webkit-details-marker]:hidden')}>
      {endArrow ? <><span className="min-w-0 flex-1">{label}</span>{trailing}<Icon name="chev" aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" /></> : label}
    </summary>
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
