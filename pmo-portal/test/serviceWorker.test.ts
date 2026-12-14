import { describe, it, expect, vi, afterEach } from 'vitest';
import { bootWorker, FakeCacheStorage, html, js, ORIGIN, type Net } from './support/swHarness';
import { isHashedBuildFile } from '@/src/lib/build/appFileCache';

const FILES = ['/assets/index-AAAAAAAA.js', '/assets/index-BBBBBBBB.css', '/catalogues/0123456789ab/en/common.json'];
const API = 'https://project.supabase.example.test';

function net(responder?: Net['respond']): Net {
  return { calls: [], respond: responder ?? ((url) => (url.endsWith('.js') || url.includes('/assets/') ? js(url) : html())) };
}

afterEach(() => { vi.useRealTimers(); });

describe('installed app files (#3027)', () => {
  it('AC-PWA-004: install keeps exactly the build\'s listed files and the shell, and does not switch the running page', async () => {
    const n = net();
    const sw = bootWorker({ files: FILES, buildId: 'build1', net: n });
    const install = await sw.dispatch('install');
    await install.wait();
    expect([...sw.cacheStorage.caches.keys()]).toEqual(['pmo-app-build1']);
    expect(sw.cacheStorage.allKeptPaths().sort()).toEqual([...FILES, '/index.html'].sort());
    expect(sw.flags.skipWaiting).toBe(0); // a new release waits for the page's say-so
  });

  it('AC-PWA-010: the page can switch the waiting release on (SKIP_WAITING) and nothing else does', async () => {
    const sw = bootWorker({ files: FILES, buildId: 'b', net: net() });
    await sw.dispatch('message', { data: { type: 'SOMETHING_ELSE' } });
    expect(sw.flags.skipWaiting).toBe(0);
    await sw.dispatch('message', { data: { type: 'SKIP_WAITING' } });
    expect(sw.flags.skipWaiting).toBe(1);
  });

  it('AC-PWA-011: activating a release removes the older release\'s files and leaves foreign caches alone', async () => {
    const storage = new FakeCacheStorage();
    await storage.open('pmo-app-old');
    await storage.open('someone-elses-cache');
    const sw = bootWorker({ files: FILES, buildId: 'new', net: net(), caches: storage });
    await (await sw.dispatch('activate')).wait();
    expect(await storage.keys()).toEqual(['someone-elses-cache']);
    expect(sw.flags.claimed).toBe(1);
  });

  it('AC-PWA-007: a request to the data API origin is never touched or stored', async () => {
    const n = net();
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    const before = sw.cacheStorage.allKeptPaths().length;
    for (const url of [`${API}/rest/v1/projects?select=*`, `${API}/functions/v1/agent`, `${API}/auth/v1/token?grant_type=password`, 'https://api.posthog.example.test/e/']) {
      const ev = await sw.fetchEvent(url);
      expect(ev.responded, url).toBeUndefined();
    }
    // even a data-origin address shaped like a build file, or a navigation, is not handled
    expect((await sw.fetchEvent(`${API}/assets/index-AAAAAAAA.js`)).responded).toBeUndefined();
    expect((await sw.fetchEvent(`${API}/storage/v1/object/x`, { mode: 'navigate' })).responded).toBeUndefined();
    // a same-origin write, and a same-origin read of something that is not a build file, are not handled either
    expect((await sw.fetchEvent('/assets/index-AAAAAAAA.js', { method: 'POST' })).responded).toBeUndefined();
    expect((await sw.fetchEvent('/rest/v1/projects')).responded).toBeUndefined();
    expect((await sw.fetchEvent('/version.json')).responded).toBeUndefined();
    expect((await sw.fetchEvent('/sw.js')).responded).toBeUndefined();
    expect((await sw.fetchEvent('/locales/en/common.json')).responded).toBeUndefined();
    expect(sw.cacheStorage.allKeptPaths().length).toBe(before);
    expect(n.calls.some((c) => c.includes(API))).toBe(false); // the worker did not fetch for them
  });

  it('AC-PWA-008: a kept build file is served from the device with no network request', async () => {
    const n = net();
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    n.calls.length = 0;
    const ev = await sw.fetchEvent('/assets/index-AAAAAAAA.js');
    const res = await ev.responded!;
    expect(res.status).toBe(200);
    expect(n.calls).toEqual([]);
  });

  it('AC-PWA-008: a build file opened for the first time is kept for the next open; a failed answer is not', async () => {
    const n = net((url) => (url.includes('Missing') ? new Response('nope', { status: 404 }) : js(url)));
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    const ok = await sw.fetchEvent('/assets/Projects-CCCCCCCC.js');
    await ok.responded;
    await ok.wait();
    expect(sw.cacheStorage.allKeptPaths()).toContain('/assets/Projects-CCCCCCCC.js');
    const bad = await sw.fetchEvent('/assets/Missing-DDDDDDDD.js');
    expect((await bad.responded!).status).toBe(404);
    await bad.wait();
    expect(sw.cacheStorage.allKeptPaths()).not.toContain('/assets/Missing-DDDDDDDD.js');
  });

  it('AC-PWA-009: the kept shell is served at once, and the network answer refreshes it for the next open', async () => {
    let body = '<html>old</html>';
    const n = net((url) => (url.includes('/assets/') || url.includes('/catalogues/') ? js(url) : html(body)));
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    body = '<html>new release</html>';
    const open = await sw.fetchEvent('/projects', { mode: 'navigate' });
    expect(await (await open.responded!).text()).toContain('old'); // no wait for the network
    await open.wait();
    const next = await sw.fetchEvent('/projects', { mode: 'navigate' });
    expect(await (await next.responded!).text()).toContain('new release');
  });

  it('AC-PWA-009: a shell fetched through a redirect (the host sends /index.html on to /) is kept as a plain answer', async () => {
    // A browser refuses a redirected answer to a page open: production showed an error page on the first open after
    // every install (14 Dec 2026), because the host answers /index.html with a 308 to /.
    const n = net((url) => {
      if (url.includes('/assets/') || url.includes('/catalogues/')) return js(url);
      const res = html('<html>shell</html>');
      Object.defineProperty(res, 'redirected', { value: true });
      return res;
    });
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    const open = await sw.fetchEvent('/projects', { mode: 'navigate' });
    const res = await open.responded!;
    expect(res.redirected).toBe(false);
    expect(await res.text()).toContain('shell');
  });

  it('AC-PWA-009: a slow or absent network never delays or breaks the kept shell', async () => {
    const n = net((url) => (url.includes('/assets/') || url.includes('/catalogues/') ? js(url) : html('<html>kept</html>')));
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    n.respond = () => new Promise<Response>(() => {}); // hangs forever
    const slow = await sw.fetchEvent('/', { mode: 'navigate' });
    expect(await (await slow.responded!).text()).toContain('kept');
    n.respond = () => Promise.reject(new TypeError('offline'));
    const down = await sw.fetchEvent('/', { mode: 'navigate' });
    expect(await (await down.responded!).text()).toContain('kept');
  });

  it('AC-PWA-009: with nothing kept and no network the answer is the network\'s own failure (no invented page)', async () => {
    const n = net(() => Promise.reject(new TypeError('offline')));
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    const ev = await sw.fetchEvent('/', { mode: 'navigate' });
    await expect(ev.responded!).rejects.toThrow('offline');
  });

  it('AC-PWA-009: a navigation that is not the shell (an error page, a redirect) never replaces the kept shell', async () => {
    const n = net((url) => (url.includes('/assets/') || url.includes('/catalogues/') ? js(url) : html('<html>shell</html>')));
    const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
    await (await sw.dispatch('install')).wait();
    n.respond = () => new Response('server error', { status: 500, headers: { 'content-type': 'text/html' } });
    const ev = await sw.fetchEvent('/', { mode: 'navigate' });
    await ev.responded;
    await ev.wait();
    expect(await (await sw.cacheStorage.caches.get('pmo-app-b')!.match('/index.html'))!.text()).toContain('shell');
  });

  it('AC-PWA-012: unstamped worker (dev server) keeps and handles nothing', async () => {
    const n = net();
    const sw = bootWorker({ files: [], buildId: 'dev', net: n });
    await (await sw.dispatch('install')).wait();
    expect(sw.cacheStorage.allKeptPaths()).toEqual([]);
    expect((await sw.fetchEvent('/', { mode: 'navigate' })).responded).toBeUndefined();
    expect((await sw.fetchEvent('/assets/index-AAAAAAAA.js')).responded).toBeUndefined();
  });

  it('AC-PWA-013: the worker and the build agree on what a content-hashed file is', async () => {
    const samples = ['/assets/index-BQo-AAlk.js', '/assets/x-ABCDEFGH.css', '/assets/Projects-1234abcd.js.map', '/sw.js', '/version.json', '/fonts/inter.woff2',
      '/assets/plain.js', '/catalogues/0123456789ab/en/common.json', '/catalogues/zz/en/common.json', '/locales/en/common.json', '/rest/v1/projects'];
    for (const path of samples) {
      const n = net();
      const sw = bootWorker({ files: FILES, buildId: 'b', net: n });
      const handled = (await sw.fetchEvent(path)).responded !== undefined;
      expect(handled, path).toBe(isHashedBuildFile(path));
    }
    expect(ORIGIN).toContain('https');
  });
});
