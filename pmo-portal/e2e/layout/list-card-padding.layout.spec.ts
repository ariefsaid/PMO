// @e2e-isolation: read-only — layout measurements on seeded routes; no writes.
import { test, expect, type Page } from '@playwright/test';
import { openAppPath, signIn, waitForFonts } from '../helpers';

// Only tables, lists and cards run to the edge of the shared list card. A label, a field or a sentence keeps the
// card's side padding on every tab, also when the page itself sets none.
const PATHS = ['/crews', '/crews?view=roster', '/crews?view=attendance', '/crews?view=tools', '/crews?view=manpower', '/clearance'];

const touchingEdge = (page: Page) => page.evaluate(() => [...document.querySelectorAll('main [data-testid="list-page-slot"]')].flatMap((slot) => {
  const card = (slot.closest('[data-slot="card"]') ?? slot.parentElement!).getBoundingClientRect();
  return [...slot.querySelectorAll<HTMLElement>('label, input, select, textarea, button, p, h2, h3, [role="combobox"]')]
    .filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('.sr-only, [class*="overflow-x-auto"]'))
    .filter((el) => {
      const box = el.getBoundingClientRect();
      // A block fills its padded parent, so its text start is what the reader sees.
      const inset = parseFloat(getComputedStyle(el).paddingLeft) * (el.matches('p, h2, h3, label') ? 1 : 0);
      return box.width > 1 && box.left >= card.left - 1 && box.left + inset - card.left < 8;
    })
    .map((el) => `${el.tagName} ${(el.innerText || el.getAttribute('aria-label') || el.id).slice(0, 40)}`);
}));

for (const width of [1440, 390]) {
  test(`@layout list card: nothing but tables, lists and cards touches the edge on the Crews tabs and Clearance @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, 'admin@acme.test');
    for (const path of PATHS) {
      await openAppPath(page, path);
      await expect(page.locator('main [data-testid="list-page-slot"]').first()).toBeAttached({ timeout: 20_000 });
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      await waitForFonts(page);
      expect(await touchingEdge(page), path).toEqual([]);
    }
  });
}
