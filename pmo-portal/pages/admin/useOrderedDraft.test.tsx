import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useOrderedDraft } from './useOrderedDraft';

interface Saved { id?: string; name: string }
interface Item { key: number; name: string }
const toItems = (saved: readonly Saved[], nextKey: () => number): Item[] => saved.map((s) => ({ key: nextKey(), name: s.name }));
const A: Saved[] = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];

const setup = (data: Saved[] | undefined) => renderHook(
  (query: { data: Saved[] | undefined; isError: boolean }) => useOrderedDraft({ query, max: 3, toItems }),
  { initialProps: { data, isError: false } },
);
const names = (r: ReturnType<typeof setup>['result']) => r.current.items?.map((i) => i.name);

describe('useOrderedDraft', () => {
  it('has no items until the list is read', () => {
    const { result, rerender } = setup(undefined);
    expect(result.current.items).toBeNull();
    rerender({ data: A, isError: false });
    expect(names(result)).toEqual(['A', 'B']);
    expect(result.current.openedItemIds).toEqual(['a', 'b']);
    expect(result.current.dirty).toBe(false);
  });

  it('adds up to the limit, moves inside the list and removes', () => {
    const { result } = setup(A);
    act(() => result.current.add((key) => ({ key, name: 'C' })));
    expect(result.current.full).toBe(true);
    act(() => result.current.add((key) => ({ key, name: 'D' })));
    expect(names(result)).toEqual(['A', 'B', 'C']);
    act(() => result.current.move(2, -1));
    act(() => result.current.move(0, -1));
    act(() => result.current.move(2, 1));
    expect(names(result)).toEqual(['A', 'C', 'B']);
    act(() => result.current.remove(0));
    expect(names(result)).toEqual(['C', 'B']);
    expect(result.current.dirty).toBe(true);
    expect(new Set(result.current.items?.map((i) => i.key)).size).toBe(2);
  });

  it('follows a refetch while nothing is edited', () => {
    const { result, rerender } = setup(A);
    rerender({ data: [{ id: 'c', name: 'C' }], isError: false });
    expect(names(result)).toEqual(['C']);
    expect(result.current.changed).toBe(false);
  });

  it('keeps edits and the opened ids when a refetch brings a different list, until a reset', () => {
    const { result, rerender } = setup(A);
    act(() => result.current.change((items) => items.map((i, n) => (n === 0 ? { ...i, name: 'typed' } : i))));
    rerender({ data: [{ id: 'c', name: 'C' }], isError: false });
    expect(names(result)).toEqual(['typed', 'B']);
    expect(result.current.changed).toBe(true);
    expect(result.current.openedItemIds).toEqual(['a', 'b']);
    act(() => result.current.reset());
    expect(names(result)).toEqual(['C']);
    expect(result.current).toMatchObject({ dirty: false, changed: false, openedItemIds: ['c'] });
  });

  it('keeps edits through a refetch of the same list and through a failed one', () => {
    const { result, rerender } = setup(A);
    act(() => result.current.remove(1));
    rerender({ data: A.map((s) => ({ ...s })), isError: false });
    rerender({ data: A, isError: true });
    rerender({ data: undefined, isError: true });
    rerender({ data: A, isError: false });
    expect(names(result)).toEqual(['A']);
    expect(result.current).toMatchObject({ dirty: true, changed: false });
  });

  it('is clean after a save, but keeps what was typed while the save ran', () => {
    const { result, rerender } = setup(A);
    act(() => result.current.remove(1));
    const sent = result.current.items!;
    act(() => result.current.add((key) => ({ key, name: 'later' })));
    act(() => result.current.saved(sent));
    rerender({ data: [{ id: 'n', name: 'A' }], isError: false });
    expect(names(result)).toEqual(['A', 'later']);
    expect(result.current.dirty).toBe(true);
    act(() => result.current.reset());
    act(() => result.current.remove(0));
    act(() => result.current.saved(result.current.items!));
    expect(result.current.dirty).toBe(false);
  });
});
