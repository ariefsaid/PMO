import { useEffect, useMemo, useState } from 'react';

/** Pause after the last keystroke before the list narrows (the same wait as the list searches, #2969). */
export const LOCAL_SEARCH_WAIT_MS = 250;

export interface LocalSearchFields<T> {
  /** The short identifier (an item code). A text match here ranks first. */
  code: (item: T) => string;
  /** The longer description. Every word the person typed must appear in it. */
  text: (item: T) => string;
}

export interface HighlightPart { text: string; hit: boolean }

const norm = (value: string) => value.trim().toLowerCase();
const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Split `text` so every case-insensitive occurrence of a needle is its own `hit` part. */
export function splitHighlight(text: string, needles: string[]): HighlightPart[] {
  const useful = needles.filter(Boolean);
  if (useful.length === 0 || text === '') return [{ text, hit: false }];
  const pattern = new RegExp(useful.sort((a, b) => b.length - a.length).map(escapeRe).join('|'), 'gi');
  const parts: HighlightPart[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), hit: false });
    parts.push({ text: match[0], hit: true });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}

/**
 * Search a list that is already in memory (a window, not the address bar). Case-insensitive: the code contains the
 * text, or every word appears in the description. Code matches come first, each group keeps the list's own order.
 * The query shows at once; the matches follow after the wait.
 */
export function useLocalSearch<T>(items: readonly T[], fields: LocalSearchFields<T>, waitMs = LOCAL_SEARCH_WAIT_MS) {
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  useEffect(() => {
    if (query === applied) return undefined;
    const timer = window.setTimeout(() => setApplied(query), waitMs);
    return () => window.clearTimeout(timer);
  }, [query, applied, waitMs]);

  const needle = norm(applied);
  const { code, text } = fields;
  const matches = useMemo(() => {
    if (needle === '') return items;
    const words = needle.split(/\s+/);
    const byCode: T[] = [];
    const byText: T[] = [];
    for (const item of items) {
      if (code(item).toLowerCase().includes(needle)) byCode.push(item);
      else {
        const description = text(item).toLowerCase();
        if (words.every((word) => description.includes(word))) byText.push(item);
      }
    }
    return [...byCode, ...byText];
    // `code` and `text` are read when the needle or the list changes; callers pass stable accessors.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, needle]);

  const words = useMemo(() => (needle === '' ? [] : needle.split(/\s+/)), [needle]);
  return {
    query,
    setQuery,
    /** The text the matches were made from (after the wait). */
    applied: applied.trim(),
    matches,
    searching: needle !== '',
    highlightCode: (value: string) => splitHighlight(value, [needle]),
    highlightText: (value: string) => splitHighlight(value, words),
    clear: () => { setQuery(''); setApplied(''); },
  };
}
