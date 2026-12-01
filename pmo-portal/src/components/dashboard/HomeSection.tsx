import React from 'react';
import { useNearViewport } from '@/src/hooks/useNearViewport';

/** Keep a lower home section's loading state while its reads wait for the viewport. */
export function HomeSection({ children, className }: { children: (enabled: boolean) => React.ReactNode; className?: string }) {
  const [ref, near] = useNearViewport('0px');
  return <div ref={ref} className={className}>{children(near)}</div>;
}
