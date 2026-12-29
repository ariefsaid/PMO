#!/usr/bin/env node
/* global window -- rememberWhoAsks runs in the browser */
// Project Overview request log (#3206): opens one project's Overview as a project manager, records every data request, and
// prints the requests that repeat, how many times, and the code that asks. Local stack only.
//   cd pmo-portal && npx vite build --mode perf --sourcemap --outDir <dir> && npx vite preview --outDir <dir> --port 4173
//   PERF_DIST=<dir> scripts/with-db-lock.sh node scripts/perf/project-overview-reads.mjs
// Optional: PERF_URL (http://127.0.0.1:4173), PERF_PROJECT (a seeded project of pm@acme.test), PERF_PHONE=1, PERF_LIST=1
// (every request in order), PERF_SCROLL=1 (also scroll to the bottom, so sections that load on view ask too),
// PERF_FROM_LIST=1 (open it from the projects list, not by address).
// Use a production build: the dev server runs React StrictMode, which mounts every effect twice.
// "Same request" means the same method, address, filters and body. "Same table" means the filters or columns differ.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const appRequire = createRequire(path.join(ROOT, 'pmo-portal/package.json'));
const { chromium } = appRequire('@playwright/test');
const { TraceMap, originalPositionFor } = appRequire('@jridgewell/trace-mapping');

const base = process.env.PERF_URL ?? 'http://127.0.0.1:4173';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) throw new Error('local server only: this types the seeded password');
if (!process.env.PERF_DIST) throw new Error('set PERF_DIST to the build folder, so the asking code can be named from its source maps');
const dist = path.resolve(process.env.PERF_DIST);
const project = process.env.PERF_PROJECT ?? '40000000-0000-0000-0000-000000000013';
const viewport = process.env.PERF_PHONE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const isRead = (url) => /^\/(rest|functions|storage)\/v1\//.test(new URL(url).pathname);
const target = (url) => new URL(url).pathname.replace(/^\/(rest|functions|storage)\/v1\//, '');

const maps = new Map();
// The code every request passes through; naming it would say nothing about who asked.
const SHARED = /\/(lib\/supabase\/|lib\/priceVisibilityFetch|auth\/signedOutGate)/;
/** The app's own frames of a browser stack, nearest the request first. */
function appFrames(stack) {
  const frames = [];
  for (const [, file, line, column] of (stack ?? '').matchAll(/(\/assets\/[^?:\s]+\.js)[^:\s]*:(\d+):(\d+)/g)) {
    if (!maps.has(file)) maps.set(file, new TraceMap(readFileSync(path.join(dist, `${file}.map`), 'utf8')));
    const at = originalPositionFor(maps.get(file), { line: Number(line), column: Number(column) - 1 });
    const source = /pmo-portal\/(?!node_modules)(.+)$/.exec(at.source ?? '')?.[1];
    if (source && !source.includes('node_modules') && !SHARED.test(`/${source}`)) frames.push(`${source}:${at.line}`);
  }
  return [...new Set(frames)];
}
/** The data client sends its request later, out of the caller's stack, but it builds the address inside the call. So keep
 *  the stack of every address built, and match it to the request by the finished address. Runs in the page. */
function rememberWhoAsks() {
  Error.stackTraceLimit = 60;
  const built = [];
  window.__asked = [];
  const NativeURL = window.URL;
  window.URL = class extends NativeURL {
    constructor(...args) { super(...args); if (this.pathname.includes('/v1/')) built.push({ url: this, stack: new Error().stack }); }
  };
  const send = window.fetch;
  window.fetch = function (input, init) {
    const url = new NativeURL(String(input?.url ?? input), window.location.href).href;
    const from = built.findLastIndex((entry) => entry.url.href === url);
    const stack = from < 0 ? new Error().stack : built.splice(from, 1)[0].stack;
    window.__asked.push({ at: Math.round(performance.now()), method: init?.method ?? input?.method ?? 'GET', url, body: typeof init?.body === 'string' ? init.body : '', stack });
    return send.apply(this, arguments);
  };
}

const browser = await chromium.launch();
const login = await browser.newContext({ viewport });
const loginPage = await login.newPage();
await loginPage.goto(`${base}/login`);
await loginPage.getByLabel(/email/i).fill('pm@acme.test');
await loginPage.getByLabel(/password/i).fill('Passw0rd!dev');
await loginPage.getByRole('button', { name: /sign in/i }).click();
await loginPage.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
await loginPage.waitForTimeout(2000);
const storageState = await login.storageState();
await login.close();

const context = await browser.newContext({ storageState, viewport, serviceWorkers: 'block' });
const page = await context.newPage();
let onTheWire = 0;
page.on('request', (request) => { if (isRead(request.url())) onTheWire += 1; });
await page.addInitScript(rememberWhoAsks);
if (process.env.PERF_FROM_LIST === '1') {
  await page.goto(`${base}/projects?view=table`);
  await page.locator(`a[href="/projects/${project}"]`).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(5000);
  await page.evaluate(() => { window.__asked.length = 0; });
  onTheWire = 0;
  await page.locator(`a[href="/projects/${project}"]`).first().click();
} else await page.goto(`${base}/projects/${project}`, { waitUntil: 'domcontentloaded' });
await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 30_000 });
const settle = async () => { await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {}); await page.waitForTimeout(5000); };
await settle();
if (process.env.PERF_SCROLL === '1') {
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  for (let step = 0; step < 30; step += 1) { await page.mouse.wheel(0, 500); await page.waitForTimeout(150); }
  await settle();
}
const seen = (await page.evaluate(() => window.__asked)).filter((request) => isRead(request.url));
await browser.close();
if (seen.length !== onTheWire) console.log(`WARNING: ${onTheWire} requests left the browser but ${seen.length} were traced`);

const requests = seen.map((request) => ({ ...request, name: target(request.url), code: appFrames(request.stack) }));
const group = (key) => Object.values(Object.groupBy(requests, key)).filter((same) => same.length > 1).sort((a, b) => b.length - a.length);
const clip = (text, size) => (text.length > size ? `${text.slice(0, size)}…` : text).replaceAll('|', '\\|');
const asks = (same) => [...new Set(same.map((request) => request.code.slice(0, 3).join(' ← ') || 'not known'))].join('<br>');

console.log(`\n${requests.length} data requests on one Overview open, project manager, ${viewport.width} px\n`);
const exact = group((request) => `${request.method} ${request.url} ${request.body}`);
console.log(`Same request more than once: ${exact.length}\n\n| Request | Count | Asked by |\n|---|---|---|`);
for (const same of exact) console.log(`| ${same[0].name} ${clip(decodeURIComponent(new URL(same[0].url).search) + same[0].body, 140)} | ${same.length} | ${asks(same)} |`);
const tables = group((request) => request.name);
console.log(`\nSame table or function more than once: ${tables.length}\n\n| Table or function | Count | Different requests | Asked by |\n|---|---|---|---|`);
for (const same of tables) console.log(`| ${same[0].name} | ${same.length} | ${new Set(same.map((request) => `${request.url} ${request.body}`)).size} | ${asks(same)} |`);
if (process.env.PERF_LIST === '1') {
  console.log('\nEvery request:');
  for (const request of requests) console.log(`+${request.at} ${request.method} ${request.name} ${clip(decodeURIComponent(new URL(request.url).search) + request.body, 260)}\n    ${request.code.slice(0, 5).join(' ← ')}`);
}
