import { describe, expect, it } from 'vitest';
import { fetchAllPages, fetchAllPagesParallel, fetchAllRowsByKeyset, PAGE_SCAN_SIZE } from './pagedRead';

/** A fake Supabase builder: lazy, records the signal handed to `abortSignal`, resolves a full page. */
function builder<R>(result: R, seen: AbortSignal[]) {
  return {
    abortSignal(signal: AbortSignal) { seen.push(signal); return this; },
    then<A, B>(ok?: ((v: R) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
      return Promise.resolve(result).then(ok, no);
    },
  };
}

const fullPage = (from = 0) => Array.from({ length: PAGE_SCAN_SIZE }, (_, i) => ({ id: String(from + i).padStart(9, '0') }));

describe('paged reads stop when the query is cancelled', () => {
  it('fetchAllPages: the request gets the signal, and a cancel after page 1 requests no further page', async () => {
    const seen: AbortSignal[] = [];
    const controller = new AbortController();
    let calls = 0;
    const read = fetchAllPages((from) => {
      calls++;
      const b = builder({ data: fullPage(from), error: null }, seen);
      controller.abort(); // the person leaves while page 1 is in flight
      return b;
    }, controller.signal);
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.aborted).toBe(true);
  });

  it('fetchAllRowsByKeyset: no further page after a cancel', async () => {
    const seen: AbortSignal[] = [];
    const controller = new AbortController();
    let calls = 0;
    const read = fetchAllRowsByKeyset(() => {
      calls++;
      controller.abort();
      return builder({ data: fullPage(), error: null }, seen);
    }, undefined, controller.signal);
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(1);
    expect(seen[0]!.aborted).toBe(true);
  });

  it('fetchAllPagesParallel: no further page after a cancel', async () => {
    const seen: AbortSignal[] = [];
    const controller = new AbortController();
    let calls = 0;
    const read = fetchAllPagesParallel(() => {
      calls++;
      controller.abort();
      return builder({ data: fullPage(), error: null, count: PAGE_SCAN_SIZE * 5 }, seen);
    }, controller.signal);
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(1);
    expect(seen[0]!.aborted).toBe(true);
  });

  it('an already-cancelled read sends nothing', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    await expect(fetchAllPages(() => { calls++; return builder({ data: [], error: null }, []); }, controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBe(0);
  });

  it.each(['success', 'error', 'rejection'])('preserves the cancellation when a late page returns %s', async (outcome) => {
    const controller = new AbortController();
    const reason = new DOMException('Left page', 'AbortError');
    const read = fetchAllPages(async () => {
      await Promise.resolve();
      if (outcome === 'rejection') throw new TypeError('Failed to fetch');
      return outcome === 'error'
        ? { data: null, error: { message: 'AbortError: Failed to fetch' } }
        : { data: [1], error: null };
    }, controller.signal);
    controller.abort(reason);
    await expect(read).rejects.toBe(reason);
  });

  it('without a signal, a plain page callback still works', async () => {
    expect(await fetchAllPages(async () => ({ data: [1, 2], error: null }))).toEqual([1, 2]);
  });
});
