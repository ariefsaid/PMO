// @e2e-isolation: read-only — opens the five create forms and measures them; nothing is typed or saved.
/** #2447 — each create screen has exactly one way back at every width, and its title at the same height as the others.
 *  A form without a back link of its own keeps the parent link of the top bar. */
import { test, expect, type Page } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { localePatch, overrideProfile } from '../support/profile-override.ts';

const SCREENS = ['/projects/new', '/procurement/new?have=need', '/meetings/new', '/expenses/new', '/material-requests/new'];
/** Both sides of each place where the top bar or the page changes: 640 and 1100. */
const WIDTHS = [390, 639, 640, 1099, 1100, 1101, 1440];

/** The parent links of the top bar and the back link of the page that a person can see. */
const waysBack = (page: Page) => page.evaluate(() => {
  const seen = (element: Element) => element.checkVisibility() && element.getBoundingClientRect().width > 0;
  return {
    bar: [...document.querySelectorAll('header nav a, header nav button')].filter(seen).length,
    page: [...document.querySelectorAll('[data-testid="create-shell"] > div:first-child > button')].filter(seen).length,
  };
});

for (const locale of ['en', 'id'] as const) {
  test(`@layout #2447: the create screens have one way back and one title height in ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'admin@acme.test');
    await overrideProfile(page, localePatch(locale));
    const titleTops: Record<string, number> = {};
    for (const path of SCREENS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      const title = page.getByTestId('create-shell').getByRole('heading', { level: 1 });
      await expect(title).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await waitForFonts(page);
      titleTops[path] = await title.evaluate((element) => element.getBoundingClientRect().top);
      if (path.startsWith('/procurement')) {
        const changeType = await page.getByTestId('page-header').getByRole('button').boundingBox();
        expect(changeType!.height, 'the Change type button keeps its touch area').toBeGreaterThanOrEqual(44);
      }
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        const narrow = width < 1100;
        await expect.poll(() => waysBack(page), { message: `${path} at ${width}` }).toEqual({ bar: narrow ? 0 : 1, page: narrow ? 1 : 0 });
      }
    }
    const tops = Object.values(titleTops);
    expect(Math.max(...tops) - Math.min(...tops), JSON.stringify(titleTops)).toBeLessThanOrEqual(0.5);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/stock/new/receive');
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible({ timeout: 20_000 });
    expect(await waysBack(page), 'a form without a back link keeps its parent link').toEqual({ bar: 1, page: 0 });
  });
}
