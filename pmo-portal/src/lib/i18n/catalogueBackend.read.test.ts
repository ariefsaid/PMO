// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogueBackend } from './index';

/**
 * #3267 bounded-fix round (GLM review F-1/F-2) at the lowest sufficient layer: the SHIPPED
 * `catalogueBackend.read` with only the network faked. `vite.config.ts` keeps unit tests on the
 * unversioned `/locales`; the versioned address a deployed build fetches (the one a stale hash
 * leaves retired) is driven per test through `vi.stubEnv`, the pattern that comment establishes.
 *
 * F-1 — a versioned attempt that ends at its per-attempt time limit is TERMINAL: the unversioned
 *       retry exists for a retired versioned address, which fails fast with an HTTP-status or
 *       JSON-parse error, so retrying a stopped attempt only doubles the pressed-language
 *       mismatch window (measured 15.1 s pre-fix: two 8 s attempts).
 * F-2 — a departed document starts no request — including the retry after a mid-read departure,
 *       whose abort listener would be registered on an already-aborted signal and never fire —
 *       and each read settles its callback exactly once.
 * The fast stale-hash fallbacks (HTTP status, unparseable JSON) are guarded too: they must keep
 * recovering through the unversioned copy.
 */

const STALE = '/catalogues/stale123';

let calls: string[];

/** A fetch that never answers on its own and rejects with AbortError when aborted — what a real stalled request does. */
const stalled = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
  calls.push(String(input));
  return new Promise<never>((_resolve, fail) => {
    const signal = init?.signal;
    const abort = () => fail(new DOMException('The operation was aborted.', 'AbortError'));
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
});

beforeEach(() => {
  calls = [];
  vi.useFakeTimers();
  vi.stubEnv('VITE_CATALOGUE_BASE', STALE);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  // A test that dispatched pagehide aborted the module's catalogue controller; pageshow restores it (shipped listener).
  window.dispatchEvent(new Event('pageshow'));
});

describe('#3267 catalogueBackend.read: stopped attempts are terminal, departed documents start nothing', () => {
  it('a retired versioned address failing fast with an HTTP status still falls back to the unversioned copy', async () => {
    const fast = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return url.startsWith('/catalogues/')
        ? Promise.resolve({ ok: false, status: 404, json: async () => ({}) })
        : Promise.resolve({ ok: true, json: async () => ({ fromUnversioned: true }) });
    });
    vi.stubGlobal('fetch', fast);
    const cb = vi.fn();
    catalogueBackend.read!('en', 'common', cb);
    await vi.advanceTimersByTimeAsync(0);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(null, { fromUnversioned: true });
    expect(calls).toEqual([`${STALE}/en/common.json`, '/locales/en/common.json']);
  });

  it('a retired versioned address serving unparseable JSON still falls back to the unversioned copy', async () => {
    const fast = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return url.startsWith('/catalogues/')
        ? Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')) })
        : Promise.resolve({ ok: true, json: async () => ({ parsed: true }) });
    });
    vi.stubGlobal('fetch', fast);
    const cb = vi.fn();
    catalogueBackend.read!('en', 'common', cb);
    await vi.advanceTimersByTimeAsync(0);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(null, { parsed: true });
    expect(calls).toEqual([`${STALE}/en/common.json`, '/locales/en/common.json']);
  });

  it('a versioned read that never answers ends after ONE attempt-time limit, with no unversioned retry', async () => {
    vi.stubGlobal('fetch', stalled);
    const cb = vi.fn();
    catalogueBackend.read!('en', 'common', cb);
    // Exactly one attempt's worth of time: the read must be over, not halfway through a retry.
    await vi.advanceTimersByTimeAsync(8000);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(expect.any(Error), false);
    expect(calls).toEqual([`${STALE}/en/common.json`]);
  });

  it('a read the departing document stops mid-flight starts no unversioned retry and settles its callback once', async () => {
    vi.stubGlobal('fetch', stalled);
    const cb = vi.fn();
    catalogueBackend.read!('en', 'common', cb);
    // The non-persisted pagehide aborts the shipped document-lifetime signal mid-read.
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([`${STALE}/en/common.json`]);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(expect.any(Error), false);
  });
});
