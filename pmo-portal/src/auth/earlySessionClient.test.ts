import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

it('sends a session-bound read with the supplied session credential', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon');
  const fetchRead = vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchRead);
  const { createSessionReadClient } = await import('@/src/lib/supabase/client');
  const client = createSessionReadClient('session-credential');
  await client.from('projects').select('id');
  expect(fetchRead).toHaveBeenCalledTimes(1);
  const [, init] = fetchRead.mock.calls[0] as unknown as [unknown, RequestInit];
  expect(new Headers(init.headers).get('Authorization')).toBe('Bearer session-credential');
  const { sessionProjectReads } = await import('@/src/lib/repositories/projects');
  await sessionProjectReads.list(client, 'org-1');
  const [request, scopedInit] = fetchRead.mock.calls[1] as unknown as [RequestInfo | URL, RequestInit];
  expect(new URL(String(request)).searchParams.get('org_id')).toBe('eq.org-1');
  expect(new Headers(scopedInit.headers).get('Authorization')).toBe('Bearer session-credential');
});
