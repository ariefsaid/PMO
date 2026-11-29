import { describe, it, expect, vi } from 'vitest';
import { apiTarget } from './sameOriginApi';

const UP = 'https://abcd.supabase.co';
const OWN = 'https://app.example.test';

describe('apiTarget', () => {
  it('is unchanged by default: same URL, same fetch, no pinned storage key', () => {
    for (const flag of [undefined, '', 'false', '1']) {
      const t = apiTarget(UP, flag, OWN);
      const f = vi.fn();
      expect(t.clientUrl).toBe(UP);
      expect(t.wrapFetch(f)).toBe(f);
      expect(t.storageKey).toBeUndefined();
    }
  });

  it('uses the page origin and keeps the session key of the real API host when on', () => {
    const t = apiTarget(UP, 'true', OWN);
    expect(t.clientUrl).toBe(OWN);
    expect(t.storageKey).toBe('sb-abcd-auth-token');
  });

  it('leaves rest and auth calls on the page origin', async () => {
    const base = vi.fn(async (_i: RequestInfo | URL, _init?: RequestInit) => new Response('[]'));
    const f = apiTarget(UP, 'true', OWN).wrapFetch(base);
    await f(`${OWN}/rest/v1/projects?select=id`, { method: 'GET' });
    await f(`${OWN}/auth/v1/token?grant_type=password`, { method: 'POST' });
    expect(base.mock.calls.map((c) => c[0])).toEqual([`${OWN}/rest/v1/projects?select=id`, `${OWN}/auth/v1/token?grant_type=password`]);
  });

  it('sends storage and edge-function calls straight to the real API', async () => {
    const base = vi.fn(async (_i: RequestInfo | URL, _init?: RequestInit) => new Response('{}'));
    const f = apiTarget(UP, 'true', OWN).wrapFetch(base);
    await f(`${OWN}/storage/v1/object/docs/a.pdf?x=1`, { method: 'POST' });
    await f(`${OWN}/functions/v1/agent-chat`, { method: 'POST' });
    expect(base.mock.calls.map((c) => c[0])).toEqual([`${UP}/storage/v1/object/docs/a.pdf?x=1`, `${UP}/functions/v1/agent-chat`]);
  });

  it('does not touch requests to other origins', async () => {
    const base = vi.fn(async (_i: RequestInfo | URL, _init?: RequestInit) => new Response('{}'));
    await apiTarget(UP, 'true', OWN).wrapFetch(base)('https://other.example.test/storage/v1/x');
    expect(base.mock.calls[0][0]).toBe('https://other.example.test/storage/v1/x');
  });
});
