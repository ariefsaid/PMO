import { useCallback, useRef } from 'react';

/**
 * One refresh for a run of saves. Inside `batch(run)` the per-save refreshes are held and one refresh starts
 * after the last save, also when a save failed, so rows that were written still show.
 * `refresh()` returns the refresh promise: a caller returns it when its next save needs the new rows.
 * `waitAfterBatch` does the same for `batch`: it resolves when the new rows are on screen.
 */
export function useBatchedRefresh(invalidate: () => unknown, waitAfterBatch = false) {
  const holds = useRef(0);
  const latest = useRef(invalidate);
  latest.current = invalidate;
  const refresh = useCallback((): unknown => (holds.current === 0 ? latest.current() : undefined), []);
  const batch = useCallback(async <T,>(run: () => Promise<T>): Promise<T> => {
    holds.current += 1;
    try { return await run(); } finally {
      holds.current -= 1;
      if (holds.current === 0) {
        const done = latest.current();
        if (waitAfterBatch) await done;
      }
    }
  }, [waitAfterBatch]);
  return { refresh, batch };
}
