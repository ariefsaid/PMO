// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://app.test';
const KEPT = '/assets/index-AAAAAAAA.js';
const NEW = '/assets/Deal-BBBBBBBB.js';

/** Runs the real public/sw.js against an in-memory cache that already keeps KEPT. */
async function startWorker() {
  const store = new Map<string, Response>([[KEPT, new Response('kept')]]);
  const cache = {
    keys: async () => [...store.keys()].map((p) => ({ url: ORIGIN + p })),
    match: async (p: string) => store.get(p)?.clone(),
    put: async (p: string, r: Response) => void store.set(p, r),
  };
  const handlers: Record<string, (e: unknown) => void> = {};
  const fetchMock = vi.fn(async () => new Response('from network'));
  const source = fs.readFileSync(path.resolve('public/sw.js'), 'utf8').replace("'__PRECACHE_FILES__'", JSON.stringify(KEPT));
  vm.runInNewContext(source, {
    self: { addEventListener: (t: string, h: (e: unknown) => void) => { handlers[t] = h; }, location: { origin: ORIGIN } },
    caches: { open: async () => cache, match: cache.match }, fetch: fetchMock,
    URL, Response, Set, Promise, Date, setTimeout, console,
  });
  await vi.advanceTimersByTimeAsync(0);
  const open = (p: string) => {
    const respondWith = vi.fn();
    handlers.fetch({ request: { method: 'GET', mode: 'cors', url: ORIGIN + p }, respondWith, waitUntil: vi.fn() });
    return respondWith;
  };
  return { open, store, fetchMock };
}

describe('service worker: a file opened for the first time', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('loads without the worker, and is kept once the page is quiet', async () => {
    const { open, store, fetchMock } = await startWorker();
    expect(open(NEW)).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock, 'no second fetch while the page starts').not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.has(NEW)).toBe(true);
    expect(open(NEW), 'the next open comes from the device').toHaveBeenCalledOnce();
  });

  it('a kept file comes from the device', async () => {
    const { open, fetchMock } = await startWorker();
    const respondWith = open(KEPT);
    expect(await (await respondWith.mock.calls[0][0]).text()).toBe('kept');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a second request before the file is kept goes through the worker and keeps it at once', async () => {
    const { open, store } = await startWorker();
    open(NEW);
    const again = open(NEW);
    expect(again).toHaveBeenCalledOnce();
    await again.mock.calls[0][0];
    await vi.advanceTimersByTimeAsync(0);
    expect(store.has(NEW)).toBe(true);
  });
});
