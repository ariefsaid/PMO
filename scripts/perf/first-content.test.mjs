/* global window, requestAnimationFrame */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { routeSweepObserver } from './route-sweep-observer.mjs';
const INIT = routeSweepObserver();

const { chromium } = createRequire(new URL('../../pmo-portal/package.json', import.meta.url))('@playwright/test');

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
