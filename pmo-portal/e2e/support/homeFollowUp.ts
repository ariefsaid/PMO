import { expect, type Locator, type Page } from '@playwright/test';

/** The mixed Home queue has tabs. A single group uses a plain list. */
export async function showHomeFollowUp(page: Page, plainContent: Locator): Promise<void> {
  const tab = page.getByTestId('waits-on-you').getByRole('tab', { name: /^Follow-up work\b/i });
  await expect(tab.or(plainContent).first()).toBeVisible({ timeout: 15_000 });
  if (await tab.isVisible()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
}
