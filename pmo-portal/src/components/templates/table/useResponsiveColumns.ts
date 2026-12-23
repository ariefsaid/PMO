import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Column } from './DataTable';

/** Tailwind's width steps, as `useIsDesktop` reads them. */
const STEPS: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const SHOW_FROM = /^(sm|md|lg|xl|2xl):table-cell$/;

/** Whether a column's `hidden xl:table-cell` style classes show it at the current width. */
function isShown(className: string, matching: ReadonlySet<string>): boolean {
  const tokens = className.split(/\s+/);
  if (!tokens.includes('hidden')) return true;
  return tokens.some((token) => { const step = SHOW_FROM.exec(token)?.[1]; return step !== undefined && matching.has(step); });
}

const withoutHiding = (className: string) =>
  className.split(/\s+/).filter((token) => token !== 'hidden' && !SHOW_FROM.test(token)).join(' ') || undefined;

/**
 * The columns the grid draws at this window width. The library grid gives every column a track, so a cell hidden with
 * CSS would leave its track behind and shift the cells after it. The column itself is left out instead, and comes back
 * when the window is wide enough.
 */
export function useResponsiveColumns<Row>(columns: Column<Row>[]): Column<Row>[] {
  const responsive = columns.some((column) => /(^|\s)hidden(\s|$)/.test(column.colClassName ?? ''));
  const subscribe = useCallback((onChange: () => void) => {
    if (!responsive || typeof window.matchMedia !== 'function') return () => {};
    const queries = Object.values(STEPS).map((step) => window.matchMedia(`(min-width: ${step}px)`));
    queries.forEach((query) => query.addEventListener('change', onChange));
    return () => queries.forEach((query) => query.removeEventListener('change', onChange));
  }, [responsive]);
  const matching = useSyncExternalStore(subscribe, () => {
    if (!responsive || typeof window.matchMedia !== 'function') return '';
    return Object.keys(STEPS).filter((name) => window.matchMedia(`(min-width: ${STEPS[name]}px)`).matches).join(' ');
  });
  return useMemo(() => {
    if (!responsive) return columns;
    const steps = new Set(matching.split(' '));
    return columns
      .filter((column) => isShown(column.colClassName ?? '', steps))
      .map((column) => (column.colClassName ? { ...column, colClassName: withoutHiding(column.colClassName) } : column));
  }, [columns, matching, responsive]);
}
