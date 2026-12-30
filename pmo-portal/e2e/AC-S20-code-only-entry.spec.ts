// @e2e-isolation: read-only — fresh authenticated context, navigation and network observations only.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { AUTH_DIR, ownedContextOptions } from './helpers';
import { routeSweepObserver } from '../../scripts/perf/route-sweep-observer.mjs';

test('AC-S20-ENTRY: opening Projects starts no work-order or billing module download before first content', async ({ browser }, testInfo) => {
  const context = await browser.newContext(ownedContextOptions(testInfo, {
    storageState: path.join(AUTH_DIR, 'admin@acme.test.json'),
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  }));
  try {
    const page = await context.newPage();
    const downloads: Array<{ url: string; started: number }> = [];
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', (event: { request: { url: string }; wallTime: number }) => {
      downloads.push({ url: event.request.url, started: event.wallTime * 1000 });
    });
    await page.addInitScript(routeSweepObserver());
    await page.goto('/projects');
    await page.waitForFunction(() => (window as typeof window & {
      __sw?: { firstViewport: number | null };
    }).__sw?.firstViewport != null);
    await expect(page.locator('main').getByRole('heading', { name: /^projects$/i })).toBeVisible();
    const firstContent = await page.evaluate(() => performance.timeOrigin + (window as typeof window & {
      __sw: { firstViewport: number };
    }).__sw.firstViewport);
    const unrelated = /\/(?:src\/lib\/(?:repositories|db)\/|assets\/)(?:workOrders|workOrderBilling|workOrderBillingSteps|billing(?:Overview|Plan|Reconciliation|Stages|Steps)|claimBilling|progressBilling)[.-]/;
    expect(downloads.filter((request) => unrelated.test(request.url) && request.started <= firstContent)).toEqual([]);
  } finally { await context.close(); }
});
