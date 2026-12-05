/* eslint-disable */
// @e2e-isolation: self-isolated — signs in and out as its own throwaway Project Manager and serves its own production builds on its own origin (#3186).
/**
 * AC-PWA-021 (#3027) — a release reaches a device that kept the old version.
 * Three REAL production builds (`vite build`, different build id and built-at) are served one at a time
 * from one origin by a static server that mimics the host (same cache headers, SPA fallback, no assets of
 * a retired build), so the browser holds a real worker and a real cache between steps:
 *   A  the version on the device;  B  the next release;  C  a release whose MIN_CLIENT_BUILT_AT is later than A.
 * Does not use the suite's own web server: independent of E2E_SERVER.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { test, expect, type Page } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';

const run = promisify(execFile);
const BUILD_FILE = /^\/(assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+|catalogues\/[0-9a-f]{12}\/[^/]+\/[^/]+\.json|index\.html)$/;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
};

type Release = { dir: string; sha: string; build: string; builtAt: string; minBuiltAt: string };
const releases: Record<'A' | 'B' | 'C', Release> = {} as never;
let root = '';
let server: http.Server;
let origin = '';
let current: Release;
const delayC = Number(process.env.OPUS_DELAY_C ?? 0);
const delayOne = Number(process.env.OPUS_DELAY_ONE ?? 0);
const delaySw = Number(process.env.OPUS_DELAY_SW ?? 0);
const delayFont = Number(process.env.OPUS_DELAY_FONT ?? 0);
let delayedOnce = false;
const hits: { t: number; path: string; rel: string; delay: number }[] = [];

/** The host: files from the published release, response headers as public/_headers, unknown paths fall to index.html. */
function startHost(): Promise<void> {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    let file = path.join(current.dir, path.normalize(pathname));
    if (!file.startsWith(current.dir)) { res.writeHead(403).end(); return; }
    const isFile = fs.existsSync(file) && fs.statSync(file).isFile();
    if (!isFile && /^\/(assets|catalogues|fonts|locales)\//.test(pathname)) { res.writeHead(404).end(); return; }
    if (!isFile) file = path.join(current.dir, 'index.html');
    const served = '/' + path.relative(current.dir, file).split(path.sep).join('/');
    const cache = /^\/(assets|catalogues)\//.test(served) ? 'public, max-age=31536000, immutable'
      : served === '/sw.js' ? 'no-cache, no-store, must-revalidate'
      : served === '/version.json' ? 'no-store' : 'no-cache';
    let delay = current === releases.C && delayC && /^\/assets\//.test(served) ? delayC : 0;
    if (current === releases.C && delaySw && served === '/sw.js') delay = delaySw;
    if (current === releases.C && delayFont && served.startsWith('/fonts/')) delay = delayFont;
    if (current === releases.C && delayOne && !delayedOnce && /^\/assets\//.test(served) && req.headers['sec-fetch-dest'] === 'empty') { delayedOnce = true; delay = delayOne; }
    hits.push({ t: Date.now(), path: served + ' ' + String(req.headers['sec-fetch-dest']), rel: current.sha, delay });
    setTimeout(() => {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache });
    if (!fs.existsSync(file)) { res.writeHead(410).end(); return; }
    fs.createReadStream(file).pipe(res);
    }, delay);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    origin = `http://localhost:${(server.address() as AddressInfo).port}`;
    resolve();
  }));
}

async function build(name: 'A' | 'B' | 'C', sha: string, minBuiltAt = ''): Promise<void> {
  const dir = path.join(root, name);
  await run('npx', ['vite', 'build', '--outDir', dir, '--emptyOutDir'], {
    cwd: process.cwd(), maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CF_PAGES_COMMIT_SHA: sha, MIN_CLIENT_BUILT_AT: minBuiltAt },
  });
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8'));
  releases[name] = { dir, sha, build: v.build, builtAt: v.builtAt, minBuiltAt: v.minBuiltAt };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(900_000);
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pmo-pwa-021-'));
  await build('A', 'aaaaaaa');
  await build('B', 'bbbbbbb');
  // C's floor: later than A's build, not later than C's own.
  await build('C', 'ccccccc', new Date(Date.parse(releases.A.builtAt) + 1).toISOString());
  current = releases.A;
  await startHost();
});

test.afterAll(async () => {
  await new Promise((resolve) => server?.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
});

const keptUrls = (page: Page) => page.evaluate(async () => {
  const out: { cache: string; path: string; origin: string }[] = [];
  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) { const u = new URL(request.url); out.push({ cache: name, path: u.pathname, origin: u.origin }); }
  }
  return out;
});
const running = (page: Page) => page.getByTestId('app-version').first();

/** Person signs in on release A, uses a screen, and the device keeps A; then reopens so the kept A runs the page. */
async function openAOnDevice(page: Page, pm: Awaited<ReturnType<typeof throwawayLike>>) {
  current = releases.A;
  await pm.signIn(page);
  await expect(running(page)).toContainText('aaaaaaa');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(async () => (await keptUrls(page)).some((k) => k.cache === `pmo-app-${releases.A.build}` && k.path === '/index.html'), { timeout: 30_000 }).toBe(true);
  await page.reload(); // second open: now the kept A controls the page
  await expect(page.getByRole('navigation', { name: /primary navigation/i })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('navigation', { name: /primary navigation/i }).getByRole('link', { name: /projects/i }).first().click();
  await expect(page).toHaveURL(/\/projects/);
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'the kept A controls the page').toBe(true);
  // The worker refreshes its kept page shell from the host 3 s after an open (REFRESH_DELAY_MS in public/sw.js):
  // let that settle while A is still published, so the person's next open is a release day, not a race.
  await page.waitForTimeout(5_000);
}

const nav = (page: Page) => page.getByRole('navigation', { name: /primary navigation/i });

/** A new person on a device: own context, own throwaway login. */
async function onDevice(browser: import('@playwright/test').Browser) {
  const context = await browser.newContext({ baseURL: origin });
  return { context, page: await context.newPage(), pm: await throwawayLike('pm@acme.test') };
}


const PROBE = () => {
  if ((window as any).__noChunkReload) sessionStorage.setItem('pmo_chunk_reloaded', '1');
  const log = (e: string) => { (window as any).__probe = (window as any).__probe || []; (window as any).__probe.push([Math.round(performance.now()), e]); try { localStorage.setItem('__probe' + Date.now() + Math.random(), JSON.stringify([location.pathname, Math.round(performance.now()), e])); } catch {} };
  log('start ctrl=' + !!navigator.serviceWorker.controller);
  addEventListener('load', () => log('load'));
  navigator.serviceWorker.addEventListener('controllerchange', () => log('controllerchange'));
  navigator.serviceWorker.getRegistration().then((reg) => {
    log('reg installing=' + !!reg?.installing + ' waiting=' + !!reg?.waiting);
    const watch = (w: ServiceWorker | null | undefined, n: string) => w?.addEventListener('statechange', () => log(n + ' state=' + w.state));
    watch(reg?.installing, 'early-installing');
    reg?.addEventListener('updatefound', () => { log('updatefound'); watch(reg.installing, 'installing'); });
  });
  const f = window.fetch;
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => { const u = String(input instanceof Request ? input.url : input); if (u.includes('version.json')) { log('version.json fetch'); return f(input, init).then((r) => { log('version.json done ' + r.status); return r; }); } return f(input, init); };
  new MutationObserver(() => { const n = document.querySelector('[data-testid="app-update-notice"]'); if (n && !(window as any).__noticeSeen) { (window as any).__noticeSeen = 1; log('notice ' + n.textContent); } }).observe(document, { subtree: true, childList: true });
};

for (let i = 0; i < Number(process.env.OPUS_REPEAT ?? 1); i++) test(`opus 3423 probe step 4b #${i}`, async ({ browser }) => {
  test.setTimeout(240_000);
  const { context, page, pm } = await onDevice(browser);
  try {
    await openAOnDevice(page, pm);
    if (process.env.OPUS_NO_CHUNK_RELOAD) await context.addInitScript(() => { (window as any).__noChunkReload = 1; });
    await context.addInitScript(PROBE);
    current = releases.C;
    const t0 = Date.now(); hits.length = 0; delayedOnce = false;
    await page.reload();
    let ok = true;
    try { await expect(running(page)).toContainText('ccccccc', { timeout: 40_000 }); } catch { ok = false; }
    const probe = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('__probe')).sort().map((k) => localStorage.getItem(k)));
    console.log('OPUS3423 ' + JSON.stringify({ i, ok, delayC, delayOne, delaySw, delayFont, noChunkReload: !!process.env.OPUS_NO_CHUNK_RELOAD, notice: await page.getByTestId('app-update-notice').textContent({ timeout: 3000 }).catch(() => null), version: await running(page).textContent({ timeout: 3000 }).catch(() => 'NO LABEL'), probe, hits: hits.map((h) => [h.t - t0, h.path.slice(0, 40), h.rel, h.delay]).filter((h) => !String(h[1]).startsWith('/locales') && (!String(h[1]).startsWith('/assets') || h[3])).slice(0, 30), assetHits: hits.filter((h) => h.path.startsWith('/assets')).map((h) => h.t - t0).reduce((a, b) => [Math.min(a[0], b), Math.max(a[1], b), a[2] + 1], [1e9, 0, 0]) }));
    expect(ok, 'moved to C').toBe(true);
  } finally { await context.close(); await pm.cleanup(); }
});
