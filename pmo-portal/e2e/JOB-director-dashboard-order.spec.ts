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
      // The tiles sit first; the subtitle line that names hidden figures puts their end near y 368.
      expect(kpi.y + kpi.height).toBeGreaterThan(290);
      expect(kpi.y + kpi.height).toBeLessThan(376);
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

    test('1440: quiet group labels, waits in two columns without tabs, and the Status pill whole', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await overrideProfile(page, { locale: 'en' });
      await signIn(page, email);
      await openAppPath(page, '/');
      await waitForFonts(page);
      await expect(page.getByTestId('project-health')).toBeVisible();
      const queue = page.getByTestId('waits-on-you');
      // Decisions and follow-up work are two tabs (the approved 21 December picture): the decisions show first, the follow-up work after its tab.
      await expect(queue.getByRole('tab')).toHaveCount(2);
      await expect(queue.getByTestId('waits-col-decide')).toBeVisible();
      await queue.getByRole('tab', { name: /Follow-up work/ }).click();
      await expect(queue.getByTestId('waits-col-follow')).toBeVisible();
      await expect(queue.getByTestId('waits-breakdown')).toHaveCount(0);
      await expect(queue.getByTestId('waits-howcounted')).toHaveCount(1);
      // The quiet labels sit above the figures (Position) and above the list links (Lists), in that reading order.
      const blocks = await layout(page, [FIGURES, byId('project-health'), byId('group-label-position'), byId('group-label-lists'), byId('billing'), byId('work-orders-tile')]);
      const position = blocks[byId('group-label-position')];
      const lists = blocks[byId('group-label-lists')];
      const kpi = blocks[FIGURES];
      const billing = blocks[byId('billing')];
      const workOrders = blocks[byId('work-orders-tile')];
      expect(position.y).toBeLessThan(kpi.y);
      expect(lists.y).toBeGreaterThan(billing.y);
      expect(lists.y).toBeLessThan(workOrders.y);
      // Every Status pill in Project health ends inside the card, so none is cut at the cell edge.
      const health = blocks[byId('project-health')];
      const pills = page.getByTestId('project-health').locator('td [title]');
      for (const pill of await pills.all()) {
        const rect = (await pill.boundingBox())!;
        expect(rect.x + rect.width).toBeLessThanOrEqual(health.x + health.width + 1);
      }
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

test('Finance reads the figures first, then project health beside what waits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await overrideProfile(page, { locale: 'en' });
  await signIn(page, 'finance@acme.test');
  await openAppPath(page, '/');
  await waitForFonts(page);
  // First content after a cold load; a slow runner draws it after 5 s.
  await expect(page.getByTestId('project-health')).toBeVisible({ timeout: 15_000 });
  const blocks = await layout(page, [FIGURES, byId('project-health'), byId('waits-on-you')]);
  const waits = blocks[byId('waits-on-you')];
  const health = blocks[byId('project-health')];
  const kpi = blocks[FIGURES];
  expect(kpi.y + kpi.height).toBeLessThanOrEqual(health.y + 1);
  // Project health takes two thirds and what waits takes one third, on one row.
  expect(Math.abs(waits.y - health.y)).toBeLessThan(8);
  expect(waits.x).toBeGreaterThanOrEqual(health.x + health.width);
  expect(health.width).toBeGreaterThan(waits.width * 1.6);
});
