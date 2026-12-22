import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Show a follow-up row of the home "Waits on you" panel. When decisions also wait, the panel has two tabs and the
 * follow-up rows are drawn only under the second one. The tabs can appear after the first rows, so this looks again
 * until the row is on screen.
 */
export async function showFollowUp(page: Page, row: Locator, timeout = 20_000): Promise<void> {
  const tab = page.getByTestId('waits-on-you').getByRole('tab', { name: /Follow-up work|Tindak lanjut/ }).first();
  await expect(async () => {
    if (await tab.isVisible()) await tab.click({ timeout: 1_000 });
    await expect(row).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout });
}
