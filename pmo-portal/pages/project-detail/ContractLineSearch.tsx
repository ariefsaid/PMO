import React, { createContext, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchMini } from '@/src/components/templates/table';
import { useLocalPages, LOCAL_PAGE_SIZE } from '@/src/hooks/useLocalPages';
import { useLocalSearch, type HighlightPart, type LocalSearchFields } from '@/src/hooks/useLocalSearch';
import { formatNumberWhole } from '@/src/lib/format';

/**
 * Search and pages for a contract-line table whose rows are all loaded (#3851, picture 8). Nothing is read: the search
 * narrows the rows in memory. The text state lives here, below the tab, so a keystroke redraws this table only.
 * A list of 50 rows or fewer gets no search and no pages. The search stays once shown, even for 0 matches.
 */
interface Highlight { code: (value: string) => HighlightPart[]; text: (value: string) => HighlightPart[] }
const NO_HIGHLIGHT: Highlight = { code: (value) => [{ text: value, hit: false }], text: (value) => [{ text: value, hit: false }] };
const HighlightContext = createContext<Highlight>(NO_HIGHLIGHT);

const Parts: React.FC<{ parts: HighlightPart[] }> = ({ parts }) => (
  <>{parts.map((part, index) => (part.hit ? <mark key={index} className="rounded-sm bg-warning/15 text-inherit">{part.text}</mark> : <React.Fragment key={index}>{part.text}</React.Fragment>))}</>
);
/** An item code with the matched text marked. Draws the plain code outside a search. */
export const MatchedCode: React.FC<{ value: string }> = ({ value }) => <Parts parts={useContext(HighlightContext).code(value)} />;
/** An item description with the matched words marked. */
export const MatchedText: React.FC<{ value: string }> = ({ value }) => <Parts parts={useContext(HighlightContext).text(value)} />;

export interface ContractLineSearchView<T> {
  /** The rows to give the table: the matches, code matches first (a column sort the person chose wins in the table). */
  rows: T[];
  /** Spread on the table: the page footer, sized to the matches. */
  paging: ReturnType<typeof useLocalPages>;
  /** The search field, or null while the list is one page or less. */
  control: React.ReactNode;
  /** The match count, or the hint after no match. Null when nothing is typed. */
  count: React.ReactNode;
  /** True when the typed text matches no line: the table shows the no-match state with `filteredEmpty`. */
  noMatch: boolean;
  /** The no-match line and its clear action, for the table's `filteredEmpty`. */
  filteredEmpty: { message: string; clearFiltersLabel: string; onClearFilters: () => void } | undefined;
}

export function ContractLineSearch<T>({ rows, fields, children }: {
  rows: readonly T[];
  fields: LocalSearchFields<T>;
  children: (view: ContractLineSearchView<T>) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const search = useLocalSearch(rows, fields);
  const paging = useLocalPages(search.matches.length, search.applied, rows.length);
  const highlight = useMemo<Highlight>(() => ({ code: search.highlightCode, text: search.highlightText }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the highlight changes only with the applied text
    [search.applied]);
  // The search shows by the rows before filtering, so a short or empty result keeps the field.
  const shown = rows.length > LOCAL_PAGE_SIZE;
  const label = t('projectTabs:contractQuantities.lineSearch.label', 'Search by item code or description');
  const noMatch = shown && search.searching && search.matches.length === 0;

  const control = shown ? (
    <SearchMini
      value={search.query}
      onChange={(e) => search.setQuery(e.target.value)}
      aria-label={label}
      placeholder={label}
      containerClassName="w-full sm:w-72"
      // Enter in the search field never submits a window or form around it.
      onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
    />
  ) : null;

  const count = shown && search.searching ? (
    <p role="status" className="text-sm text-muted-foreground">
      {noMatch
        ? t('projectTabs:contractQuantities.lineSearch.noMatchHint', 'Check the spelling, or search by part of the code, for example “A.3”.')
        : t('projectTabs:contractQuantities.lineSearch.count', { defaultValue_one: '{{count}} line matches of {{total}}', defaultValue_other: '{{count}} lines match of {{total}}', count: search.matches.length, total: formatNumberWhole(rows.length) })}
    </p>
  ) : null;

  const filteredEmpty = noMatch ? {
    message: t('projectTabs:contractQuantities.lineSearch.noMatch', 'No line for “{{q}}”', { q: search.applied }),
    clearFiltersLabel: t('projectTabs:contractQuantities.lineSearch.clear', 'Clear search'),
    onClearFilters: search.clear,
  } : undefined;

  return (
    <HighlightContext.Provider value={highlight}>
      {children({ rows: shown ? search.matches as T[] : rows as T[], paging, control, count, noMatch, filteredEmpty })}
    </HighlightContext.Provider>
  );
}
