import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/**
 * A row of form fields. Controls share one top edge: every field puts its label above and any helper text below,
 * so a helper hangs under its control and never lifts it. The row wraps onto more lines on a narrow screen.
 */
export function FieldRow({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-field-row className={cn('flex flex-wrap items-start gap-x-2 gap-y-3', className)} {...props} />;
}

/** The buttons of a FieldRow. They sit on the controls' line: a blank label as tall as a field label keeps them level. */
export function FieldRowActions({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <span aria-hidden className="text-control font-semibold">&nbsp;</span>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
