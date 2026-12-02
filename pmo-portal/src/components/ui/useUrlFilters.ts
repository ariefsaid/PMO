import { useCallback, useContext } from 'react';
import { UNSAFE_DataRouterContext, useLocation, useNavigate, useSearchParams } from 'react-router';

/** URL-backed filter values; empty values are omitted and unrelated query parameters survive. */
export function useUrlFilters(keys: readonly string[]) {
  const [params, setParams] = useSearchParams();
  const values = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? '']));
  // react-router 8: setSearchParams calls in the same tick do NOT queue — each event must be
  // ONE setParams call. setFilters batches multi-key writes; setFilter is the single-key form.
  const apply = (partial: Record<string, string>, options?: { replace?: boolean }) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(partial)) {
        if (!keys.includes(key)) continue;
        if (value) next.set(key, value); else next.delete(key);
      }
      return next;
    }, options);
  };
  const setFilter = (key: string, value: string, options?: { replace?: boolean }) => {
    if (!keys.includes(key)) return;
    apply({ [key]: value }, options);
  };
  const setFilters = (partial: Record<string, string>, options?: { replace?: boolean }) => apply(partial, options);
  const clear = () => setParams((current) => {
    const next = new URLSearchParams(current);
    keys.forEach((key) => next.delete(key));
    return next;
  });
  return { values, setFilter, setFilters, clear };
}

/**
 * Arbitrary-key query writer for list pages that own non-filter keys (tab, view, stage), the seam
 * the working-set hook does not cover. Writes derive from the data router's LIVE committed
 * location at CALL time — never from this render's captured `location.search`. React applies
 * router commits as transitions, so between another writer committing a parameter (a Procurement
 * row click adds `?open=` for its side panel) and React re-rendering, a captured copy still reads
 * the older search; navigating from it replaces the address and silently drops the newer
 * parameter (1201: the clicked row's side panel never opened). The data router exposes the
 * committed location immediately at `router.state.location`; without a data router (plain
 * `MemoryRouter` harnesses) the render's location is the only copy there is.
 */
export function useUpdateQuery() {
  const location = useLocation();
  const navigate = useNavigate();
  const dataRouter = useContext(UNSAFE_DataRouterContext)?.router;
  return useCallback((updates: Record<string, string | null>) => {
    const live = dataRouter?.state.location ?? location;
    const params = new URLSearchParams(live.search);
    for (const [key, value] of Object.entries(updates)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const next = params.toString();
    navigate(`${live.pathname}${next ? `?${next}` : ''}`, { replace: true, state: live.state });
  }, [dataRouter, location, navigate]);
}
