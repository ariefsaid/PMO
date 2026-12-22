import { expect, type Page } from '@playwright/test';

/** The cost ledger is not drawn under the breakdown. A person opens it with the link under the breakdown. */
export async function openCostLedger(page: Page) {
  await page.getByTestId('wo-cost-ledger-open').click();
  await expect(page.locator('#work-order-cost-ledger')).toBeVisible({ timeout: 30_000 });
}

/** A reader without prices opens the ledger with "Open cost records". Everyone else uses the link under the breakdown. */
export async function openCostLedgerIfOffered(page: Page) {
  const link = page.getByTestId('wo-cost-ledger-open').or(page.getByRole('link', { name: 'Open cost records', exact: true }));
  const ledger = page.locator('#work-order-cost-ledger');
  await expect(link.or(ledger)).toBeVisible({ timeout: 30_000 });
  if (await link.isVisible()) await link.click();
  await expect(ledger).toBeVisible({ timeout: 30_000 });
}
