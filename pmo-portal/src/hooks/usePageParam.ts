import { useCallback, useContext, useEffect, useState } from 'react';
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router';

/** The `page` address parameter as a 1-based page number; anything missing or invalid is page 1. */
export function parsePageParam(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * A pasted or stale address can name a page past the end (rows were archived since). Once the true total is known
 * the address is corrected in place (replace, so Back does not return to the empty page).
 */
export function useClampPage(page: number, total: number | undefined, pageSize: number, setPage: (page: number, options: { replace: boolean }) => void) {
  const last = total === undefined ? undefined : Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (last !== undefined && page > last) setPage(last, { replace: true });
  }, [page, last, setPage]);
}

/** Page number in the route when available, or local state for a standalone embedded list. */
export function useOptionalPageParam(pageKey = 'page') {
  const location = useContext(UNSAFE_LocationContext)?.location;
  const navigator = useContext(UNSAFE_NavigationContext)?.navigator;
  const [localPage, setLocalPage] = useState(1);
  const page = location ? parsePageParam(new URLSearchParams(location.search).get(pageKey) ?? '') : localPage;
  const setPage = useCallback((next: number) => {
    if (!location || !navigator) { setLocalPage(next); return; }
    const params = new URLSearchParams(location.search);
    if (next > 1) params.set(pageKey, String(next)); else params.delete(pageKey);
    navigator.push({ pathname: location.pathname, search: params.toString() ? `?${params}` : '', hash: location.hash }, location.state);
  }, [location, navigator, pageKey]);
  return [page, setPage] as const;
}
