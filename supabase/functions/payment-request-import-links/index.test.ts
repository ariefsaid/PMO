/**
 * payment-request-import-links — Deno unit tests (REQ-31, dead links).
 *
 * They call the shipped handler with a mocked network. They prove: only an active Admin of the organisation that holds the batch checks links;
 * https only; a host outside the list of the batch and a private address are never opened; each host is looked up once and the connection goes to
 * the address that was checked; without a name lookup nothing is checked; a redirect is not followed; five seconds at most; 200 addresses at most; every outcome is stored and the address is never changed.
 */
import { describe, it, afterAll, beforeEach } from '@std/testing/bdd';
import { assertEquals } from '@std/assert';
import { FakeTime } from '@std/testing/time';
import { handlePaymentRequestImportLinksRequest, setTestJwks } from './index.ts';
import {
  createJwtAuthority, installEdgeEnv, withFetchMock, supabaseRpc, jsonResponse, countResponse, createAuthedRequest, createTestJwksResolver, restCall,
  type FetchCall, type MockRoute,
} from '../_shared/testing/edgeTestKit.ts';

const BATCH = '11111111-1111-4111-8111-111111111111';
const env = installEdgeEnv();
const dns: Record<string, string[]> = {};
let asked: string[] = [];
const lookup = ((host: string, type: string) => {
  asked.push(host);
  const answers = (dns[host] ?? ['8.8.8.8']).filter((address) => address.includes(':') === (type === 'AAAA'));
  return answers.length ? Promise.resolve(answers) : Promise.reject(new Deno.errors.NotFound('no record'));
}) as typeof Deno.resolveDns;
const auth = await createJwtAuthority(env.SUPABASE_URL);
setTestJwks(createTestJwksResolver(auth));
afterAll(() => { env.restore(); });
beforeEach(() => { asked = []; for (const key of Object.keys(dns)) delete dns[key]; });

const one = (body: unknown) => jsonResponse(body, { headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
const table = (name: string, method: string, response: MockRoute['response']): MockRoute => ({ label: `${method} ${name}`, method, pathname: `/rest/v1/${name}`, response });

/** One request as the site got it: the address of the connection, the name that TLS checks, and the request itself. */
interface Opened { address: string; port: number; tlsName: string; method: string; url: URL; headers: Headers }

/** A site behind a raw connection. `answer` gives the response of each request; closing the connection ends a read that still waits. */
function fakeSite(opened: Opened[], answer: (request: Opened) => Response | Promise<Response>) {
  const real = { connect: Deno.connect, startTls: Deno.startTls };
  const bytes = (text: string) => new TextEncoder().encode(text);
  Deno.connect = ((to: { hostname: string; port: number }) => {
    let sent = ''; let tlsName = ''; let reply: Promise<Uint8Array> | undefined;
    const closed = Promise.withResolvers<never>();
    closed.promise.catch(() => {});
    const conn = {
      to, name: (name: string) => { tlsName = name; },
      write: (data: Uint8Array) => {
        sent += new TextDecoder().decode(data);
        if (sent.endsWith('\r\n\r\n')) {
          const [first, ...lines] = sent.trim().split('\r\n');
          const headers = new Headers(lines.map((line) => line.split(/: (.*)/).slice(0, 2) as [string, string]));
          const [method, path] = first.split(' ');
          const request = { address: to.hostname, port: to.port, tlsName, method, url: new URL(path, `https://${headers.get('host')}`), headers };
          opened.push(request);
          reply = (async () => { const res = await answer(request); return bytes(`HTTP/1.1 ${res.status} x\r\nlocation: ${res.headers.get('location')}\r\n\r\n`); })();
          reply.catch(() => {});
        }
        return Promise.resolve(data.length);
      },
      read: async (into: Uint8Array) => {
        const data = await Promise.race([reply!, closed.promise]);
        into.set(data); return data.length;
      },
      close: () => closed.reject(new Deno.errors.Interrupted('closed')),
    };
    return Promise.resolve(conn);
  }) as unknown as typeof Deno.connect;
  Deno.startTls = ((conn: { name: (name: string) => void }, options: { hostname: string }) => { conn.name(options.hostname); return Promise.resolve(conn); }) as unknown as typeof Deno.startTls;
  return () => { Object.assign(Deno, real); };
}

interface World {
  urls?: string[]; hosts?: string[]; remaining?: number;
  profile?: Record<string, unknown> | null; active?: boolean; batch?: boolean; updateFails?: boolean; readFails?: boolean;
  site?: (request: Opened) => Response | Promise<Response>;
  /** The name lookup of the runtime. Undefined stands for a runtime without one. */
  resolveDns?: unknown;
}

/** Runs the handler once. `opened` holds the addresses that were requested, `stored` the patch of each link id. */
async function check(world: World, body: unknown = { batch_id: BATCH }, sub: string | null = 'admin-1', token?: string) {
  const links = (world.urls ?? []).map((url, n) => ({ id: `link-${n}`, url }));
  const opened: Opened[] = [];
  const byFetch: FetchCall[] = [];
  const routes: MockRoute[] = [
    table('profiles', 'GET', () => world.profile === null
      ? jsonResponse({ code: 'PGRST116' }, { status: 406 }) : one({ org_id: 'org-1', role: 'Admin', status: 'active', ...world.profile })),
    supabaseRpc('actor_authorization_state', () => jsonResponse({ active: world.active ?? true })),
    table('payment_request_import_batches', 'GET', () => jsonResponse(world.batch === false ? [] : [{ allowed_hosts: world.hosts ?? ['files.example.com'] }])),
    table('payment_request_import_links', 'GET', () => world.readFails ? jsonResponse({ message: 'x' }, { status: 500 }) : jsonResponse(links)),
    table('payment_request_import_links', 'HEAD', () => countResponse(world.remaining ?? 0)),
    table('payment_request_import_links', 'PATCH', () => world.updateFails ? jsonResponse({ message: 'x' }, { status: 500 }) : new Response(null, { status: 204 })),
    { label: 'site', match: (call) => call.url.origin !== env.SUPABASE_URL, response: (call) => { byFetch.push(call); return new Response(null, { status: 200 }); } },
  ];
  return await withFetchMock(routes, async ({ calls }) => {
    Deno.resolveDns = ('resolveDns' in world ? world.resolveDns : lookup) as typeof Deno.resolveDns; // the kit puts its own lookup in place for the run and restores the real one after it
    const request = sub === null
      ? new Request('http://edge.test/links', { method: 'POST', body: JSON.stringify(body) })
      : createAuthedRequest('http://edge.test/links', body, token ?? await auth.mintJwt({ sub }));
    const restore = fakeSite(opened, world.site ?? (() => new Response(null, { status: 200 })));
    const res = await handlePaymentRequestImportLinksRequest(request).finally(restore);
    assertEquals(byFetch.length, 0); // fetch would look the name up again
    const stored: Record<string, Record<string, unknown>> = {};
    for (const call of restCall(calls, 'payment_request_import_links', 'PATCH')) {
      for (const id of (call.url.searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',')) stored[id] = call.bodyJson as Record<string, unknown>;
    }
    return { status: res.status, cors: res.headers.get('Access-Control-Allow-Origin'), body: await res.json(), opened, stored, calls };
  });
}
const outcome = (row: Record<string, unknown> | undefined) => row && [row.state, row.reason];

describe('payment-request-import-links: who may check', () => {
  it('refuses a caller with no token', async () => {
    const r = await check({ urls: ['https://files.example.com/a.pdf'] }, undefined, null);
    assertEquals([r.status, r.cors, r.opened.length], [401, '*', 0]);
  });
  it('checks the sign-in itself: a forged, an expired and a foreign token read nothing', async () => {
    const foreign = await createJwtAuthority(env.SUPABASE_URL);
    const tokens = { forged: await foreign.mintJwt({ sub: 'admin-1' }), expired: await auth.mintJwt({ sub: 'admin-1', expSeconds: -3600 }), audience: await auth.mintJwt({ sub: 'admin-1', aud: 'other' }), text: 'not-a-token' };
    for (const [name, token] of Object.entries(tokens)) {
      const r = await check({ urls: ['https://files.example.com/a.pdf'] }, undefined, 'admin-1', token);
      assertEquals([name, r.status, r.body.error, r.opened.length, r.calls.length], [name, 401, 'UNAUTHORIZED', 0, 0]);
    }
  });
  for (const role of ['Executive', 'Project Manager', 'Finance', 'Engineer']) {
    it(`refuses ${role}`, async () => {
      const r = await check({ urls: ['https://files.example.com/a.pdf'], profile: { role } });
      assertEquals([r.status, r.opened.length, Object.keys(r.stored).length], [403, 0, 0]);
    });
  }
  it('refuses an Admin whose membership is not active now', async () => {
    assertEquals((await check({ urls: ['https://files.example.com/a.pdf'], active: false })).status, 403);
    assertEquals((await check({ urls: ['https://files.example.com/a.pdf'], profile: { status: 'inactive' } })).status, 403);
    assertEquals((await check({ profile: null })).status, 403);
  });
  it('finds only a batch of the organisation of the caller', async () => {
    const r = await check({ urls: ['https://files.example.com/a.pdf'], batch: false });
    assertEquals([r.status, r.opened.length], [404, 0]);
    const ok = await check({ urls: ['https://files.example.com/a.pdf'] });
    assertEquals(restCall(ok.calls, 'payment_request_import_batches')[0].url.searchParams.get('org_id'), 'eq.org-1');
    assertEquals(restCall(ok.calls, 'payment_request_import_links').map((c) => c.url.searchParams.get('org_id')), ['eq.org-1', 'eq.org-1', 'eq.org-1']);
  });
  it('refuses a body without a batch id, and another method', async () => {
    for (const body of [{}, null, { batch_id: 'x' }, { batch_id: 5 }]) assertEquals((await check({}, body)).status, 400);
    assertEquals((await handlePaymentRequestImportLinksRequest(new Request('http://edge.test/links'))).status, 405);
  });
  it('answers the preflight of the browser', async () => {
    const res = await handlePaymentRequestImportLinksRequest(new Request('http://edge.test/links', { method: 'OPTIONS' }));
    const allowed = res.headers.get('Access-Control-Allow-Headers') ?? '';
    await res.body?.cancel();
    for (const h of ['authorization', 'x-client-info', 'apikey', 'content-type']) assertEquals(allowed.includes(h), true);
  });
});

describe('payment-request-import-links: what it opens', () => {
  it('stores a reachable address as reached, with a HEAD request that carries no key', async () => {
    const r = await check({ urls: ['https://files.example.com/a.pdf', 'https://FILES.example.com/b.pdf'] });
    assertEquals(r.body, { checked: 2, reached: 2, not_reached: 0, remaining: 0 });
    assertEquals(r.opened.map((c) => c.method), ['HEAD', 'HEAD']);
    assertEquals(r.opened.every((c) => !c.headers.has('authorization') && !c.headers.has('apikey')), true);
    assertEquals([outcome(r.stored['link-0']), outcome(r.stored['link-1'])], [['reached', null], ['reached', null]]);
    assertEquals(typeof r.stored['link-0'].checked_at, 'string');
    assertEquals('url' in r.stored['link-0'], false);
  });
  it('opens https only, on the standard port and without a password in the address', async () => {
    const urls = ['http://files.example.com/a', 'ftp://files.example.com/a', 'https://files.example.com:8443/a', 'https://u:p@files.example.com/a', 'not an address'];
    const r = await check({ urls });
    assertEquals(r.opened.length, 0);
    assertEquals(urls.map((_, n) => outcome(r.stored[`link-${n}`])), urls.map(() => ['not_reached', 'host_not_allowed']));
  });
  it('opens only a host that the Admin allowed for the batch, by its whole name', async () => {
    const urls = ['https://other.example.com/a', 'https://files.example.com.evil.test/a', 'https://sub.files.example.com/a', 'https://files.example.com@other.example.com/a'];
    const r = await check({ urls });
    assertEquals([r.opened.length, asked.length], [0, 0]);
    assertEquals(urls.map((_, n) => outcome(r.stored[`link-${n}`])), urls.map(() => ['not_reached', 'host_not_allowed']));
    assertEquals((await check({ urls: ['https://files.example.com/a'], hosts: [] })).opened.length, 0);
  });
  it('opens no private or local address, also when an allowed name leads to one', async () => {
    dns['inside.example.com'] = ['10.1.2.3'];
    const hosts = ['10.0.0.1', '127.0.0.1', '169.254.169.254', '192.168.1.1', 'localhost', 'inside.example.com', '[::1]'];
    const r = await check({ urls: hosts.map((h) => `https://${h}/a`), hosts });
    assertEquals(r.opened.length, 0);
    assertEquals(hosts.map((_, n) => outcome(r.stored[`link-${n}`])), hosts.map(() => ['not_reached', 'private_address']));
  });
  it('follows no redirect', async () => {
    const r = await check({ urls: ['https://files.example.com/a'], site: () => new Response(null, { status: 302, headers: { location: 'https://10.0.0.1/secret' } }) });
    assertEquals(r.opened.map((o) => o.address), ['8.8.8.8']);
    assertEquals(outcome(r.stored['link-0']), ['not_reached', 'status']);
  });
  it('looks each host up once and connects to the address that it checked', async () => {
    let times = 0;
    const r = await check({
      urls: ['https://files.example.com/a', 'https://files.example.com/b?c=1'],
      resolveDns: (_host: string, type: string) => { times += 1; return Promise.resolve(type === 'AAAA' ? [] : times <= 2 ? ['8.8.8.8'] : ['10.0.0.1']); },
    });
    assertEquals(times, 2);
    assertEquals(r.opened.map((o) => [o.address, o.port, o.tlsName, o.url.href]), [
      ['8.8.8.8', 443, 'files.example.com', 'https://files.example.com/a'], ['8.8.8.8', 443, 'files.example.com', 'https://files.example.com/b?c=1']]);
    assertEquals(r.body.reached, 2);
  });
  it('opens nothing when one of the addresses of a name is private, or when the name has none', async () => {
    dns['mixed.example.com'] = ['8.8.8.8', '10.0.0.1']; dns['mixed6.example.com'] = ['8.8.8.8', 'fd00::1']; dns['mapped.example.com'] = ['::ffff:10.0.0.1']; dns['none.example.com'] = [];
    const hosts = Object.keys(dns);
    const r = await check({ urls: hosts.map((h) => `https://${h}/a`), hosts });
    assertEquals(r.opened.length, 0);
    assertEquals(hosts.map((_, n) => outcome(r.stored[`link-${n}`])), hosts.map(() => ['not_reached', 'private_address']));
  });
  it('connects to a public IPv6 address and to a public address that the link names', async () => {
    dns['six.example.com'] = ['2001:4860:4860::8888'];
    const hosts = ['six.example.com', '8.8.4.4', '[2001:4860:4860::8844]'];
    const r = await check({ urls: hosts.map((h) => `https://${h}/a`), hosts });
    assertEquals(r.opened.map((o) => o.address).sort(), ['2001:4860:4860::8844', '2001:4860:4860::8888', '8.8.4.4']);
    assertEquals(asked, ['six.example.com', 'six.example.com']);
  });
  for (const [what, resolveDns] of [
    ['has no name lookup', undefined], ['does not support the name lookup', () => Promise.reject(new Deno.errors.NotSupported('x'))],
    ['does not permit the name lookup', () => Promise.reject(new Deno.errors.PermissionDenied('x'))], ['does not build the name lookup', () => { throw new TypeError('not implemented'); }],
  ] as const) {
    it(`refuses the check and stores nothing when the runtime ${what}`, async () => {
      const r = await check({ urls: ['https://files.example.com/a', 'https://files.example.com/b'], resolveDns });
      assertEquals([r.status, r.body.error, r.opened.length, Object.keys(r.stored).length], [503, 'NO_NAME_LOOKUP', 0, 0]);
    });
  }
  it('stores an error answer and a broken connection as not reached', async () => {
    const r = await check({
      urls: ['https://files.example.com/gone', 'https://files.example.com/broken', 'https://files.example.com/ok'],
      site: (c) => { if (c.url.pathname === '/broken') throw new TypeError('connection refused'); return new Response(null, { status: c.url.pathname === '/gone' ? 404 : 200 }); },
    });
    assertEquals([outcome(r.stored['link-0']), outcome(r.stored['link-1']), outcome(r.stored['link-2'])], [['not_reached', 'status'], ['not_reached', 'status'], ['reached', null]]);
    assertEquals(r.body, { checked: 3, reached: 1, not_reached: 2, remaining: 0 });
  });
  it('waits five seconds at most for a name lookup', async () => {
    const time = new FakeTime();
    try {
      let begun = false; let done = false;
      const run = check({ urls: ['https://files.example.com/a'], resolveDns: () => { begun = true; return new Promise(() => {}); } });
      void run.then(() => { done = true; });
      for (let k = 0; k < 200 && !begun; k++) await time.tickAsync(0);
      await time.tickAsync(4900);
      assertEquals([begun, done], [true, false]);
      await time.tickAsync(200);
      for (let k = 0; k < 200 && !done; k++) await time.tickAsync(0);
      const r = await run;
      assertEquals([outcome(r.stored['link-0']), r.opened.length], [['not_reached', 'timeout'], 0]);
    } finally { time.restore(); }
  });
  it('waits five seconds at most for one address', async () => {
    const time = new FakeTime();
    try {
      const run = check({ urls: ['https://files.example.com/slow'], site: () => { begun = true; return new Promise<Response>(() => {}); } });
      let begun = false;
      for (let k = 0; k < 200 && !begun; k++) await time.tickAsync(0);
      assertEquals(begun, true);
      let done = false; void run.then(() => { done = true; });
      await time.tickAsync(4900);
      assertEquals(done, false);
      await time.tickAsync(200);
      for (let k = 0; k < 200 && !done; k++) await time.tickAsync(0);
      const r = await run;
      assertEquals(outcome(r.stored['link-0']), ['not_reached', 'timeout']);
    } finally { time.restore(); }
  });
});

describe('payment-request-import-links: how much it takes', () => {
  it('asks for at most 200 waiting addresses of the batch and says how many remain', async () => {
    const r = await check({ urls: Array.from({ length: 200 }, (_, n) => `https://files.example.com/${n}`), remaining: 40 });
    const read = restCall(r.calls, 'payment_request_import_links', 'GET')[0].url.searchParams;
    assertEquals([read.get('limit'), read.get('state'), read.get('request.import_batch_id')], ['200', 'eq.pending', `eq.${BATCH}`]);
    assertEquals(r.body, { checked: 200, reached: 200, not_reached: 0, remaining: 40 });
    assertEquals(Object.keys(r.stored).length, 200);
  });
  it('has nothing to do when no address waits', async () => {
    const r = await check({ urls: [] });
    assertEquals([r.status, r.body, r.opened.length], [200, { checked: 0, reached: 0, not_reached: 0, remaining: 0 }, 0]);
  });
  it('says so when the links cannot be read or the outcome cannot be stored', async () => {
    assertEquals((await check({ readFails: true })).status, 500);
    assertEquals((await check({ urls: ['https://files.example.com/a'], updateFails: true })).status, 500);
  });
});
