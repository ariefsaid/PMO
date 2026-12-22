import type { Locator, Page } from '@playwright/test';
import { chooseStatus } from './statusFilter';

/**
 * The site report list's "Waiting to validate" view (the validation queue lives there since #3465):
 * opens the view and returns the link of the report whose work order matches `name`.
 */
export async function waitingReportLink(page: Page, name: RegExp): Promise<Locator> {
  await chooseStatus(page, /Waiting to validate/);
  return page.getByTestId('dsr-list').getByRole('link', { name });
}
