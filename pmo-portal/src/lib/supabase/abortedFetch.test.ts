import { describe, it, expect, vi, afterEach } from 'vitest';
import { abortedAwareFetch } from './abortedFetch';

afterEach(() => vi.unstubAllGlobals());

describe('abortedAwareFetch (AC-S20)', () => {
  it('never calls the global fetch when the signal is already aborted', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    const controller = new AbortController();
    controller.abort();
    await expect(abortedAwareFetch('http://x/rest/v1/t', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('passes a live request through to the global fetch', async () => {
    const spy = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', spy);
    const init = { signal: new AbortController().signal };
    await abortedAwareFetch('http://x/rest/v1/t', init);
    expect(spy).toHaveBeenCalledWith('http://x/rest/v1/t', init);
  });
});
