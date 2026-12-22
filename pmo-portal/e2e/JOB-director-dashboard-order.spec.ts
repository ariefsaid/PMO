// @e2e-isolation: read-only — the journeys only open the dashboard and follow one link; no record is written.
import { test, expect, type Page } from '@playwright/test';
import { openAppPath, signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

/** Top of an element on the page, so the tests compare what a person sees, not source order. */
const box = async (page: Page, testId: string) => {
  const region = await page.getByTestId(testId).first().boundingBox();
  expect(region, `${testId} is on the page`).not.toBeNull();
  return region!;
};
const figures = (page: Page) => page.getByRole('region', { name: 'Company figures' });

for (const email of ['exec@acme.test', 'admin@acme.test']) {
  test.describe(`director dashboard order as ${email}`, () => {
    test('desktop: figures first, then project health beside waits on you, then billing (1440)', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await overrideProfile(page, { locale: 'en' });
      await signIn(page, email);
      await openAppPath(page, '/');
      await waitForFonts(page);
      await expect(figures(page)).toBeVisible();
      await expect(page.getByTestId('project-health')).toBeVisible();

      const kpi = (await figures(page).boundingBox())!;
      const health = await box(page, 'project-health');
      const waits = await box(page, 'waits-on-you');
      const billing = await box(page, 'billing');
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
      const waits = await box(page, 'waits-on-you');
      const health = await box(page, 'project-health');
      const kpi = (await figures(page).boundingBox())!;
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
      await expect(queue.getByRole('tab')).toHaveCount(0);
      // Decisions and follow-up work are both on screen at once. The columns sit side by side when the card is wide, and stack when it is narrow.
      await expect(queue.getByTestId('waits-col-decide')).toBeVisible();
      await expect(queue.getByTestId('waits-col-follow')).toBeVisible();
      await expect(queue.getByTestId('waits-breakdown')).toHaveCount(0);
      await expect(queue.getByTestId('waits-howcounted')).toHaveCount(0);
      // The quiet labels sit above the figures (Position) and above the list links (Lists), in that reading order.
      const position = await box(page, 'group-label-position');
      const lists = await box(page, 'group-label-lists');
      const kpi = (await figures(page).boundingBox())!;
      const billing = await box(page, 'billing');
      const workOrders = await box(page, 'work-orders-tile');
      expect(position.y).toBeLessThan(kpi.y);
      expect(lists.y).toBeGreaterThan(billing.y);
      expect(lists.y).toBeLessThan(workOrders.y);
      // Every Status pill in Project health ends inside the card, so none is cut at the cell edge.
      const health = await box(page, 'project-health');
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
      await expect(queue).toBeVisible();
      const row = queue.getByRole('link').first();
      const href = await row.getAttribute('href');
      expect(href).toMatch(/^\//);
      await row.click();
      await expect(page).toHaveURL(new RegExp(href!.split('?')[0]));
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
  const waits = await box(page, 'waits-on-you');
  const health = await box(page, 'project-health');
  const kpi = (await figures(page).boundingBox())!;
  expect(waits.y).toBeLessThan(health.y);
  expect(health.y).toBeLessThan(kpi.y);
  // Project health keeps its own full-width row: waits sits above it, not beside it.
  expect(waits.y + waits.height).toBeLessThanOrEqual(health.y + 1);
});
