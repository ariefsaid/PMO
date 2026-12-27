import { describe, expect, it, vi } from 'vitest';
import { readEveryWindow, readEveryCursorPage } from '../readEvery';

describe('readEveryWindow (REQ-23)', () => {
  it('reads every window until the last one says there is no more', async () => {
    const read = vi.fn(async (i: number) => ({ rows: [i * 2, i * 2 + 1], hasMore: i < 2 }));
    expect(await readEveryWindow(read)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(read.mock.calls.map((c) => c[0])).toEqual([0, 1, 2]);
  });

  it('fails the whole read when one window fails, and never returns the rows before it', async () => {
    const read = async (i: number) => { if (i === 1) throw new Error('page failed'); return { rows: [i], hasMore: true }; };
    await expect(readEveryWindow(read)).rejects.toThrow('page failed');
  });

  it('stops a read that never ends, with an error', async () => {
    await expect(readEveryWindow(async () => ({ rows: [1], hasMore: true }), 5)).rejects.toThrow(/too many/i);
    await expect(readEveryWindow(async () => ({ rows: [], hasMore: true }))).rejects.toThrow(/empty page/i);
  });
});

describe('readEveryCursorPage', () => {
  it('asks for the next page until none is left and returns the rows of every page', async () => {
    const pages = [[1, 2], [3, 4], [5]];
    let next = 1;
    const query = {
      data: { pages: [pages[0]] }, hasNextPage: true,
      fetchNextPage: vi.fn(async () => { const p = pages.slice(0, ++next); return { data: { pages: p }, hasNextPage: next < pages.length }; }),
    };
    expect(await readEveryCursorPage(query, (page) => page)).toEqual([1, 2, 3, 4, 5]);
    expect(query.fetchNextPage).toHaveBeenCalledTimes(2);
  });

  it('fails when a next page fails', async () => {
    const query = { data: { pages: [[1]] }, hasNextPage: true, fetchNextPage: async () => { throw new Error('next failed'); } };
    await expect(readEveryCursorPage(query, (page: number[]) => page)).rejects.toThrow('next failed');
  });

  it('returns the first page when it is the only one', async () => {
    expect(await readEveryCursorPage({ data: { pages: [[7]] }, hasNextPage: false, fetchNextPage: vi.fn() }, (p: number[]) => p)).toEqual([7]);
  });
});
