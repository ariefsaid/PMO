import { useCallback, useRef } from 'react';

/**
 * One refresh for a run of saves. Outside a batch `refresh()` starts the refresh at once and does not wait
 * for it, so a save returns as soon as the write is done. Inside `batch(run)` the per-save refreshes are
 * held and one refresh starts after the last save, also when a save failed, so rows that were written still show.
 */
export function useBatchedRefresh(invalidate: () => unknown) {
  const holds = useRef(0);
  const latest = useRef(invalidate);
  latest.current = invalidate;
  const refresh = useCallback(() => { if (holds.current === 0) void latest.current(); }, []);
  const batch = useCallback(async <T,>(run: () => Promise<T>): Promise<T> => {
    holds.current += 1;
    try { return await run(); } finally {
      holds.current -= 1;
      if (holds.current === 0) void latest.current();
    }
  }, []);
  return { refresh, batch };
}
