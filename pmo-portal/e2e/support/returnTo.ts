import type { Page } from '@playwright/test';

/** Go back from a record to its list: the breadcrumb link on a wide page, the "Back to …" button on a phone. Only one of them is shown. */
export async function returnTo(page: Page, list: string): Promise<void> {
  await page.getByRole('navigation', { name: /breadcrumb/i }).getByRole('link', { name: new RegExp(`^${list}$`, 'i') })
    .or(page.getByRole('button', { name: `Back to ${list}` })).click();
}
