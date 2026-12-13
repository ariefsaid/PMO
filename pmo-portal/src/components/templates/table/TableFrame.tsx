import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** The seamed surface beneath a list toolbar, shared by the table and its other states. */
export const TableFrame = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & {
  framed?: boolean;
  clip?: boolean;
}>(function TableFrame({ framed = true, clip = false, className, ...props }, ref) {
  return <div ref={ref} className={cn(
    className,
    framed && 'rounded-b-lg border border-border bg-card',
    clip && 'overflow-hidden',
  )} {...props} />;
});
