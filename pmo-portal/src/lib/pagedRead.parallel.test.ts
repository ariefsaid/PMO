import { describe, expect, it } from 'vitest';
import { fetchAllPagesParallel, PAGE_SCAN_SIZE } from './pagedRead';

/** A fake table of `n` ordered rows behind the page callback; records every call. */
function table(n: number, opts: { count?: number | null; cap?: number } = {}) {
  const calls: Array<{ from: number; to: number; withCount: boolean }> = [];
  let inFlight = 0;
  let peak = 0;
  const page = async (from: number, to: number, withCount: boolean) => {
    calls.push({ from, to, withCount });
    inFlight++; peak = Math.max(peak, inFlight);
    await Promise.resolve();
    inFlight--;
    const end = Math.min(to + 1, from + (opts.cap ?? Infinity), n);
    const data = Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i);
    return { data, error: null, count: withCount ? (opts.count === undefined ? n : opts.count) : undefined };
  };
  return { page, calls, peak: () => peak };
}

describe('fetchAllPagesParallel', () => {
  it('a set that fits one page costs one request', async () => {
    const t = table(40);
    expect(await fetchAllPagesParallel(t.page)).toHaveLength(40);
    expect(t.calls).toHaveLength(1);
  });

  it('reads the rest of a large set together, in order, asking for the count only once', async () => {
    const t = table(PAGE_SCAN_SIZE * 13 + 250);
    const rows = await fetchAllPagesParallel(t.page);
    expect(rows).toEqual(Array.from({ length: PAGE_SCAN_SIZE * 13 + 250 }, (_, i) => i));
    expect(t.calls.filter((c) => c.withCount)).toHaveLength(1);
    expect(t.calls).toHaveLength(14);
    expect(t.peak()).toBeGreaterThan(1); // not one after another
    expect(t.peak()).toBeLessThanOrEqual(6);
  });

  it('an exact multiple of the page size does not read an empty extra page', async () => {
    const t = table(PAGE_SCAN_SIZE * 3);
    expect(await fetchAllPagesParallel(t.page)).toHaveLength(PAGE_SCAN_SIZE * 3);
    expect(t.calls).toHaveLength(3);
  });

  it('falls back to paging one after another when the server gives no total', async () => {
    const t = table(PAGE_SCAN_SIZE * 2 + 5, { count: null });
    expect(await fetchAllPagesParallel(t.page)).toHaveLength(PAGE_SCAN_SIZE * 2 + 5);
  });

  it('re-reads page by page when the set moved after the count (rows deleted, so the total is stale)', async () => {
    const t = table(PAGE_SCAN_SIZE * 2 + 500, { count: PAGE_SCAN_SIZE * 3 });
    expect(await fetchAllPagesParallel(t.page)).toHaveLength(PAGE_SCAN_SIZE * 2 + 500);
  });

  it('throws on a failing page instead of returning part of the set', async () => {
    const page = async (from: number, _to: number, withCount: boolean) => from >= PAGE_SCAN_SIZE * 2
      ? { data: null, error: { message: 'boom', code: 'XX001' } }
      : { data: Array.from({ length: PAGE_SCAN_SIZE }, (_, i) => from + i), error: null, count: withCount ? PAGE_SCAN_SIZE * 4 : undefined };
    await expect(fetchAllPagesParallel(page)).rejects.toMatchObject({ message: 'boom' });
  });
});
