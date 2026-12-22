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
