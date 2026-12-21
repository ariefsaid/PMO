// @e2e-isolation: read-only — the journeys only open the dashboard and follow one link; no record is written.
import { test, expect, type Page } from '@playwright/test';
import { openAppPath, signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

type Rect = { x: number; y: number; width: number; height: number };
const FIGURES = '[aria-label="Company figures"]';

/**
 * One synchronous snapshot of every named block's page rectangle, repeated until two snapshots agree.
 * Blocks load at different times (the queue after the health table), so boxes read one by one would mix layouts.
 */
const layout = async (page: Page, selectors: string[]) => {
  await expect(page.getByTestId('waits-on-you').first()).toBeVisible({ timeout: 20_000 });
  const read = () => page.evaluate((list) => Object.fromEntries(list.map((selector) => {
    const element = document.querySelector(selector);
    if (!element) return [selector, null];
    const rect = element.getBoundingClientRect();
    return [selector, { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height }];
  })), selectors) as Promise<Record<string, Rect | null>>;
  let previous = JSON.stringify(await read());
  for (let attempt = 0; attempt < 20; attempt++) {
    await page.waitForTimeout(500);
    const current = await read();
    if (JSON.stringify(current) === previous && selectors.every((selector) => current[selector] !== null)) return current as Record<string, Rect>;
    previous = JSON.stringify(current);
  }
  throw new Error(`The layout of ${selectors.join(', ')} did not settle`);
};
const byId = (id: string) => `[data-testid="${id}"]`;

for (const email of ['exec@acme.test', 'admin@acme.test']) {
  test.describe(`director dashboard order as ${email}`, () => {
    test('desktop: figures first, then project health beside waits on you, then billing (1440)', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await overrideProfile(page, { locale: 'en' });
      await signIn(page, email);
      await openAppPath(page, '/');
      await waitForFonts(page);
      await expect(page.getByRole('region', { name: 'Company figures' })).toBeVisible();
      await expect(page.getByTestId('project-health')).toBeVisible();

      const blocks = await layout(page, [FIGURES, byId('project-health'), byId('waits-on-you'), byId('billing')]);
      const kpi = blocks[FIGURES];
      const health = blocks[byId('project-health')];
      const waits = blocks[byId('waits-on-you')];
      const billing = blocks[byId('billing')];
      // The tiles sit first and end near y 325.
      expect(kpi.y + kpi.height).toBeGreaterThan(290);
      expect(kpi.y + kpi.height).toBeLessThan(360);
      expect(health.y).toBeGreaterThan(kpi.y + kpi.height - 1);
      // Health and waits share one row: health on the left and about twice as wide.
      expect(Math.abs(health.y - waits.y)).toBeLessThan(8);
      expect(waits.x).toBeGreaterThan(health.x + health.width - 1);
      expect(health.width / waits.width).toBeGreaterThan(1.6);
      expect(health.width / waits.width).toBeLessThan(2.4);
      expect(billing.y).toBeGreaterThan(Math.max(health.y + health.height, waits.y + waits.height) - 1);
    });

    test('phone: waits first, then project health, then the figures (390)', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await overrideProfile(page, { locale: 'en' });
      await signIn(page, email);
      await openAppPath(page, '/');
      await waitForFonts(page);
      await expect(page.getByTestId('project-health')).toBeVisible();
      const blocks = await layout(page, [FIGURES, byId('project-health'), byId('waits-on-you')]);
      const waits = blocks[byId('waits-on-you')];
      const health = blocks[byId('project-health')];
      const kpi = blocks[FIGURES];
      expect(waits.y).toBeLessThan(health.y);
      expect(health.y).toBeLessThan(kpi.y);
      // No sideways page scroll at the phone width.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('a waiting row opens its existing destination', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await overrideProfile(page, { locale: 'en' });
      await signIn(page, email);
      await openAppPath(page, '/');
      await waitForFonts(page);
      const queue = page.getByTestId('waits-on-you');
      await expect(queue).toBeVisible({ timeout: 20_000 });
      // The queue fills in as its reads land and the first link changes with it: take the link once its address stops changing.
      const row = queue.getByRole('link').first();
      let href = await row.getAttribute('href');
      await expect(async () => {
        const before = href;
        await page.waitForTimeout(750);
        href = await row.getAttribute('href');
        expect(href).toBe(before);
      }).toPass({ timeout: 20_000 });
      expect(href).toMatch(/^\//);
      await row.click();
      await expect(page).toHaveURL(new RegExp(`^https?://[^/]+${href!.split('?')[0]}`));
    });
  });
}

test('Finance keeps its dashboard order: waits, project health, then the figures', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await overrideProfile(page, { locale: 'en' });
  await signIn(page, 'finance@acme.test');
  await openAppPath(page, '/');
  await waitForFonts(page);
  await expect(page.getByTestId('project-health')).toBeVisible();
  const blocks = await layout(page, [FIGURES, byId('project-health'), byId('waits-on-you')]);
  const waits = blocks[byId('waits-on-you')];
  const health = blocks[byId('project-health')];
  const kpi = blocks[FIGURES];
  expect(waits.y).toBeLessThan(health.y);
  expect(health.y).toBeLessThan(kpi.y);
  // Project health keeps its own full-width row: waits sits above it, not beside it.
  expect(waits.y + waits.height).toBeLessThanOrEqual(health.y + 1);
});
