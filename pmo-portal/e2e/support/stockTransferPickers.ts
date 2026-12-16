import { expect, type Page } from '@playwright/test';
import { exactly, pickComboboxOption } from '../helpers';
import { chooseItem } from './stockUi';

/** Post a stock transfer choosing both warehouses through the searchable pickers (the warehouse fields are comboboxes). */
export async function postTransferViaPickers(page: Page, from: { code: string; name: string }, to: { code: string; name: string }, itemCode: string, qty: string) {
  await page.goto('/stock/new/transfer');
  await pickComboboxOption(page, page, /^From warehouse/, exactly(from.name));
  await pickComboboxOption(page, page, /^To warehouse/, exactly(to.name));
  await chooseItem(page, itemCode);
  await page.getByLabel(/^Quantity/).fill(qty);
  await page.getByRole('button', { name: 'Post stock transfer' }).click();
  await page.getByRole('dialog', { name: 'Post this stock transfer?' }).getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
}
