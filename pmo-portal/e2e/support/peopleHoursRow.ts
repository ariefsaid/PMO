import { expect, type Locator, type Page } from '@playwright/test';

/**
 * "Hours by person" on a site report is a table folded under its total (it opens by itself when a day needs a
 * decision). Opens it, waiting for the figures to load.
 */
export async function showPeopleHours(page: Page): Promise<void> {
  const show = page.getByTestId('dsr-people-hours').getByRole('button', { name: 'Show' });
  await expect(show).toBeVisible({ timeout: 20_000 });
  await show.click();
}

/** One worker's table row in "Hours by person" (the name cell carries the test id). */
export function peopleHoursRow(page: Page, workerId: string): Locator {
  return page.getByTestId('dsr-people-hours').getByRole('row').filter({ has: page.getByTestId(`dsr-people-row-${workerId}`) });
}

/** The hours the table shows as standing for the worker (the second column). */
export function standingHours(row: Locator): Locator {
  return row.getByRole('cell').nth(1);
}

/** Opens the row's menu and picks "Add second record". */
export async function openAddSecondRecord(page: Page, row: Locator): Promise<void> {
  await row.getByRole('button', { name: /^Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Add second record' }).click();
}
