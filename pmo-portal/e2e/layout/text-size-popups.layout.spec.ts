// @e2e-isolation: read-only — opens two menus on seeded routes at a chosen text size; no writes.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';

// The text size enlarges the page with CSS zoom; a menu's position must not be enlarged a second time.
// The Columns menu opens below its button with the right edges level. The account menu sits in the sidebar rail
// since commit 9c81d870e: it opens above its button with the left edges level, and it is wider than the button.
async function opensNextTo(page: Page, trigger: Locator, menu: Locator, placement: 'below-right' | 'above-left') {
  await trigger.click();
  await expect(menu).toBeVisible();
  await waitForFonts(page);
  const t = (await trigger.boundingBox())!;
  const m = (await menu.boundingBox())!;
  const view = page.viewportSize()!;
  if (placement === 'below-right') {
    expect(Math.abs(m.x + m.width - (t.x + t.width)), 'the menu ends under its button').toBeLessThanOrEqual(2);
    expect(m.y - (t.y + t.height), 'the menu starts just under its button').toBeGreaterThanOrEqual(0);
    expect(m.y - (t.y + t.height), 'the menu starts just under its button').toBeLessThanOrEqual(16);
  } else {
    expect(Math.abs(m.x - t.x), 'the menu starts level with its button').toBeLessThanOrEqual(2);
    expect(t.y - (m.y + m.height), 'the menu ends just above its button').toBeGreaterThanOrEqual(0);
    expect(t.y - (m.y + m.height), 'the menu ends just above its button').toBeLessThanOrEqual(16);
  }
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
    await opensNextTo(page, page.getByTestId('list-columns-button').filter({ visible: true }).first(), page.getByRole('menu', { name: 'Columns' }), 'below-right');
    await opensNextTo(page, page.getByRole('button', { name: /account menu/i }), page.getByRole('menu', { name: /account menu/i }), 'above-left');
  });
}
