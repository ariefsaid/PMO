import { expect, type Locator } from '@playwright/test';
import { waitForFonts } from '../helpers';

/** #3849: a card shows its money short and inside its own cell, and focus opens the full amount. */
export async function expectShortCardMoney(cell: Locator, short: RegExp, full: RegExp) {
  const exact = cell.getByRole('button', { name: full });
  const figure = exact.locator('[aria-hidden="true"]').filter({ hasText: short });
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await waitForFonts(cell.page());
  const [figureBox, cellBox] = [await figure.boundingBox(), await cell.boundingBox()];
  expect(figureBox!.x + figureBox!.width, 'the figure ends inside its card').toBeLessThanOrEqual(cellBox!.x + cellBox!.width);
  await exact.focus();
  await expect(cell.page().getByRole('tooltip')).toHaveText(full);
}
