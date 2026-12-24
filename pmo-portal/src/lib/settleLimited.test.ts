import { describe, expect, it } from 'vitest';
import { settleLimited } from './settleLimited';

describe('settleLimited', () => {
  it('never runs more than the limit at once and keeps input order', async () => {
    let live = 0; let peak = 0;
    const res = await settleLimited([1, 2, 3, 4, 5, 6, 7, 8, 9], 4, async (n) => { live += 1; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live -= 1; return n * 2; });
    expect(peak).toBe(4);
    expect(res.map((r) => (r.status === 'fulfilled' ? r.value : null))).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });
  it('reports each failure in its own slot and still runs the rest', async () => {
    const res = await settleLimited(['a', 'b', 'c'], 2, async (s) => { if (s === 'b') throw new Error('no'); return s; });
    expect(res.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
  it('handles an empty list', async () => { expect(await settleLimited([], 4, async () => 1)).toEqual([]); });
});
