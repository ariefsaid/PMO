import { expect, type Locator } from '@playwright/test';
import { waitForFonts } from '../helpers';

/** #3849: a card shows its money short and inside its own cell, and focus opens the full amount. */
export async function expectShortCardMoney(cell: Locator, short: RegExp, full: RegExp) {
  const figure = cell.locator('[title]').filter({ hasText: short }).first();
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure).toHaveAttribute('title', full);
  await waitForFonts(cell.page());
  const [figureBox, cellBox] = [await figure.boundingBox(), await cell.boundingBox()];
  expect(figureBox!.x + figureBox!.width, 'the figure ends inside its card').toBeLessThanOrEqual(cellBox!.x + cellBox!.width);
  await figure.locator('xpath=..').focus();
  await expect(cell.page().getByRole('tooltip')).toHaveText(full);
}
