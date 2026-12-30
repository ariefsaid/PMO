import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useLatestRead, type LatestRead } from './useLatestRead';

/** One read per record, each answered by hand, so a test chooses the order in which the answers arrive. */
function setup(first: string | null) {
  const pending: { id: string; resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  const readers = new Map<string, () => Promise<string>>();
  const readerOf = (id: string) => {
    if (!readers.has(id)) readers.set(id, () => new Promise((resolve, reject) => { pending.push({ id, resolve, reject }); }));
    return readers.get(id)!;
  };
  const seen: LatestRead<string>[] = [];
  const view = renderHook(({ id, again }: { id: string | null; again: number }) =>
    useLatestRead(id === null ? null : readerOf(id), (answer) => { seen.push(answer); }, again), { initialProps: { id: first, again: 0 } });
  const settled = () => seen.filter((answer) => answer.status !== 'loading');
  return { ...view, pending, seen, settled };
}

describe('useLatestRead', () => {
  it('reports loading, then the answer', async () => {
    const { pending, seen } = setup('a');
    expect(seen).toEqual([{ status: 'loading' }]);
    await act(async () => { pending[0].resolve('A'); });
    expect(seen).toEqual([{ status: 'loading' }, { status: 'ready', data: 'A' }]);
  });

  it('keeps only the current record when the old record answers last', async () => {
    const { pending, rerender, settled } = setup('old');
    rerender({ id: 'current', again: 0 });
    await act(async () => { pending[1].resolve('CURRENT'); });
    await act(async () => { pending[0].resolve('OLD'); });
    expect(settled()).toEqual([{ status: 'ready', data: 'CURRENT' }]);
  });

  it('drops a late failure of the old record', async () => {
    const { pending, rerender, settled } = setup('old');
    rerender({ id: 'current', again: 0 });
    await act(async () => { pending[1].resolve('CURRENT'); });
    await act(async () => { pending[0].reject(new Error('old')); });
    expect(settled()).toEqual([{ status: 'ready', data: 'CURRENT' }]);
  });

  it('reads the current record when a reload kept from the old record runs', async () => {
    const { pending, rerender, result } = setup('old');
    const reload = result.current;
    rerender({ id: 'current', again: 0 });
    act(() => { void reload(); });
    expect(pending.map((read) => read.id)).toEqual(['old', 'current', 'current']);
  });

  it('reports a failure and reads again on reload and when the trigger changes', async () => {
    const { pending, rerender, result, settled } = setup('a');
    await act(async () => { pending[0].reject(new Error('offline')); });
    expect(settled()).toEqual([{ status: 'error' }]);
    act(() => { void result.current(); });
    expect(pending).toHaveLength(2);
    rerender({ id: 'a', again: 1 });
    expect(pending).toHaveLength(3);
  });

  it('reads nothing without a reader, and drops the answer that was on its way', async () => {
    const { pending, rerender, result, settled } = setup('a');
    rerender({ id: null, again: 0 });
    await act(async () => { pending[0].resolve('A'); await result.current(); });
    expect(pending).toHaveLength(1);
    expect(settled()).toEqual([]);
  });

  it('reports nothing and reads nothing after unmount', async () => {
    const { pending, unmount, result, settled } = setup('a');
    unmount();
    await act(async () => { pending[0].resolve('A'); await result.current(); });
    expect(pending).toHaveLength(1);
    expect(settled()).toEqual([]);
  });

  it('turns a reader that throws at once into a failure', async () => {
    const apply = vi.fn();
    const broken = () => { throw new Error('broken'); };
    await act(async () => { renderHook(() => useLatestRead(broken, apply)); });
    expect(apply).toHaveBeenLastCalledWith({ status: 'error' });
  });
});
