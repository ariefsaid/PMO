import { describe, it, expect } from 'vitest';
import { MAX_SEARCH_WORDS, rankSearchRows, searchWordFilters, searchWords } from './searchWords';

describe('searchWords: typed text as words (#3581)', () => {
  it('splits on any space, drops empty words and keeps at most five', () => {
    expect(searchWords('  kemang   tower ')).toEqual(['kemang', 'tower']);
    expect(searchWords('a b c d e f g')).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(MAX_SEARCH_WORDS).toBe(5);
    expect(searchWords('   ')).toEqual([]);
  });

  it('strips the PostgREST wildcard asterisk, so a typed * never widens the match', () => {
    expect(searchWords('cem* *')).toEqual(['cem']);
  });
});

describe('searchWordFilters: every word must match one column', () => {
  it('builds one quoted, escaped OR filter per word', () => {
    expect(searchWordFilters('kemang tower', ['name', 'code'])).toEqual([
      'name.ilike."%kemang%",code.ilike."%kemang%"',
      'name.ilike."%tower%",code.ilike."%tower%"',
    ]);
  });

  it('a single word builds exactly the filter a whole-text search built before', () => {
    expect(searchWordFilters('SP-2401', ['name', 'code'])).toEqual(['name.ilike."%SP-2401%",code.ilike."%SP-2401%"']);
  });

  it('keeps every character with meaning in a PostgREST filter literal: comma, parentheses, percent, underscore, backslash, quotes', () => {
    const [filter] = searchWordFilters('a,(b)%_\\"\'', ['name']);
    // Commas and parentheses sit inside the double-quoted value, so they cannot open a new condition or group.
    // Percent, underscore and backslash are LIKE-escaped, then the quote layer escapes backslash and double quote.
    expect(filter).toBe('name.ilike."%a,(b)\\\\%\\\\_\\\\\\\\\\"\'%"');
    expect(searchWordFilters('x, y', ['name'])).toEqual(['name.ilike."%x,%"', 'name.ilike."%y%"']);
  });
});

describe('rankSearchRows: an exact code, then the whole phrase, first', () => {
  const rows = [
    { code: 'KOT-10', name: 'Kemang Office Tower Annex' },
    { code: 'KRT-1', name: 'Kemang Residence Tower' },
    { code: 'KOT-1', name: 'Kemang Office Tower Phase 1' },
  ];
  const rank = (text: string) => rankSearchRows(rows, text, (r) => r.code, (r) => [r.name]).map((r) => r.code);

  it('puts the row whose code equals the typed text first, ignoring case', () => {
    expect(rank('kot-1')).toEqual(['KOT-1', 'KOT-10', 'KRT-1']);
  });

  it('puts rows that hold the typed words as one phrase ahead of rows that only hold each word', () => {
    expect(rank('residence tower')).toEqual(['KRT-1', 'KOT-10', 'KOT-1']);
  });

  it('keeps the server order when nothing ranks higher', () => {
    expect(rank('kemang')).toEqual(['KOT-10', 'KRT-1', 'KOT-1']);
  });
});
