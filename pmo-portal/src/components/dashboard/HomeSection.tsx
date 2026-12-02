import React from 'react';
import { cn } from '@/src/components/ui/cn';
import { useNearViewport } from '@/src/hooks/useNearViewport';

/** Keep a lower home section's loading state while its reads wait for the viewport. */
export function HomeSection({ children, className, divided = false }: {
  children: (enabled: boolean) => React.ReactNode;
  className?: string;
  /** Between sections of a one-column home: its section takes the divider rule above it; with nothing to show it takes no room. */
  divided?: boolean;
}) {
  const [ref, near] = useNearViewport('0px');
  return <div ref={ref} className={cn(divided && 'empty:absolute [&>section:first-child]:border-t [&>section:first-child]:pt-4', className)}>{children(near)}</div>;
}
