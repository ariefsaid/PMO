import { expect, type Page } from '@playwright/test';

/** The cost ledger is not drawn under the breakdown. A person opens it with the link under the breakdown. */
export async function openCostLedger(page: Page) {
  await page.getByTestId('wo-cost-ledger-open').click();
  await expect(page.locator('#work-order-cost-ledger')).toBeVisible({ timeout: 30_000 });
}
