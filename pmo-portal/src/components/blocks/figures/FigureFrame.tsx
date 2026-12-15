import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

/** A bordered description list for related figures and their labels. */
export const FigureFrame = React.forwardRef<HTMLDListElement, React.HTMLAttributes<HTMLDListElement> & { surface?: boolean }>(
  function FigureFrame({ surface = false, className, ...props }, ref) {
    return <dl ref={ref} className={cn('border border-border text-sm', surface ? 'rounded-card bg-card p-4' : 'rounded-md', className)} {...props} />;
  },
);
