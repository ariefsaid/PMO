// @e2e-isolation: self-isolated — signs in and out as its own throwaway Project Manager and serves its own production builds on its own origin (#3186).
/**
 * AC-PWA-021 (#3027) — a release reaches a device that kept the old version.
 * Three REAL production builds (`vite build`, different build id and built-at) are served one at a time
 * from one origin by a static server that mimics the host (same cache headers, SPA fallback, /index.html
 * sent on to / with a 308, no assets of a retired build), so the browser holds a real worker and a real cache between steps:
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
import { test, expect, type Page, type TestInfo } from '@playwright/test';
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

/** The host: files from the published release, response headers as public/_headers, unknown paths fall to index.html. */
function startHost(): Promise<void> {
  server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    // The host sends /index.html on to / (a 308), so the worker keeps a redirected answer, as on production.
    if (pathname === '/index.html') { res.writeHead(308, { Location: '/' }).end(); return; }
    let file = path.join(current.dir, path.normalize(pathname));
    if (!file.startsWith(current.dir)) { res.writeHead(403).end(); return; }
    const isFile = fs.existsSync(file) && fs.statSync(file).isFile();
    if (!isFile && /^\/(assets|catalogues|fonts|locales)\//.test(pathname)) { res.writeHead(404).end(); return; }
    if (!isFile) file = path.join(current.dir, 'index.html');
    const served = '/' + path.relative(current.dir, file).split(path.sep).join('/');
    const cache = /^\/(assets|catalogues)\//.test(served) ? 'public, max-age=31536000, immutable'
      : served === '/sw.js' ? 'no-cache, no-store, must-revalidate'
      : served === '/version.json' ? 'no-store' : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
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

// #3423: this journey has failed rarely and without a proven cause, so a failure keeps its own evidence.
const TAP_RECORD = 'pwa-021-worker-at-tap';

/** 'arm' notes the worker state at the next tap, in sessionStorage because the tap reloads the page. 'read' returns that note and the state now. */
const workerRecord = (page: Page, mode: 'arm' | 'read') => page.evaluate(async ({ key, arm }) => {
  const reg = await navigator.serviceWorker.getRegistration();
  const states = () => ({
    at: new Date().toISOString(),
    installing: reg?.installing?.state ?? null,
    waiting: reg?.waiting?.state ?? null,
    active: reg?.active?.state ?? null,
  });
  if (arm) {
    document.addEventListener('click', () => sessionStorage.setItem(key, JSON.stringify(states())), { capture: true, once: true });
    return null;
  }
  return { atTap: JSON.parse(sessionStorage.getItem(key) ?? 'null'), atEnd: states() };
}, { key: TAP_RECORD, arm: mode === 'arm' });

/** Attaches the worker record to a failing step. A page that cannot answer must not hide the step's own error. */
async function attachWorkerRecord(page: Page, testInfo: TestInfo): Promise<void> {
  const record = await workerRecord(page, 'read').catch((err: unknown) => ({ unreadable: String(err) }));
  await testInfo.attach('service-worker-state.json', { body: JSON.stringify(record, null, 2), contentType: 'application/json' });
}

// The next run clears Playwright's output folder, so a failed step's trace, video and screenshot are copied out of it.
// Playwright writes the trace after every hook; a failure ends this worker process, and its exit is the first moment the trace exists.
// eslint-disable-next-line no-empty-pattern
test.afterEach(({}, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const kept = path.join(os.homedir(), 'kept-traces', `pwa021-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  process.once('exit', () => fs.cpSync(testInfo.outputDir, kept, { recursive: true }));
  console.log(`[AC-PWA-021] failure evidence is kept in ${kept}`);
});

const nav = (page: Page) => page.getByRole('navigation', { name: /primary navigation/i });

/** A new person on a device: own context, own throwaway login. */
async function onDevice(browser: import('@playwright/test').Browser) {
  const context = await browser.newContext({ baseURL: origin });
  return { context, page: await context.newPage(), pm: await throwawayLike('pm@acme.test') };
}

test('AC-PWA-021 step 2: after B is published, one reopen tells the person a new version is ready', async ({ browser }, testInfo) => {
  // #3027 follow-up: the update notice is imported statically (index.tsx), so it ships inside A's
  // precached entry chunk. A kept old build can still render the notice after B is published — the
  // former lazy chunk (AppUpdateNotice-*.js) was never precached and the host 404'd it, so the first
  // reopen stayed silent while B waited installed.
  test.setTimeout(180_000);
  const { context, page, pm } = await onDevice(browser);
  try {
    await openAOnDevice(page, pm);
    current = releases.B;
    await page.reload();
    await expect(nav(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('app-update-notice')).toContainText(/new version is ready/i, { timeout: 20_000 });
  } catch (err) { await attachWorkerRecord(page, testInfo); throw err;
  } finally { await context.close(); await pm.cleanup(); }
});

test('AC-PWA-021 step 2-3: a device holding A reaches B on the second open, or at once when the app is closed and reopened; nothing of A is left, no data kept', async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const { context, page: first, pm } = await onDevice(browser);
  let page = first;
  try {
    // 1. Build A is on the device.
    await openAOnDevice(page, pm);
    expect(releases.A.build).not.toBe(releases.B.build);
    expect((await keptUrls(page)).map((k) => k.cache)).toContain(`pmo-app-${releases.A.build}`);

    // 2. B is published. First reopen: the kept A is shown at once (kept-first); B installs in the background.
    current = releases.B;
    await page.reload();
    await expect(nav(page)).toBeVisible({ timeout: 20_000 });
    await expect(running(page)).toContainText('aaaaaaa');
    // The worker refreshes its kept shell 3 s after the open, and B installs and waits.
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).length), { timeout: 30_000 }).toBe(2);
    await page.waitForTimeout(4_000);
    // Second open: the page now runs B (a B-only change is visible: its build label).
    await page.reload();
    await expect(nav(page)).toBeVisible({ timeout: 20_000 });
    await expect(running(page)).toContainText('bbbbbbb', { timeout: 20_000 });
    // The label's hover title is the build's own start time: B's was after A was finished.
    const builtAtShown = await page.evaluate(() => (document.querySelector('[data-testid="app-version"]') as HTMLElement).title);
    expect(Date.parse(builtAtShown), 'built-at shown is B\'s').toBeGreaterThan(Date.parse(releases.A.builtAt));

    // #3274: the page already IS B while B's worker still waits behind A's: that is no update, so no notice.
    expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting)), 'B waits behind A').toBe(true);
    await page.waitForTimeout(2_500); // the page asks the waiting worker which build it is, then decides
    await expect(page.getByTestId('app-update-notice')).toHaveCount(0);

    // The person closes the app and opens it again: B's worker takes over, A's files are deleted.
    await page.close();
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    page = await context.newPage();
    const responses: { url: string; fromWorker: boolean }[] = [];
    page.on('response', (r) => responses.push({ url: r.url(), fromWorker: r.fromServiceWorker() }));
    await page.goto('/');
    await expect(nav(page)).toBeVisible({ timeout: 20_000 });
    await expect(running(page)).toContainText('bbbbbbb');
    await expect(running(page)).not.toContainText('aaaaaaa');

    // 3. Nothing from A is left; only B's build files; no data kept; the data API is not answered by the device.
    await expect.poll(async () => [...new Set((await keptUrls(page)).map((k) => k.cache))], { timeout: 20_000 }).toEqual([`pmo-app-${releases.B.build}`]);
    const kept = await keptUrls(page);
    expect(kept.length).toBeGreaterThan(5);
    for (const k of kept) { expect(k.origin, k.path).toBe(origin); expect(k.path).toMatch(BUILD_FILE); }
    const api = responses.filter((r) => /\/(rest|auth|functions)\/v1\//.test(r.url));
    expect(api.length, 'the data API was called').toBeGreaterThan(0);
    expect(api.filter((a) => a.fromWorker), 'no data answer came from the device').toEqual([]);
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(`${origin}/sw.js`);
  } catch (err) { await attachWorkerRecord(page, testInfo); throw err;
  } finally { await context.close(); await pm.cleanup(); }
});

test('AC-PWA-021 step 4a: an open tab on A, once C raises the minimum, ends up on C (by notice or by itself) with nothing cleared', async ({ browser }, testInfo) => {
  test.setTimeout(300_000);
  const { context, page, pm } = await onDevice(browser);
  try {
    await openAOnDevice(page, pm);
    current = releases.C;
    expect(Date.parse(releases.C.minBuiltAt)).toBeGreaterThan(Date.parse(releases.A.builtAt));
    // The tab stays open. Checks are spaced one minute apart: the person comes back to the tab after that.
    await page.waitForTimeout(61_000);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    // Either the notice says the update is required and the person taps it, or the tab moves by itself.
    const notice = page.getByTestId('app-update-notice');
    await expect.poll(async () => (await running(page).textContent())?.includes('ccccccc') || (await notice.count()) > 0, { timeout: 40_000 }).toBe(true);
    if (await notice.count()) {
      await expect(notice).toContainText(/update is required/i);
      await workerRecord(page, 'arm');
      await notice.getByRole('button', { name: /update/i }).click();
    }
    await expect(running(page)).toContainText('ccccccc', { timeout: 30_000 });
    await expect.poll(async () => [...new Set((await keptUrls(page)).map((k) => k.cache))], { timeout: 20_000 }).toEqual([`pmo-app-${releases.C.build}`]);
  } catch (err) { await attachWorkerRecord(page, testInfo); throw err;
  } finally { await context.close(); await pm.cleanup(); }
});

test('AC-PWA-021 step 4b: reopening on A when C raised the minimum moves to C without a tap', async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const { context, page, pm } = await onDevice(browser);
  try {
    await openAOnDevice(page, pm);
    current = releases.C;
    await page.reload(); // the person reopens; no tap
    await expect(running(page)).toContainText('ccccccc', { timeout: 40_000 });
    await expect.poll(async () => [...new Set((await keptUrls(page)).map((k) => k.cache))], { timeout: 20_000 }).toEqual([`pmo-app-${releases.C.build}`]);
  } catch (err) { await attachWorkerRecord(page, testInfo); throw err;
  } finally { await context.close(); await pm.cleanup(); }
});
