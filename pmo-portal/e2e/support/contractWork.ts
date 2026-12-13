// The Contract tab mounts its work orders, claims and billing summary only when their slot nears the
// viewport (WhenNearViewport), so a person scrolls down to reach "New claim". This does the same.
// The Activity side panel has its own slot outside the tab panel; it is not the one to wait for.
import { expect, type Page } from '@playwright/test';

/** Scroll the open tab panel until every deferred slot in it has mounted (and at least one exists). */
export async function revealDeferredSlots(page: Page): Promise<void> {
  const slots = page.getByRole('tabpanel').locator('[data-near-viewport]');
  await expect.poll(async () => {
    await page.locator('.main-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    return slots.evaluateAll((els) => els.length > 0 && els.every((el) => el.getAttribute('data-near-viewport') === 'seen'));
  }, { message: 'the tab panel deferred blocks mount once they near the viewport', timeout: 30_000 }).toBe(true);
}

/** Open a project's Contract tab and scroll until the claims slot has mounted. */
export async function openContractWork(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await revealDeferredSlots(page);
}
