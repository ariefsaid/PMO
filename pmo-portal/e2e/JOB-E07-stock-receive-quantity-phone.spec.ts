// @e2e-isolation: self-isolated — unique item, warehouse and keeper; the receipt and fixtures are cleaned up.
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption, waitForFonts } from './helpers';
import { runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, runSuffix, userClient } from './support/stockFixture';
import { chooseItem } from './support/stockUi';

test.setTimeout(180_000);
test.use({ viewport: { width: 390, height: 844 } });

test('a warehouse keeper sees the item unit and receives stock on a phone', async ({ page }) => {
  const suffix = runSuffix();
  const admin = await userClient('admin@acme.test');
  const service = serviceClient('JOB-E07-phone');
  // The isolated storekeeper has the same warehouse keeper access as the requested warehouse role.
  const keeper = await roleJobUser(service, 'storekeeper', runId('e07-phone'));
  const item = await makeItem(admin, suffix, 'IT');
  const site = await makeWarehouse(admin, suffix, 'SITE', 'site');
  await keeperOf(admin, site.id, keeper.id);
  let documentId = '';
  try {
    await keeper.signIn(page);
    await page.goto('/stock/new/receive');
    await waitForFonts(page);
    await pickComboboxOption(page, page, /^Warehouse/, exactly(site.name));
    const quantity = page.getByLabel(/^Quantity/);
    await expect(quantity).toHaveAccessibleDescription(/unit/i);
    await chooseItem(page, item.code);
    await expect(quantity).toHaveAccessibleDescription(new RegExp(`E2E-U${suffix}`));
    for (const control of [page.getByRole('combobox', { name: /^Warehouse/ }), page.getByRole('combobox', { name: /^Item/ }), quantity, page.getByLabel(/^Unit cost/), page.getByRole('button', { name: /Add another line/ }), page.getByRole('button', { name: /^Receive items$/ })]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await quantity.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px');
    await quantity.fill('4');
    const inputBox = await quantity.boundingBox();
    const unitBox = await page.getByText(`E2E-U${suffix}`, { exact: true }).boundingBox();
    expect(inputBox).not.toBeNull();
    expect(unitBox).not.toBeNull();
    expect(inputBox!.x + inputBox!.width).toBeLessThan(unitBox!.x);
    expect(unitBox!.x + unitBox!.width).toBeLessThanOrEqual(390);
    await page.getByLabel(/^Unit cost/).fill('25');
    await page.getByRole('button', { name: /^Receive 1 item$/ }).click();
    await page.getByRole('dialog', { name: 'Post this receipt?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    documentId = page.url().match(/\/stock\/documents\/([0-9a-f-]{36})$/)?.[1] ?? '';
    const header = page.getByTestId('record-header');
    await expect(header.getByRole('heading', { name: 'Receive', exact: true })).toBeVisible();
    await expect(header.getByText('Posted', { exact: true })).toBeVisible();
    await expect(header.getByText('Date', { exact: true })).toBeVisible();
    // The phone balance list renders labelled cards, not the desktop filter builder and table.
    await page.goto('/stock');
    await page.getByRole('searchbox', { name: 'Search items' }).fill(item.code);
    const card = page.getByTestId('dt-card-branch').getByRole('listitem')
      .filter({ hasText: item.code }); // the card's link is the item's name, its code is the line below
    await expect(card.getByText('Warehouse', { exact: true }).locator('+ dd')).toHaveText(site.name);
    await expect(card.getByText('On hand', { exact: true }).locator('+ dd')).toHaveText(`4 E2E-U${suffix}`);
  } finally {
    if (documentId) sqlAsOwner(`delete from stock_ledger where document_id = '${documentId}'; delete from stock_document_lines where document_id = '${documentId}'; delete from stock_documents where id = '${documentId}';`);
    sqlAsOwner(`delete from stock_balances where warehouse_id = '${site.id}'; delete from stock_warehouse_keepers where warehouse_id = '${site.id}';`);
    await service.from('stock_warehouses').delete().eq('id', site.id);
    await service.from('stock_items').delete().eq('id', item.id);
    await service.from('stock_units').delete().eq('code', `E2E-U${suffix}`);
    await keeper.cleanup();
  }
});
