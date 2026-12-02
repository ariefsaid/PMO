import { describe, expect, it } from 'vitest';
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
    for (const err of [{ code: '42501' }, { code: 'PGRST301' }, { status: 401 }, { status: 403 }]) {
      expect(retryUnlessRefused(0, err)).toBe(false);
    }
    const network = new TypeError('Failed to fetch');
    expect(retryUnlessRefused(0, network)).toBe(true);
    expect(retryUnlessRefused(1, network)).toBe(false);
    expect(queryClient.getDefaultOptions().queries?.retry).toBe(retryUnlessRefused);
  });
});
