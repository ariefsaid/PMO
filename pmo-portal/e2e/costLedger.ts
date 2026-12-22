import { expect, type Page } from '@playwright/test';

/** The cost ledger is not drawn under the breakdown. A person opens it with the link under the breakdown. */
export async function openCostLedger(page: Page) {
  await page.getByTestId('wo-cost-ledger-open').click();
  await expect(page.locator('#work-order-cost-ledger')).toBeVisible({ timeout: 30_000 });
}

/** A reader who may not see the plan has the ledger drawn already. Everyone else opens it with the link. */
export async function openCostLedgerIfOffered(page: Page) {
  const link = page.getByTestId('wo-cost-ledger-open');
  const ledger = page.locator('#work-order-cost-ledger');
  await expect(link.or(ledger)).toBeVisible({ timeout: 30_000 });
  if (await link.isVisible()) await link.click();
  await expect(ledger).toBeVisible({ timeout: 30_000 });
}
