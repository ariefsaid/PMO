import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { readCachedProjectRows } from './cachedProjectRows';

describe('readCachedProjectRows (AC-S20)', () => {
  it('writes the rows it read to the cache while its query is live', async () => {
    const client = new QueryClient();
    const controller = new AbortController();
    const rows = await readCachedProjectRows(client, ['rows'], ['p1'], async () => ({ p1: 1 }), { signal: controller.signal });
    expect(rows).toEqual({ p1: 1 });
    expect(client.getQueryData(['rows', 'p1'])).toBe(1);
  });

  it('a read that completes after its query was aborted writes nothing to the cache', async () => {
    const client = new QueryClient();
    const controller = new AbortController();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const pending = readCachedProjectRows(client, ['rows'], ['p1'], async () => { await gate; return { p1: 1 }; }, { signal: controller.signal });
    controller.abort();
    release();
    await pending;
    expect(client.getQueryCache().findAll({ queryKey: ['rows'] })).toHaveLength(0);
  });
});
