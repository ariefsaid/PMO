import React from 'react';
import { cn } from '@/src/lib/ui/cn';

/** A divided list with a single boundary around its rows. */
export const FramedList = React.forwardRef<HTMLUListElement, React.HTMLAttributes<HTMLUListElement> & { surface?: boolean }>(
  function FramedList({ surface = false, className, ...props }, ref) {
    return <ul ref={ref} className={cn('divide-y divide-border rounded-md border border-border', surface && 'bg-card', className)} {...props} />;
  },
);
