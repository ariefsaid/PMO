import { likeAny } from './postgrestLike';

/**
 * Record search by words (#3581). A person types the words they know ("kemang tower", "cement 50 kg"),
 * in any order and spread over the name, the code and the description. Each word must match one of the
 * searched columns; all words must match. One word behaves exactly as the old whole-text search.
 * Typed text is untrusted: every word goes through `likeAny` (quoted, LIKE-escaped), and the PostgREST
 * wildcard `*` is removed.
 */
export const MAX_SEARCH_WORDS = 5;

/** The typed text as at most five words. */
export function searchWords(text: string): string[] {
  return text.replace(/\*/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS);
}

/** One PostgREST `or` filter per word. Apply each with `query.or(filter)`: separate `or` calls are ANDed. */
export function searchWordFilters(text: string, columns: readonly string[]): string[] {
  return searchWords(text).map((word) => columns.map((column) => `${column}.ilike.${likeAny(word)}`).join(','));
}

/**
 * Orders one page of results so the row whose code is the typed text comes first, then rows that hold the
 * typed words as one phrase, then the rest in the server's order.
 * ponytail: ranks within the returned page only; a better match on a later page stays there. Rank in SQL if that matters.
 */
export function rankSearchRows<T>(rows: T[], text: string, code: (row: T) => string | null | undefined, labels: (row: T) => Array<string | null | undefined>): T[] {
  const phrase = searchWords(text).join(' ').toLowerCase();
  if (!phrase) return rows;
  const score = (row: T) => ((code(row) ?? '').toLowerCase() === phrase ? 0
    : labels(row).some((label) => (label ?? '').toLowerCase().includes(phrase)) ? 1 : 2);
  return rows.map((row, index) => ({ row, index, rank: score(row) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.row);
}
