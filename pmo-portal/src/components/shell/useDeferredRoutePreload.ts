import { useCallback, useEffect, useRef } from 'react';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';

/** Queue hover/focus speculation until the opening screen has painted and the browser is idle. */
export function useDeferredRoutePreload<T>(preload: (value: T) => void, ready: boolean): (value: T) => void {
  const pending = useRef<T | undefined>(undefined);
  const cancel = useRef<(() => void) | undefined>(undefined);
  const schedule = useCallback(() => {
    if (!ready || pending.current === undefined) return;
    cancel.current?.();
    cancel.current = afterPaintIdle(() => {
      const value = pending.current;
      pending.current = undefined;
      if (value !== undefined) preload(value);
    });
  }, [preload, ready]);
  useEffect(() => {
    schedule();
    return () => { cancel.current?.(); };
  }, [schedule]);
  return useCallback((value: T) => {
    pending.current = value;
    schedule();
  }, [schedule]);
}
