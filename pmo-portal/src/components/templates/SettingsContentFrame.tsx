import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** A settings editor's optional frame; the ref identifies the editor content. `flush` has no padding: the sections inside bring their own. */
export const SettingsContentFrame = React.forwardRef<HTMLDivElement, { framed?: boolean | 'flush'; children: React.ReactNode }>(
  function SettingsContentFrame({ framed = false, children }, ref) {
    return <div ref={ref} className={cn('min-w-0', framed === 'flush' ? 'overflow-hidden rounded-card border border-border bg-card' : framed && 'rounded-card border border-border bg-card p-4')}>{children}</div>;
  },
);
