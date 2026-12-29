// @e2e-isolation: read-only — signs in as the seeded Executive and folds a menu group; the choice lives in this browser's storage only, no data writes.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';

test('AC-NAV-FOLD-001: an Executive folds Finance by its row, the choice survives a reload, and the label opens it again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'exec@acme.test');
  await page.goto('/projects');
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  const finance = nav.getByRole('button', { name: 'Finance', exact: true });
  const receivables = nav.getByRole('link', { name: 'Receivables' });
  await expect(finance).toHaveAttribute('aria-expanded', 'true');
  await expect(receivables).toBeVisible();
  await waitForFonts(page);

  // The blank middle of the row, not the label and not the arrow.
  const box = (await finance.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(finance).toHaveAttribute('aria-expanded', 'false');
  await expect(receivables).toBeHidden();

  await page.reload();
  await expect(nav.getByRole('button', { name: 'Finance', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'Receivables' })).toBeHidden();

  await nav.getByRole('button', { name: 'Finance', exact: true }).getByText('Finance').click();
  await expect(nav.getByRole('button', { name: 'Finance', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await nav.getByRole('link', { name: 'Receivables' }).click();
  await expect(page).toHaveURL(/\/finance\/receivables/);
  await expect(nav.getByRole('link', { name: 'Receivables' })).toHaveAttribute('aria-current', 'page');
});

test('AC-NAV-FOLD-002: a click on a partly covered menu item opens its page, and the menu stays where the person scrolled it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'exec@acme.test', { goto: '/projects' });
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  const list = page.locator('[data-rail-scroll-region]');
  const more = nav.getByRole('button', { name: 'More below' });
  await expect(more).toBeVisible();
  await waitForFonts(page);

  // The saved views load when the end of the list shows. The menu must not go back to the current page then.
  await list.hover();
  await page.mouse.wheel(0, 5000);
  await expect(nav.getByRole('link', { name: 'Delivery projects' })).toBeAttached();
  // Two frames: a return to the current page would be drawn by then.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(nav.getByRole('link', { name: 'My Views', exact: true })).toBeInViewport();

  // Show the upper 12px of Leave above the button, then press and release the mouse there.
  const leave = nav.getByRole('link', { name: 'Leave', exact: true });
  await list.evaluate((region) => { region.scrollTop = 0; });
  await expect(more).toBeVisible();
  const foot = (await more.boundingBox())!.y;
  await leave.evaluate((link, top) => { link.closest('[data-rail-scroll-region]')!.scrollTop += link.getBoundingClientRect().top - top; }, foot - 12);
  await expect.poll(async () => Math.round(foot - (await leave.boundingBox())!.y)).toBe(12);
  const box = (await leave.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 6);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page).toHaveURL(/\/leave$/);
});
