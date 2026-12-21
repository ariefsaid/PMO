// @e2e-isolation: self-isolated — this journey only opens the invoice form and creates no records.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';

test('Finance reads its key figure cards first, then what waits, before starting a new invoice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'finance@acme.test');
  await page.goto('/finance');
  await waitForFonts(page);

  // Story 11.3: the key figure cards open the page, above the waiting block.
  const areas = page.getByRole('region', { name: /finance areas|area keuangan/i });
  await expect(areas).toBeVisible();
  const waiting = page.getByTestId('finance-hub-waiting');
  await expect(waiting).toBeVisible();
  await expect(waiting.locator('h2')).toBeVisible();
  const areasBox = (await areas.boundingBox())!;
  const waitingBox = (await waiting.boundingBox())!;
  expect(areasBox.y).toBeLessThan(waitingBox.y);
  // The cards start above the fold.
  expect(areasBox.y).toBeLessThan(844);

  const action = page.getByRole('button', { name: /new invoice|faktur baru|invoice baru|buat invoice/i });
  await expect(action).toBeVisible();
  await expect(action.locator('..')).toHaveCSS('position', 'fixed');
  await action.click();
  await expect(page.getByRole('dialog', { name: /new invoice|faktur baru|invoice baru/i })).toBeVisible();
});
