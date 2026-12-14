import type { Locator, Page } from '@playwright/test';

/**
 * The site report list's "Waiting to validate" view (the validation queue lives there since #3465):
 * opens the view and returns the link of the report whose work order matches `name`.
 */
export async function waitingReportLink(page: Page, name: RegExp): Promise<Locator> {
  if ((page.viewportSize()?.width ?? 1280) < 640) {
    // On a phone the status views are one select; its option carries the count after the label.
    const status = page.getByRole('combobox', { name: 'Status' });
    const waiting = await status.locator('option', { hasText: /Waiting to validate/ }).first().getAttribute('value');
    await status.selectOption(waiting ?? '');
  } else {
    await page.getByRole('button', { name: /Waiting to validate/ }).first().click();
  }
  return page.getByTestId('dsr-list').getByRole('link', { name });
}
