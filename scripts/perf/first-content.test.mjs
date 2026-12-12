/* global window, requestAnimationFrame */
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
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ width: 100, height: 20, top: 0, bottom: 20 });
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
