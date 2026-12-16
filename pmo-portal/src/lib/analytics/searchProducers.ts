import { useEffect, useRef } from 'react';
import { trackSearchOutcome, type SearchOutcome } from './index';

/** Map a result count to a safe outcome. A missing count stays unknown; only a numeric 0 is "no matches". */
export function searchOutcomeOf(count: number | null | undefined, failed = false): SearchOutcome {
  if (failed) return { state: 'failed' };
  if (typeof count !== 'number') return { state: 'unknown_count' };
  return count === 0 ? { state: 'no_matches' } : { state: 'matches', resultCount: count };
}

/**
 * Emit one `search_outcome` per settled lookup. `settleKey` is null while the lookup is pending or idle
 * (that also re-arms it); a new non-null key emits once. The key stays local, it is never sent.
 */
export function useSearchOutcomeOnce(
  searchSurface: string | undefined,
  module: string | undefined,
  settleKey: string | null,
  outcome: SearchOutcome,
): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (settleKey === null) { last.current = null; return; }
    if (!searchSurface || !module || last.current === settleKey) return;
    last.current = settleKey;
    trackSearchOutcome(searchSurface, module, outcome);
  });
}
