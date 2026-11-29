import { describe, it, expect, vi } from 'vitest';
import { handleProxy, resolveUpstream, ALLOWED_PREFIXES } from './proxy';
import { onRequest as restRoute } from '../rest/v1/[[path]]';
import { onRequest as authRoute } from '../auth/v1/[[path]]';

const ENV = { API_UPSTREAM_ORIGIN: 'https://api.example.test' };
const ok = (body = '[]', init: ResponseInit = {}) => new Response(body, { status: 200, ...init });

function run(url: string, init: RequestInit = {}, env: { API_UPSTREAM_ORIGIN?: string } = ENV, upstream = ok()) {
  const fetchImpl = vi.fn(async () => upstream) as unknown as typeof fetch;
  return handleProxy(new Request(url, init), env, fetchImpl).then((res) => ({ res, fetchImpl: fetchImpl as unknown as ReturnType<typeof vi.fn> }));
}

describe('same-origin data API proxy', () => {
  it('forwards method, path, query and body to the fixed upstream', async () => {
    const { res, fetchImpl } = await run('https://app.test/rest/v1/projects?select=id,name&status=eq.Ongoing', {
      method: 'POST', body: '{"name":"x"}', headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    });
    expect(res.status).toBe(200);
    const [target, init] = fetchImpl.mock.calls[0];
    expect(target).toBe('https://api.example.test/rest/v1/projects?select=id,name&status=eq.Ongoing');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    expect((init.headers as Headers).get('prefer')).toBe('return=minimal');
  });

  it('passes the token and api key through untouched and drops cookies and unknown headers', async () => {
    const { fetchImpl } = await run('https://app.test/rest/v1/projects', {
      headers: { authorization: 'Bearer user-jwt', apikey: 'anon', cookie: 'session=1', 'x-evil': '1', host: 'evil.test' },
    });
    const h = fetchImpl.mock.calls[0][1].headers as Headers;
    expect(h.get('authorization')).toBe('Bearer user-jwt');
    expect(h.get('apikey')).toBe('anon');
    expect(h.get('cookie')).toBeNull();
    expect(h.get('x-evil')).toBeNull();
    expect(h.get('host')).toBeNull();
  });

  it('forwards the client address so the upstream can rate-limit per person', async () => {
    const { fetchImpl } = await run('https://app.test/auth/v1/token?grant_type=password', {
      method: 'POST', body: '{}', headers: { 'cf-connecting-ip': '203.0.113.9' },
    });
    expect((fetchImpl.mock.calls[0][1].headers as Headers).get('x-forwarded-for')).toBe('203.0.113.9');
  });

  it('never caches: no-store on the answer, validators and upstream cache headers removed, edge cache bypassed', async () => {
    const { res, fetchImpl } = await run('https://app.test/rest/v1/projects', {}, ENV,
      ok('[]', { headers: { 'cache-control': 'public, max-age=3600', etag: '"a"', expires: 'Wed, 01 Jan 2031 00:00:00 GMT', 'last-modified': 'x' } }));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('etag')).toBeNull();
    expect(res.headers.get('expires')).toBeNull();
    expect(res.headers.get('last-modified')).toBeNull();
    expect(res.headers.get('vary')).toMatch(/Authorization/u);
    expect(fetchImpl.mock.calls[0][1].cf).toEqual({ cacheTtl: 0, cacheEverything: false });
  });

  it('answers sign-in with no-store as well', async () => {
    const { res } = await run('https://app.test/auth/v1/token?grant_type=password', { method: 'POST', body: '{}' }, ENV,
      ok('{"access_token":"t"}', { headers: { 'content-type': 'application/json' } }));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ access_token: 't' });
  });

  it('refuses any path outside /rest/v1 and /auth/v1 without calling the upstream', async () => {
    for (const p of ['/storage/v1/object/x', '/functions/v1/agent-chat', '/realtime/v1/websocket', '/rest/v1', '/admin', '/rest/v2/x']) {
      const { res, fetchImpl } = await run(`https://app.test${p}`);
      expect(res.status, p).toBe(404);
      expect(fetchImpl, p).not.toHaveBeenCalled();
    }
  });

  it('cannot be steered to another host or out of the allowed prefixes', async () => {
    for (const p of ['/rest/v1/../../storage/v1/x', '/rest/v1/%2e%2e/%2e%2e/storage/v1/x', '//evil.test/rest/v1/x', '/rest/v1/..%2fstorage']) {
      const { res, fetchImpl } = await run(`https://app.test${p}`);
      if (fetchImpl.mock.calls.length) {
        const target = new URL(fetchImpl.mock.calls[0][0]);
        expect(target.origin, p).toBe('https://api.example.test');
        expect(ALLOWED_PREFIXES.some((x) => target.pathname.startsWith(x)), p).toBe(true);
      } else {
        expect([400, 404], p).toContain(res.status);
      }
    }
  });

  it('ignores a host or upstream hint from the caller: the upstream is the binding only', async () => {
    const { fetchImpl } = await run('https://app.test/rest/v1/projects?upstream=https://evil.test', { headers: { host: 'evil.test', 'x-forwarded-host': 'evil.test' } });
    expect(new URL(fetchImpl.mock.calls[0][0]).origin).toBe('https://api.example.test');
  });

  it('is off (503, no upstream call) when the binding is missing or unsafe', async () => {
    for (const bad of [undefined, '', 'not a url', 'http://api.example.test', 'https://user:pw@api.example.test', 'ftp://x.test']) {
      const { res, fetchImpl } = await run('https://app.test/rest/v1/projects', {}, { API_UPSTREAM_ORIGIN: bad });
      expect(res.status, String(bad)).toBe(503);
      expect(fetchImpl).not.toHaveBeenCalled();
    }
    expect(resolveUpstream({ API_UPSTREAM_ORIGIN: 'http://127.0.0.1:54321' })?.origin).toBe('http://127.0.0.1:54321');
  });

  it('refuses methods the data API does not use', async () => {
    for (const method of ['PROPFIND', 'OPTIONS']) {
      const { res, fetchImpl } = await run('https://app.test/rest/v1/projects', { method });
      expect(res.status, method).toBe(405);
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it('passes upstream errors through: status, body and content type', async () => {
    const { res } = await run('https://app.test/rest/v1/projects', {}, ENV,
      new Response('{"code":"42501","message":"permission denied"}', { status: 403, headers: { 'content-type': 'application/json' } }));
    expect(res.status).toBe(403);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({ code: '42501', message: 'permission denied' });
  });

  it('does not follow or rewrite an upstream redirect (OAuth start)', async () => {
    const { res } = await run('https://app.test/auth/v1/authorize?provider=x', {}, ENV,
      new Response(null, { status: 302, headers: { location: 'https://idp.example.test/login' } }));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://idp.example.test/login');
  });

  it('strips hop-by-hop headers, cookies and CORS headers from the answer', async () => {
    const { res } = await run('https://app.test/rest/v1/projects', {}, ENV,
      ok('[]', { headers: { connection: 'close', 'keep-alive': 'timeout=5', 'proxy-authenticate': 'x', te: 'trailers', upgrade: 'h2c', 'set-cookie': 'a=b', 'access-control-allow-origin': '*', 'content-range': '0-0/5' } }));
    for (const h of ['connection', 'keep-alive', 'proxy-authenticate', 'te', 'upgrade', 'set-cookie', 'access-control-allow-origin']) {
      expect(res.headers.get(h), h).toBeNull();
    }
    expect(res.headers.get('content-range')).toBe('0-0/5');
  });

  it('turns a network failure into a 502 with no upstream detail', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('connect ECONNREFUSED 10.0.0.1:443'); }) as unknown as typeof fetch;
    const res = await handleProxy(new Request('https://app.test/rest/v1/projects'), ENV, fetchImpl);
    expect(res.status).toBe(502);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).not.toMatch(/10\.0\.0\.1|ECONNREFUSED/u);
  });

  it('both Pages routes use the shared handler', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    for (const route of [restRoute, authRoute]) {
      const res = await route({ request: new Request('https://app.test/rest/v1/x'), env: ENV });
      expect(res.status).toBe(200);
    }
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
