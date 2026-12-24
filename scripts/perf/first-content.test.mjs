/* global document, window, requestAnimationFrame */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { routeSweepObserver } from './route-sweep-observer.mjs';
const INIT = routeSweepObserver();

const { chromium } = createRequire(new URL('../../pmo-portal/package.json', import.meta.url))('@playwright/test');
const { JSDOM } = createRequire(new URL('../../pmo-portal/package.json', import.meta.url))('jsdom');

test('first-screen observer accepts ready marked figures while another panel is busy', async () => {
  const dom = new JSDOM('<main><div data-first-content="pending"><h1>Dashboard</h1><div aria-busy="true">Loading</div></div></main>', { runScripts: 'outside-only' });
  let observer;
  try {
    dom.window.fetch = async () => ({});
    const NativeObserver = dom.window.MutationObserver;
    dom.window.MutationObserver = class extends NativeObserver { constructor(callback) { super(callback); observer = this; } };
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 100, height: 20, top: 0, bottom: 20, left: 0, right: 100 });
    dom.window.eval(INIT);
    const marker = dom.window.document.querySelector('[data-first-content]');
    marker.setAttribute('data-first-content', 'pending');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(dom.window.__sw.firstViewport, null);
    marker.setAttribute('data-first-content', 'ready');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.notEqual(dom.window.__sw.firstViewport, null);
  } finally { observer?.disconnect(); dom.window.close(); }
});

test('first content ignores deferred loaders below the opening viewport', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><h1>Home</h1><div style="height:2200px"></div><div class="animate-pulse" role="status">Loading</div></main>'));
    await page.waitForFunction(() => window.__sw.firstViewport !== null, null, { timeout: 1500 });
    assert.equal(await page.locator('h1').isVisible(), true);
    assert.equal(await page.evaluate(() => window.__sw.first), null);
  } finally { await browser.close(); }
});

test('a loader in the opening viewport still holds the first-content mark', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><h1>Home</h1><div class="animate-pulse" role="status">Loading</div></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__sw.firstViewport), null);
    await page.locator('[role=status]').evaluate((node) => node.remove());
    await page.waitForFunction(() => window.__sw.firstViewport !== null, null, { timeout: 1500 });
  } finally { await browser.close(); }
});

test('marked company figures set first screen readiness independently of a loading panel', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><div data-first-content="pending"><h1>Dashboard</h1><section>Company figures</section><div role="status" aria-busy="true">Loading waits on you</div></div></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__sw.firstViewport), null);
    await page.getByRole('status').evaluate((node) => node.remove());
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__sw.firstViewport), null);
    await page.locator('[data-first-content]').evaluate((node) => node.insertAdjacentHTML('beforeend', '<div role="status" aria-busy="true">Loading waits on you</div>'));
    await page.locator('[data-first-content]').evaluate((node) => node.setAttribute('data-first-content', 'ready'));
    await page.waitForFunction(() => window.__sw.firstViewport !== null, null, { timeout: 1500 });
    assert.equal(await page.getByRole('status').isVisible(), true);
  } finally { await browser.close(); }
});

test('first feedback stays separate from useful content and hidden Activity drawers cannot pass', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/*', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body><div data-loading-feedback>Opening</div><main><h1>Project overview</h1><section data-first-content="ready">Overview</section></main><div role="dialog" aria-hidden="true" style="display:none"><section data-testid="record-history" data-first-content="ready"><button type="button" data-value="changes" aria-pressed="false">Changes</button></section></div></body></html>',
    }));
    await page.addInitScript(INIT);
    await page.goto('http://pmo.test/projects/p1/activity');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

    const hidden = await page.evaluate(() => ({
      feedback: window.__sw.firstFeedback,
      usefulContent: window.__sw.firstUsefulContent,
      firstViewport: window.__sw.firstViewport,
      interactionReady: window.__sw.firstInteractionReady,
    }));
    assert.ok(Number.isFinite(hidden.feedback), 'the initial loading cue is recorded');
    assert.equal(hidden.usefulContent, null, 'Overview cannot stand in for the Activity drawer');
    assert.equal(hidden.firstViewport, null, 'a hidden record-history marker cannot satisfy first content');
    assert.equal(hidden.interactionReady, null, 'a hidden drawer action is not available');

    await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const history = document.querySelector('[data-testid="record-history"]');
      history.setAttribute('data-first-content', 'pending');
      dialog.removeAttribute('aria-hidden');
      dialog.style.display = 'block';
      dialog.style.position = 'fixed';
      dialog.style.inset = '0';
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__sw.firstUsefulContent), null, 'a visible pending drawer is not useful content');

    await page.locator('[data-testid="record-history"]').evaluate((node) => node.setAttribute('data-first-content', 'ready'));
    await page.waitForFunction(() => window.__sw.firstUsefulContent !== null, null, { timeout: 1500 });
    const ready = await page.evaluate(() => ({
      feedback: window.__sw.firstFeedback,
      usefulContent: window.__sw.firstUsefulContent,
      firstViewport: window.__sw.firstViewport,
      interactionReady: window.__sw.firstInteractionReady,
    }));
    assert.ok(Number.isFinite(ready.feedback) && ready.feedback <= ready.usefulContent, 'feedback retains its own earlier timestamp');
    assert.equal(ready.firstViewport, ready.usefulContent);
    assert.ok(Number.isFinite(ready.interactionReady), 'the enabled drawer action has its own timestamp');
  } finally { await browser.close(); }
});

test('Activity readiness selects the visible history drawer through real CSS transitions', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/*', (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><style>
        main { position: fixed; inset: 0; z-index: 0; }
        #unrelated { display: none; }
        #drawer { position: fixed; inset: 0; z-index: 20; opacity: 0; transform: translateX(100%); pointer-events: none; transition: opacity 300ms ease, transform 300ms cubic-bezier(.2,.8,.2,1); }
        #drawer.open { opacity: 1; transform: translateX(0); pointer-events: auto; }
        #hidden-duplicate { display: none; }
      </style></head><body>
        <main><h1>Project overview</h1><section data-first-content="ready">Covered page content</section></main>
        <div id="unrelated" role="dialog" aria-hidden="true"><p>Other dialog</p><button data-value="changes" aria-pressed="false">Unrelated action</button></div>
        <div id="drawer" role="dialog" aria-modal="true">
          <section id="hidden-duplicate" data-testid="record-history" data-first-content="ready">Hidden copy</section>
          <section id="history" data-testid="record-history" data-first-content="ready">Visible Activity history</section>
          <button id="outside-action" type="button" data-value="changes" aria-pressed="false">Changes outside history</button>
        </div>
      </body></html>`,
    }));
    await page.addInitScript(INIT);
    await page.goto('http://pmo.test/projects/p1/activity');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await page.evaluate(() => ({
      useful: window.__sw.firstUsefulContent,
      drawer: window.__sw.drawerVisible,
      action: window.__sw.firstInteractionReady,
    })), { useful: null, drawer: false, action: null }, 'the hidden first dialog and covered page do not pass');

    await page.locator('#drawer').evaluate((node) => node.classList.add('open'));
    await page.waitForFunction(() => window.__sw.firstUsefulContent !== null, null, { timeout: 1000 });
    assert.equal(await page.evaluate(() => window.__sw.drawerVisible), true);
    assert.equal(await page.evaluate(() => window.__sw.firstViewport), await page.evaluate(() => window.__sw.firstUsefulContent));
    assert.ok(Number.isFinite(await page.evaluate(() => window.__sw.firstInteractionReady)), 'the enabled drawer action is counted outside the history marker');
  } finally { await browser.close(); }
});

test('a visible Activity error remains an error when an earlier hidden duplicate is ready', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/*', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body><div role="dialog" style="display:none" aria-hidden="true"><section data-testid="record-history" data-first-content="ready">Stale ready copy</section></div><div role="dialog" style="position:fixed;inset:0"><section data-testid="record-history" data-first-content="error">Could not load history</section><button data-value="changes" aria-pressed="false">Changes</button></div><main><h1>Project overview</h1><section data-first-content="ready">Overview</section></main></body></html>',
    }));
    await page.addInitScript(INIT);
    await page.goto('http://pmo.test/projects/p1/activity');
    await page.waitForFunction(() => window.__sw.firstContentError !== null, null, { timeout: 1000 });
    const outcome = await page.evaluate(() => ({
      useful: window.__sw.firstUsefulContent,
      firstViewport: window.__sw.firstViewport,
      error: window.__sw.firstContentError,
      interaction: window.__sw.firstInteractionReady,
      drawer: window.__sw.drawerVisible,
    }));
    assert.equal(outcome.useful, null);
    assert.equal(outcome.firstViewport, null);
    assert.ok(Number.isFinite(outcome.error));
    assert.equal(outcome.interaction, null);
    assert.equal(outcome.drawer, true);
  } finally { await browser.close(); }
});

test('an error marker is recorded as failure and never passes useful content', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><h1>Home</h1><section data-first-content="error">Could not load</section></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const outcome = await page.evaluate(() => ({
      usefulContent: window.__sw.firstUsefulContent,
      contentError: window.__sw.firstContentError,
      firstViewport: window.__sw.firstViewport,
    }));
    assert.equal(outcome.usefulContent, null);
    assert.ok(Number.isFinite(outcome.contentError));
    assert.equal(outcome.firstViewport, null);
  } finally { await browser.close(); }
});

test('non-Activity marked content still needs its visible main heading', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><section data-first-content="ready">Company figures</section></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__sw.firstUsefulContent), null);
    assert.equal(await page.evaluate(() => window.__sw.firstViewport), null);
  } finally { await browser.close(); }
});

test('an unmarked page with only a heading keeps the comparison marker but fails useful content', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><h1>Home</h1></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(() => ({ firstViewport: window.__sw.firstViewport, useful: window.__sw.firstUsefulContent }));
    assert.notEqual(result.firstViewport, null, 'the legacy comparison remains available');
    assert.equal(result.useful, null, 'a heading alone is not useful content');
  } finally { await browser.close(); }
});

test('an unmarked alert-only error is not useful content', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><h1>Home</h1><div role="alert">Access denied</div></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.notEqual(await page.evaluate(() => window.__sw.firstViewport), null, 'the legacy comparison remains available');
    assert.equal(await page.evaluate(() => window.__sw.firstUsefulContent), null);
  } finally { await browser.close(); }
});

test('a visible heading with only hidden or offscreen text is not useful content', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent('<main><h1>Home</h1><p style="visibility:hidden">Hidden details</p><p id="below-fold" style="position:absolute;top:1400px;left:16px">Offscreen details</p></main>'));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.notEqual(await page.evaluate(() => window.__sw.firstViewport), null, 'the legacy comparison remains available');
    assert.equal(await page.evaluate(() => window.__sw.firstUsefulContent), null, 'text that cannot be seen does not count');

    await page.locator('#below-fold').evaluate((node) => { node.style.top = '0px'; });
    await page.waitForFunction(() => window.__sw.firstUsefulContent !== null, null, { timeout: 1500 });
  } finally { await browser.close(); }
});

test('a drawer opacity transition is observed without a follow-up DOM mutation', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/*', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><head><style>[role="dialog"]{position:fixed;inset:0;opacity:0;transition:opacity 300ms linear}</style></head><body><main><h1>Project overview</h1><section data-first-content="ready">Overview</section></main><div role="dialog"><section data-testid="record-history" data-first-content="ready">History</section></div></body></html>',
    }));
    await page.addInitScript(INIT);
    await page.goto('http://pmo.test/projects/p1/activity');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__sw.firstUsefulContent), null);

    await page.locator('[role="dialog"]').evaluate((node) => { node.style.opacity = '1'; });
    await page.waitForFunction(() => window.__sw.firstUsefulContent !== null, null, { timeout: 250 });
    assert.equal(await page.evaluate(() => window.__sw.drawerVisible), true);
  } finally { await browser.close(); }
});

test('a CSS-only startup reveal records feedback while the entry script is still held', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    await page.addInitScript(INIT);
    await page.goto('data:text/html,' + encodeURIComponent(`<style>
      @keyframes reveal { to { visibility: visible; } }
      [data-loading-feedback] { visibility: hidden; animation: reveal 0s linear 150ms forwards; }
    </style><div data-loading-feedback="startup" role="status">PMO Loading</div>`));
    await page.locator('[role=status]').waitFor({ state: 'visible', timeout: 1500 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const { firstFeedback, firstUsefulContent } = await page.evaluate(() => window.__sw);
    assert.ok(firstFeedback !== null && firstFeedback >= 140, 'measure the visible cue without a later DOM mutation');
    assert.equal(firstUsefulContent, null);
  } finally { await browser.close(); }
});

test('a phone card list counts as shown once its cards fill the screen, while cards below it are still added', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(INIT);
    const card = (height, inner = '') => `<li style="height:${height}px">Row ${inner}</li>`;
    const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const mark = () => page.evaluate(() => window.__sw.firstViewport);
    await page.goto('data:text/html,' + encodeURIComponent(`<main><h1>Users</h1><ul data-dt-cards aria-busy="true">${card(200)}</ul></main>`));
    await settle();
    assert.equal(await mark(), null, 'cards that leave part of the screen empty still count as loading');
    await page.locator('ul').evaluate((list) => list.insertAdjacentHTML('beforeend', '<li style="height:900px">Row <span class="animate-pulse" id="cell">amount</span></li>'));
    await settle();
    assert.equal(await mark(), null, 'a loading value on the screen still counts as loading');
    await page.locator('#cell').evaluate((cell) => cell.remove());
    await page.waitForFunction(() => window.__sw.firstViewport !== null, null, { timeout: 1500 });
  } finally { await browser.close(); }
});
