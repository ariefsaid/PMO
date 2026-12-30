// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { queryClient, retryUnlessRefused } from './queryClient';
import {
  LIST_STALE_TIME,
  MONEY_STALE_TIME,
  SERVER_SESSION_QUERY_OPTIONS,
  SERVER_SESSION_STALE_TIME,
  SESSION_QUERY_OPTIONS,
  SESSION_STALE_TIME,
} from './queryPolicies';

describe('shared query freshness defaults', () => {
  it('keeps list reads fresh for 45 seconds and avoids focus refetch fan-out', () => {
    expect(queryClient.getDefaultOptions().queries).toMatchObject({
      staleTime: LIST_STALE_TIME,
      refetchOnWindowFocus: false,
    });
  });

  it('does not send a read that timed out a second time, but still retries a dropped connection once', () => {
    expect(retryUnlessRefused(0, new DOMException('The request timed out', 'TimeoutError'))).toBe(false);
    expect(retryUnlessRefused(0, { message: 'TimeoutError: The request timed out' })).toBe(false);
    expect(retryUnlessRefused(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(retryUnlessRefused(1, new TypeError('Failed to fetch'))).toBe(false);
  });

  it('defines separate freshness windows for session settings and money figures', () => {
    expect(SESSION_STALE_TIME).toBe(Infinity);
    expect(SESSION_QUERY_OPTIONS).toMatchObject({ staleTime: Infinity, gcTime: Infinity });
    expect(MONEY_STALE_TIME).toBe(10_000);
  });

  it('bounds server-arbitrated session facts and revalidates them without a per-component fetch', () => {
    expect(SERVER_SESSION_STALE_TIME).toBe(5 * 60_000);
    expect(SERVER_SESSION_QUERY_OPTIONS).toMatchObject({
      staleTime: SERVER_SESSION_STALE_TIME,
      gcTime: Infinity,
      refetchOnWindowFocus: true,
      refetchInterval: SERVER_SESSION_STALE_TIME,
    });
  });
});

describe('retry policy', () => {
  it('never retries a refused read, retries other failures once', () => {
    for (const err of [{ code: '42501' }, { code: 'PGRST301' }, { code: 'P0002' }, { status: 401 }, { status: 403 }]) {
      expect(retryUnlessRefused(0, err)).toBe(false);
    }
    const network = new TypeError('Failed to fetch');
    expect(retryUnlessRefused(0, network)).toBe(true);
    expect(retryUnlessRefused(1, network)).toBe(false);
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(retryUnlessRefused);
  });
});

// #3733: a read the database refused is an answer. A page whose parts each ask for the same record sent it once per part.
describe('a refused read is asked once', () => {
  const refused = { code: 'PGRST116', message: 'no rows' };
  const askThreeParts = async (read: () => Promise<unknown>, key: string[]) => {
    for (let part = 0; part < 3; part += 1) {
      const observer = new QueryObserver(queryClient, { queryKey: key, queryFn: read });
      const stop = observer.subscribe(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 20));
      stop();
    }
  };
  afterEach(() => { queryClient.clear(); });

  it('does not send the same refused read again for a part that opens later', async () => {
    const read = vi.fn(async () => { throw refused; });
    await askThreeParts(read, ['refused-once']);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('asks again after a click, such as the Retry button', async () => {
    const read = vi.fn(async () => { throw refused; });
    await askThreeParts(read, ['refused-retry']);
    document.dispatchEvent(new Event('click'));
    await askThreeParts(read, ['refused-retry']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('asks again after a save of this person succeeded', async () => {
    const read = vi.fn(async () => { throw refused; });
    await askThreeParts(read, ['refused-save']);
    await queryClient.getMutationCache().build(queryClient, { mutationFn: async () => 'saved' }).execute(undefined);
    await askThreeParts(read, ['refused-save']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('asks again after the account changed and the cache was emptied', async () => {
    const read = vi.fn(async () => { throw refused; });
    await askThreeParts(read, ['refused-account']);
    queryClient.clear();
    await askThreeParts(read, ['refused-account']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('still retries a lost connection once', async () => {
    const read = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const stop = new QueryObserver(queryClient, { queryKey: ['lost-connection'], queryFn: read }).subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    stop();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('asks again for an expired sign-in, which a new token answers', async () => {
    const read = vi.fn(async () => { throw { code: 'PGRST301' }; });
    await askThreeParts(read, ['expired-token']);
    expect(read).toHaveBeenCalledTimes(3);
  });
});
