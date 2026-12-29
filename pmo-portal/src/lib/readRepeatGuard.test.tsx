// #3314: one browser read repeated about 88 times a second for four minutes. These tests drive the shared client itself.
import { useEffect } from 'react';
import { QueryClientProvider, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackReadRepeatHeld } from './analytics';
import { queryClient } from './queryClient';

vi.mock('./analytics', async (load) => ({ ...(await load<typeof import('./analytics')>()), trackReadRepeatHeld: vi.fn() }));

const READ_MS = 10;
const answer = () => new Promise<number>((resolve) => { setTimeout(() => resolve(1), READ_MS); });
const read = vi.fn(answer);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = (ui: React.ReactNode) => render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

let run = 0;
let key: string[];

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset().mockImplementation(answer);
  vi.mocked(trackReadRepeatHeld).mockReset();
  key = ['repeat-guard-read', `case-${(run += 1)}`];
});
afterEach(() => {
  act(() => queryClient.clear());
  vi.useRealTimers();
});

/** The fault: every answer makes the effect ask for the same read again. */
function SelfInvalidating() {
  const { dataUpdatedAt } = useQuery({ queryKey: key, queryFn: read });
  useEffect(() => {
    if (dataUpdatedAt) void queryClient.invalidateQueries({ queryKey: key });
  }, [dataUpdatedAt]);
  return null;
}

describe('a read that repeats without end', () => {
  it('is held to a few quick reads and then one a second, with one warning event', async () => {
    show(<SelfInvalidating />);
    await pass(20_000);
    expect(read.mock.calls.length).toBeLessThanOrEqual(25);
    // Held back, not stopped: the screen still gets fresh data.
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(20);
    expect(vi.mocked(trackReadRepeatHeld).mock.calls).toEqual([['repeat-guard-read']]);
  });

  it('is held when a component that always reads on mount is remounted over and over', async () => {
    function Gate() {
      useQuery({ queryKey: key, queryFn: read, staleTime: 0, refetchOnMount: 'always' });
      return null;
    }
    const tree = (n: number) => <QueryClientProvider client={queryClient}><Gate key={n} /></QueryClientProvider>;
    const { rerender } = render(tree(0));
    for (let n = 1; n <= 500; n += 1) {
      await pass(20);
      rerender(tree(n));
    }
    expect(read.mock.calls.length).toBeLessThanOrEqual(15);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(10);
  });

  it('is held for a paged list too', async () => {
    function Paged() {
      const { dataUpdatedAt } = useInfiniteQuery({
        queryKey: key, queryFn: read, initialPageParam: 0, getNextPageParam: () => undefined,
      });
      useEffect(() => {
        if (dataUpdatedAt) void queryClient.invalidateQueries({ queryKey: key });
      }, [dataUpdatedAt]);
      return null;
    }
    show(<Paged />);
    await pass(10_000);
    expect(read.mock.calls.length).toBeLessThanOrEqual(15);
  });

  it('sends nothing for a held read whose screen has gone', async () => {
    const { unmount } = show(<SelfInvalidating />);
    await pass(500);
    const sent = read.mock.calls.length;
    unmount();
    await pass(5_000);
    expect(read).toHaveBeenCalledTimes(sent);
  });
});

describe('reads that are never held', () => {
  /** Uses up the quick reads of `key`, so the next repeat is held. */
  const exhaust = async () => {
    show(<SelfInvalidating />);
    await pass(500);
    const sent = read.mock.calls.length;
    await pass(100);
    expect(read).toHaveBeenCalledTimes(sent);
    return sent;
  };

  it('a person pressing Retry reads at once, even while a repeat is waiting', async () => {
    const sent = await exhaust();
    show(<button onClick={() => void queryClient.refetchQueries({ queryKey: key })}>Retry</button>);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await pass(0);
    expect(read.mock.calls.length).toBeGreaterThan(sent);
  });

  it('a person pressing Retry after every failed answer always reads at once', async () => {
    read.mockRejectedValue(Object.assign(new Error('refused'), { status: 403 }));
    function Failing() {
      const { refetch } = useQuery({ queryKey: key, queryFn: read });
      return <button onClick={() => void refetch()}>Retry</button>;
    }
    show(<Failing />);
    await pass(50);
    for (let press = 1; press <= 12; press += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await pass(50);
      expect(read).toHaveBeenCalledTimes(1 + press);
    }
  });

  it('a new key reads at once while another key is held', async () => {
    await exhaust();
    const other = vi.fn(answer);
    const answered = queryClient.fetchQuery({ queryKey: [...key, 'other'], queryFn: other });
    await pass(READ_MS);
    expect(other).toHaveBeenCalledTimes(1);
    await expect(answered).resolves.toBe(1);
  });

  it('the first read after the cache is emptied for another account goes at once', async () => {
    await exhaust();
    cleanup();
    queryClient.clear();
    read.mockClear();
    const answered = queryClient.fetchQuery({ queryKey: key, queryFn: read });
    await pass(READ_MS);
    expect(read).toHaveBeenCalledTimes(1);
    await expect(answered).resolves.toBe(1);
  });

  it.each(['saved', 'refused'])('the read after a save that was %s goes at once', async (outcome) => {
    let save = () => {};
    let sentAtSettle = -1;
    const reread = () => {
      sentAtSettle = read.mock.calls.length;
      void queryClient.invalidateQueries({ queryKey: key });
    };
    function Saver() {
      const { mutate } = useMutation({
        mutationFn: () => (outcome === 'saved' ? Promise.resolve() : Promise.reject(new Error('no'))),
        onSuccess: reread,
        onError: reread,
      });
      save = mutate;
      return null;
    }
    await exhaust();
    show(<Saver />);
    act(() => save());
    await pass(5);
    expect(sentAtSettle).toBeGreaterThan(0);
    expect(read.mock.calls.length).toBeGreaterThan(sentAtSettle);
  });
});

it('keeps an offline read paused, as before the guard', () => {
  expect(queryClient.defaultQueryOptions({ queryKey: key }).networkMode).toBe('online');
});
