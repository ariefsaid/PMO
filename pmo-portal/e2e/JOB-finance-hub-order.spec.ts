// @e2e-isolation: self-isolated — this journey only opens the invoice form and creates no records.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('Finance reads its waiting block before starting a new invoice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'finance@acme.test');
  await page.goto('/finance');

  const waiting = page.getByTestId('finance-hub-waiting');
  await expect(waiting).toBeVisible();
  await expect(waiting.locator('h2')).toBeVisible();
  const areas = page.getByRole('region', { name: /finance areas|area keuangan/i });
  await expect(areas).toBeVisible();
  expect(await waiting.evaluate((element, figureAreas) => Boolean(element.compareDocumentPosition(figureAreas as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await areas.elementHandle())).toBe(true);

  const action = page.getByRole('button', { name: /new invoice|faktur baru|invoice baru|buat invoice/i });
  await expect(action).toBeVisible();
  await expect(action.locator('..')).toHaveCSS('position', 'fixed');
  await action.click();
  await expect(page.getByRole('dialog', { name: /new invoice|faktur baru|invoice baru/i })).toBeVisible();
});
