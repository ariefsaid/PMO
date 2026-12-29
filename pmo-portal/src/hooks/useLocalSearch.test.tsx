import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { splitHighlight, useLocalSearch } from './useLocalSearch';

interface Row { code: string; text: string }
const ROWS: Row[] = [
  { code: 'B.1', text: 'Concrete slab A.2.1 repair' },
  { code: 'A.2.1', text: 'Excavation' },
  { code: 'C.9', text: 'Steel beam, concrete anchor' },
];
const FIELDS = { code: (r: Row) => r.code, text: (r: Row) => r.text };

describe('useLocalSearch', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows the typed text at once but narrows the list only after 250 ms', () => {
    const { result } = renderHook(() => useLocalSearch(ROWS, FIELDS));
    expect(result.current.matches).toHaveLength(3);
    act(() => result.current.setQuery('excav'));
    expect(result.current.query).toBe('excav');
    expect(result.current.matches).toHaveLength(3);
    act(() => { vi.advanceTimersByTime(249); });
    expect(result.current.matches).toHaveLength(3);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current.matches.map((r) => r.code)).toEqual(['A.2.1']);
  });

  it('matches the code by part, the description by every word, ignoring case, and ranks code matches first', () => {
    const { result } = renderHook(() => useLocalSearch(ROWS, FIELDS));
    act(() => result.current.setQuery('a.2.1'));
    act(() => { vi.advanceTimersByTime(250); });
    expect(result.current.matches.map((r) => r.code)).toEqual(['A.2.1', 'B.1']);
    act(() => result.current.setQuery('CONCRETE anchor'));
    act(() => { vi.advanceTimersByTime(250); });
    expect(result.current.matches.map((r) => r.code)).toEqual(['C.9']);
  });

  it('clear drops the text and the narrowing at once', () => {
    const { result } = renderHook(() => useLocalSearch(ROWS, FIELDS));
    act(() => result.current.setQuery('zzz'));
    act(() => { vi.advanceTimersByTime(250); });
    expect(result.current.matches).toHaveLength(0);
    act(() => result.current.clear());
    expect(result.current.matches).toHaveLength(3);
    expect(result.current.query).toBe('');
  });
});

describe('splitHighlight', () => {
  it('marks each occurrence, in the original case', () => {
    expect(splitHighlight('Steel BEAM, beam', ['beam'])).toEqual([
      { text: 'Steel ', hit: false }, { text: 'BEAM', hit: true }, { text: ', ', hit: false }, { text: 'beam', hit: true },
    ]);
  });
  it('treats regular-expression characters as plain text', () => {
    expect(splitHighlight('A.2.1 and AX2X1', ['a.2.1'])).toEqual([{ text: 'A.2.1', hit: true }, { text: ' and AX2X1', hit: false }]);
  });
  it('returns the text whole with nothing to mark', () => {
    expect(splitHighlight('Slab', [])).toEqual([{ text: 'Slab', hit: false }]);
  });
});
