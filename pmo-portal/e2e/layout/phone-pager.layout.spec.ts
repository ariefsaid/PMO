// @e2e-isolation: read-only — changes the language and the list total in responses only.
/** #2494 — at 390 px the page numbers under a list fit the screen: arrows alone, each with its full name for a screen reader. */
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { localePatch, overrideProfile } from '../support/profile-override.ts';

for (const { locale, previous, next } of [
  { locale: 'en', previous: 'Previous page', next: 'Next page' },
  { locale: 'id', previous: 'Halaman sebelumnya', next: 'Halaman berikutnya' },
] as const) {
  test(`@layout #2494: the page numbers of a long list fit a phone in ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'admin@acme.test');
    await overrideProfile(page, localePatch(locale));
    // The seed has fewer companies than one page, so the answer names a long list.
    await page.route('**/rest/v1/companies?*', async (route) => {
      const response = await route.fetch({ maxRetries: 2 });
      const range = response.headers()['content-range'];
      if (!range || range.endsWith('/*')) return route.fulfill({ response });
      await route.fulfill({ response, headers: { ...response.headers(), 'content-range': range.replace(/\/\d+$/, '/12345') } });
    });
    await page.goto('/companies');
    const pager = page.getByRole('main').getByRole('navigation').filter({ has: page.getByRole('button', { name: next }) });
    await expect(pager).toBeVisible({ timeout: 20_000 });
    await waitForFonts(page);
    // The page numbers end the list, below the first screen. The list adds its rows in steps, so scroll until they stay in view.
    await expect(async () => {
      await pager.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.waitForTimeout(300);
      await expect(pager).toBeInViewport({ ratio: 1, timeout: 100 });
    }).toPass({ timeout: 20_000 });
    for (const name of [previous, next]) {
      const arrow = pager.getByRole('button', { name, exact: true });
      await expect(arrow.locator('svg')).toBeInViewport({ ratio: 1 });
      const box = (await arrow.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name} ends inside the screen`).toBeLessThanOrEqual(390);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      await expect(arrow.locator('span'), 'the word gives way to the arrow').toBeHidden();
    }
  });
}
