import { describe, it, expect } from 'vitest';
import { fetchAllRowsByKeysetRanges, PAGE_SCAN_SIZE } from './pagedRead';

const idOf = (n: number) => String(n).padStart(8, '0');
const table = (n: number) => Array.from({ length: n }, (_, i) => ({ id: idOf(i) }));

/** A fake table behind the same two reads the repository builds; counts rounds of requests that overlap in time. */
function fake(rows: { id: string }[], estimate: number | null, opts?: { onBoundary?: (offset: number) => { id: string }[] }) {
  const log: string[] = [];
  let live = 0;
  let maxLive = 0;
  const tick = async <R>(label: string, run: () => R): Promise<R> => {
    log.push(label);
    live++;
    maxLive = Math.max(maxLive, live);
    await Promise.resolve();
    await Promise.resolve();
    live--;
    return run();
  };
  const page = (after: string | null, limit: number, upTo: string | null, withCount: boolean) =>
    tick(`page ${after ?? '-'}..${upTo ?? '-'}`, () => ({
      data: rows.filter((r) => (after === null || r.id > after) && (upTo === null || r.id <= upTo)).slice(0, limit),
      error: null,
      count: withCount ? estimate : undefined,
    }));
  const boundaryAt = (offset: number) => tick(`probe ${offset}`, () => ({ data: opts?.onBoundary ? opts.onBoundary(offset) : rows.slice(offset, offset + 1), error: null }));
  return { page, boundaryAt, log, maxLive: () => maxLive };
}

describe('fetchAllRowsByKeysetRanges (PERF-1129)', () => {
  it('reads every row once, in id order, with the range reads in parallel', async () => {
    const rows = table(5024);
    const f = fake(rows, 5024);
    const got = await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt);
    expect(got.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(f.log.filter((l) => l.startsWith('probe')).length).toBe(4);
    expect(f.log.filter((l) => l.startsWith('page')).length).toBe(1 + 4 + 1); // page 1, four bounded ranges, the open tail
    expect(f.maxLive()).toBeGreaterThanOrEqual(5);
  });

  it('#2480 sends at most the asked number of requests at once', async () => {
    const rows = table(9500);
    const f = fake(rows, 9500);
    const got = await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt, undefined, undefined, 4);
    expect(got.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(f.maxLive()).toBe(4);
  });

  it('a list of one page is one request', async () => {
    const f = fake(table(40), 40);
    expect(await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt)).toHaveLength(40);
    expect(f.log).toHaveLength(1);
  });

  it('with no usable count it falls back to the plain keyset scan', async () => {
    const rows = table(2500);
    const f = fake(rows, null);
    const got = await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt);
    expect(got.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(f.log.some((l) => l.startsWith('probe'))).toBe(false);
    expect(f.maxLive()).toBe(1);
  });

  it('a low estimate still returns every row (the tail continues by keyset)', async () => {
    const rows = table(4500);
    const f = fake(rows, 2100);
    expect((await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt)).map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it('a high estimate makes the last probes empty and still returns every row', async () => {
    const rows = table(2300);
    const f = fake(rows, 9000);
    expect((await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt)).map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it('a range that grew past one page after its edges were read continues inside the range, with no duplicate and no gap', async () => {
    const base = table(3000);
    const f = fake(base, 3000);
    // 1,500 rows inserted between edge 1 (row 999) and edge 2 (row 1999) after the probes ran: ids sort between them.
    const extra = Array.from({ length: 1500 }, (_, i) => ({ id: `${idOf(1000)}-x${String(i).padStart(4, '0')}` }));
    const grown = [...base, ...extra].sort((a, b) => (a.id < b.id ? -1 : 1));
    const live = fake(grown, 3000, { onBoundary: (offset) => base.slice(offset, offset + 1) });
    const got = await fetchAllRowsByKeysetRanges(live.page, live.boundaryAt);
    expect(got.map((r) => r.id)).toEqual(grown.map((r) => r.id));
    expect(new Set(got.map((r) => r.id)).size).toBe(got.length);
    expect(f.log).toHaveLength(0);
  });

  it('a probe that is not after the previous edge ends the edge list; the tail covers the rest', async () => {
    const rows = table(4200);
    const f = fake(rows, 4200, { onBoundary: (offset) => (offset === 2999 ? [{ id: idOf(5) }] : rows.slice(offset, offset + 1)) });
    const got = await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt);
    expect(got.map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it('a failed probe or range page throws instead of returning a partial list', async () => {
    const rows = table(3000);
    const f = fake(rows, 3000);
    await expect(fetchAllRowsByKeysetRanges(f.page, async () => ({ data: null, error: { message: 'probe boom' } }))).rejects.toThrow('probe boom');
    let calls = 0;
    const flaky = (after: string | null, limit: number, upTo: string | null, withCount: boolean) =>
      ++calls === 3 ? Promise.resolve({ data: null, error: { message: 'range boom' } }) : f.page(after, limit, upTo, withCount);
    await expect(fetchAllRowsByKeysetRanges(flaky, f.boundaryAt)).rejects.toThrow('range boom');
  });

  it('hands each page to onPage as it arrives (page 1 included)', async () => {
    const rows = table(3000);
    const f = fake(rows, 3000);
    const seen: number[] = [];
    await fetchAllRowsByKeysetRanges(f.page, f.boundaryAt, (page) => seen.push(page.length));
    expect(seen.reduce((a, b) => a + b, 0)).toBe(3000);
    expect(PAGE_SCAN_SIZE).toBe(1000);
  });
});
