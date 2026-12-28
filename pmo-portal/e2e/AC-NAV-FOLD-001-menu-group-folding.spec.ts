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
