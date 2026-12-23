// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// F4a: the entry code starts `shell_bootstrap` with the real client. Only the network is stubbed, so the stored
// session, the token refresh and the Authorization header are the library's own behaviour.
const URL_ = 'http://127.0.0.1:54321';
const KEY = 'sb-127-auth-token';
const A = '00000000-0000-0000-0000-0000000000a1';
const B = '00000000-0000-0000-0000-0000000000b2';

const jwt = (sub: string, tag: string) => `h.${btoa(JSON.stringify({ sub, tag }))}.s`;
const session = (sub: string, tag: string, expiresIn: number) => ({
  access_token: jwt(sub, tag), refresh_token: `r-${tag}`, token_type: 'bearer',
  expires_in: expiresIn, expires_at: Math.floor(Date.now() / 1000) + expiresIn,
  user: { id: sub, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let calls: { url: string; auth: string | null }[];
let bootStatus: number;
let bootProfileId: string;

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', URL_);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon');
  localStorage.clear();
  calls = [];
  bootStatus = 200;
  bootProfileId = A;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, auth: new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('Authorization') });
    if (url.includes('/auth/v1/token')) return json(session(A, 'fresh', 3600));
    if (url.includes('/rpc/shell_bootstrap')) return bootStatus === 200 ? json({ profile: { id: bootProfileId, org_id: 'o1' } }) : json({ message: 'boom' }, bootStatus);
    return json({});
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

const load = () => import('./shellBootstrap');
const rpcCalls = () => calls.filter((c) => c.url.includes('/rpc/shell_bootstrap'));

it('refuses an early result when the same user has a different access token', async () => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'old', 3600)));
  const m = await load();
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'new'))).toBeNull();
  expect(rpcCalls()).toHaveLength(1);
});

it('E01-REQ-03: with no stored session the entry code sends no read', async () => {
  const m = await load();
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'stored'))).toBeNull();
  expect(rpcCalls()).toHaveLength(0);
});

it('E01-REQ-02: one read of the same function, no parameter, with the stored access token', async () => {
  const stored = session(A, 'stored', 3600);
  localStorage.setItem(KEY, JSON.stringify(stored));
  const m = await load();
  m.startEarlyShellBootstrap();
  const boot = await m.earlyShellBootstrap(A, jwt(A, 'stored'));
  expect(boot?.profile?.id).toBe(A);
  expect(rpcCalls()).toHaveLength(1);
  expect(new URL(rpcCalls()[0].url).pathname).toBe('/rest/v1/rpc/shell_bootstrap');
  expect(rpcCalls()[0].auth).toBe(`Bearer ${stored.access_token}`);
});

it('E01-REQ-03: an expired stored token is refreshed before the read, and the read uses the fresh token', async () => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'old', -60)));
  const m = await load();
  m.startEarlyShellBootstrap();
  expect((await m.earlyShellBootstrap(A, jwt(A, 'fresh')))?.profile?.id).toBe(A);
  const refresh = calls.findIndex((c) => c.url.includes('/auth/v1/token'));
  const read = calls.findIndex((c) => c.url.includes('/rpc/shell_bootstrap'));
  expect(refresh).toBeGreaterThanOrEqual(0);
  expect(refresh).toBeLessThan(read);
  expect(calls[read].auth).toBe(`Bearer ${jwt(A, 'fresh')}`);
  expect(calls.slice(0, read).some((c) => c.url.includes('/rpc/'))).toBe(false);
});

it('E01-REQ-03: a failed early read gives no early result, so the caller reads again', async () => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'stored', 3600)));
  bootStatus = 500;
  const m = await load();
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'stored'))).toBeNull();
});

it('E01-REQ-03: the early result never serves another person', async () => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'stored', 3600)));
  const m = await load();
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(B, jwt(A, 'stored'))).toBeNull();
  // A profile that is not the session's user is discarded too.
  bootProfileId = B;
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'stored'))).toBeNull();
  // A dropped (spent) result is gone.
  bootProfileId = A;
  m.startEarlyShellBootstrap();
  m.dropEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'stored'))).toBeNull();
});


it('binds the RPC to the captured token even when the shared session changes', async () => {
  const captured = session(A, 'captured', 3600);
  localStorage.setItem(KEY, JSON.stringify(session(A, 'changed', 3600)));
  const m = await load();
  const { supabase } = await import('@/src/lib/supabase/client');
  vi.spyOn(supabase.auth, 'getSession').mockResolvedValueOnce({ data: { session: captured }, error: null } as never);
  m.startEarlyShellBootstrap();
  expect((await m.earlyShellBootstrap(A, captured.access_token))?.profile?.id).toBe(A);
  expect(rpcCalls()[0].auth).toBe(`Bearer ${captured.access_token}`);
});

it('rejects an old early result so the provider must read current permissions', async () => {
  const stored = session(A, 'stored', 3600);
  localStorage.setItem(KEY, JSON.stringify(stored));
  const m = await load();
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  m.startEarlyShellBootstrap();
  await vi.waitFor(() => expect(rpcCalls()).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 0));
  clock.mockReturnValue(now + 10_000);
  expect(await m.earlyShellBootstrap(A, stored.access_token)).toBeNull();
  clock.mockRestore();
});

const head = (token: string, body: unknown, startedAt = Date.now()) => {
  (window as { __earlySignIn?: unknown }).__earlySignIn = { token, startedAt, answer: Promise.resolve(body) };
};

it('uses the answer the page HTML asked for, once, when it is for the stored token', async () => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'stored', 3600)));
  head(jwt(A, 'stored'), { profile: { id: A, org_id: 'o1' } });
  const m = await load();
  m.startEarlyShellBootstrap();
  expect((await m.earlyShellBootstrap(A, jwt(A, 'stored')))?.profile?.id).toBe(A);
  expect(rpcCalls()).toHaveLength(0);
  expect((window as { __earlySignIn?: unknown }).__earlySignIn).toBeUndefined();
});

it.each([
  ['another token', () => head(jwt(A, 'other'), { profile: { id: A, org_id: 'o1' } })],
  ['a failed answer', () => head(jwt(A, 'stored'), null)],
])('reads again when the page HTML holds %s', async (_name, arrange) => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'stored', 3600)));
  arrange();
  const m = await load();
  m.startEarlyShellBootstrap();
  expect((await m.earlyShellBootstrap(A, jwt(A, 'stored')))?.profile?.id).toBe(A);
  expect(rpcCalls()).toHaveLength(1);
});

it('never serves the page HTML answer for another person or when it is old', async () => {
  localStorage.setItem(KEY, JSON.stringify(session(A, 'stored', 3600)));
  head(jwt(A, 'stored'), { profile: { id: B, org_id: 'o2' } });
  const m = await load();
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'stored'))).toBeNull();
  head(jwt(A, 'stored'), { profile: { id: A, org_id: 'o1' } }, Date.now() - 6_000);
  m.startEarlyShellBootstrap();
  expect(await m.earlyShellBootstrap(A, jwt(A, 'stored'))).toBeNull();
});
