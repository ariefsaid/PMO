import { useCallback, useContext, useState } from 'react';
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router';

/** The rows-per-page choices every list offers. */
export const PAGE_SIZE_CHOICES = [25, 50, 100] as const;

/** The `pageSize` address parameter; anything that is not a choice gives the list's own default. */
export function parsePageSize(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  return (PAGE_SIZE_CHOICES as readonly number[]).includes(n) ? n : fallback;
}

/**
 * Rows per page for a list: kept in the address (`pageSize`, omitted at the list's default) so a reload and a shared
 * link keep it. Changing it returns to page 1. The caller passes the returned size to its read and to the pager.
 */
export function usePageSize(defaultSize = 25, { pageKey = 'page', sizeKey = 'pageSize' }: { pageKey?: string | string[]; sizeKey?: string } = {}) {
  const location = useContext(UNSAFE_LocationContext)?.location;
  const navigator = useContext(UNSAFE_NavigationContext)?.navigator;
  const [localSize, setLocalSize] = useState(defaultSize);
  const size = location ? parsePageSize(new URLSearchParams(location.search).get(sizeKey) ?? '', defaultSize) : localSize;
  const setSize = useCallback((next: number) => {
    if (!location || !navigator) { setLocalSize(next); return; }
    const params = new URLSearchParams(location.search);
    if (next === defaultSize) params.delete(sizeKey); else params.set(sizeKey, String(next));
    for (const key of [pageKey].flat()) params.delete(key);
    navigator.replace({ pathname: location.pathname, search: params.toString() ? `?${params}` : '', hash: location.hash }, location.state);
  }, [location, navigator, defaultSize, pageKey, sizeKey]);
  return [size, setSize] as const;
}
