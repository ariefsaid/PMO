// @e2e-isolation: read-only — opens two menus on seeded routes at a chosen text size; no writes.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';

// The text size enlarges the page with CSS zoom; a menu's position must not be enlarged a second time.
async function opensUnder(page: Page, trigger: Locator, menu: Locator) {
  await trigger.click();
  await expect(menu).toBeVisible();
  await waitForFonts(page);
  const t = (await trigger.boundingBox())!;
  const m = (await menu.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(m.x + m.width - (t.x + t.width)), 'the menu ends under its button').toBeLessThanOrEqual(2);
  expect(m.y - (t.y + t.height), 'the menu starts just under its button').toBeGreaterThanOrEqual(0);
  expect(m.y - (t.y + t.height), 'the menu starts just under its button').toBeLessThanOrEqual(16);
  expect(m.x + m.width, 'the menu stays inside the window').toBeLessThanOrEqual(view.width);
  await page.keyboard.press('Escape');
}

for (const size of ['large', 'larger'] as const) {
  test(`@layout AC-TEXT-SIZE-002: at ${size} text, the Columns menu and the account menu open under their buttons`, async ({ page }) => {
    await page.addInitScript((s) => localStorage.setItem('text-size', s), size);
    await page.setViewportSize({ width: 1867, height: 1124 });
    await signIn(page, 'admin@acme.test');
    await page.goto('/projects?view=table');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', size);
    await opensUnder(page, page.getByTestId('list-columns-button').filter({ visible: true }).first(), page.getByRole('menu', { name: 'Columns' }));
    await opensUnder(page, page.getByRole('button', { name: /account menu/i }), page.getByRole('menu', { name: /account menu/i }));
  });
}
