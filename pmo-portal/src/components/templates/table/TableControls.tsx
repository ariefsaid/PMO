import React, { useCallback, useEffect, useRef } from 'react';
import { cn } from '@/src/lib/ui/cn';
import { SearchIcon } from 'lucide-react';
import { Input } from '@/src/components/shadcn/input';
import { trackSearchOutcome, trackSearchUsed } from '@/src/lib/analytics';
import { searchOutcomeOf } from '@/src/lib/analytics/searchProducers';

const SEARCH_USED_DEBOUNCE_MS = 500;

/** Translation-ready copy and recovery action for a table whose active filters match no rows. */
export interface FilteredEmptyOptions {
  /** Defaults to "No <record> match these filters." from the table's `recordName`. */
  message?: string;
  /** Defaults to "Clear all filters". */
  clearFiltersLabel?: string;
  onClearFilters: () => void;
}

/**
 * Toolbar seamed to the table top (or `standalone` fully rounded). `flat` is the row inside a framed
 * list card: no box of its own, only the rule under it.
 */
export const Toolbar: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { standalone?: boolean; flat?: boolean }
> = ({ standalone = false, flat = false, className, children, ...rest }) => (
  <div
    className={cn(
      'flex flex-wrap items-center gap-2',
      flat
        ? 'border-b border-border px-3 py-2.5'
        : [
            'border border-border bg-card px-[var(--space-content-inset)] py-2',
            standalone ? 'mb-[var(--space-group)] rounded-lg' : 'rounded-t-lg border-b-0',
          ],
      className
    )}
    {...rest}
  >
    {children}
  </div>
);

export interface SearchMiniProps extends React.InputHTMLAttributes<HTMLInputElement> {
  containerClassName?: string;
  /**
   * `search_used` analytics (2026-07-13 wiring plan) — a stable id for this search
   * surface (e.g. 'companies-list'). Tracking is opt-in: omit `searchSurface` or
   * `module` to skip it entirely. Fires once per search intent (500ms idle, or
   * immediately on Enter) — never per keystroke, and NEVER the query text itself.
   */
  searchSurface?: string;
  /** See `searchSurface`. The module this search surface belongs to. */
  module?: string;
  /** The current result count AFTER filtering by `value` — read only at fire time. */
  resultCount?: number;
}

/** Borderless search field shell. */
export const SearchMini: React.FC<SearchMiniProps> = ({
  containerClassName,
  className,
  searchSurface,
  module,
  resultCount,
  value,
  onKeyDown,
  ...rest
}) => {
  // `resultCount` changes every keystroke (the parent's filtered list recomputes) but
  // must never itself restart/duplicate the debounce — read the latest value via a ref
  // at fire time instead of putting it in the effect's dependency list.
  const resultCountRef = useRef(resultCount);
  resultCountRef.current = resultCount;
  const timerRef = useRef<number | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);

  // The last intent already reported, so Enter right after the idle debounce adds no second event.
  const firedValueRef = useRef<string | undefined>(undefined);

  const fire = useCallback((query: string) => {
    if (!searchSurface || !module || firedValueRef.current === query) return;
    firedValueRef.current = query;
    trackSearchUsed(searchSurface, resultCountRef.current, module);
    trackSearchOutcome(searchSurface, module, searchOutcomeOf(resultCountRef.current));
  }, [searchSurface, module]);

  useEffect(() => {
    if (!searchSurface || !module) return undefined;
    const str = typeof value === 'string' ? value : '';
    if (!str.trim()) { firedValueRef.current = undefined; return undefined; }
    timerRef.current = window.setTimeout(() => {
      fire(str);
      timerRef.current = undefined;
    }, SEARCH_USED_DEBOUNCE_MS);
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fire` reads searchSurface/module/resultCountRef; only `value` should restart the debounce.
  }, [value, searchSurface, module]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (timerRef.current !== undefined) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
      const str = typeof value === 'string' ? value : '';
      if (str.trim()) fire(str);
    }
    onKeyDown?.(e);
  };

  // The library Input is the whole bordered box; the icon sits over its start.
  return (
    <div
      className={cn(
        'touch-target relative flex min-w-0 items-center sm:min-w-[190px]',
        containerClassName
      )}
      // The touch target's expanded hit area is outside the input: a tap there still lands in the field.
      onClick={() => inputRef.current?.focus()}
    >
      <SearchIcon aria-hidden className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
      <Input
        ref={inputRef}
        type="search"
        autoComplete="off"
        value={value}
        onKeyDown={handleKeyDown}
        className={cn('pl-8', className)}
        {...rest}
      />
    </div>
  );
};
