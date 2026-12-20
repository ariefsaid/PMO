// @e2e-isolation: self-isolated — a disposable storekeeper, warehouse and item are unique to this journey and its posted rows are cleaned up.
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, runSuffix, userClient } from './support/stockFixture';
import { chooseItem } from './support/stockUi';

test.setTimeout(180_000);

test('a storekeeper corrects a format and retries a lost receipt response without a duplicate', async ({ page }) => {
  const suffix = runSuffix();
  const admin = await userClient('admin@acme.test');
  const service = serviceClient('JOB-E07-retry');
  const keeper = await roleJobUser(service, 'storekeeper', runId('e07-retry'));
  const item = await makeItem(admin, suffix, 'ITR');
  const site = await makeWarehouse(admin, suffix, 'SITE', 'site');
  await keeperOf(admin, site.id, keeper.id);
  const requestIds: string[] = [];
  try {
    await keeper.signIn(page);
    await page.goto('/stock/new/receive');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(site.name));
    await chooseItem(page, item.code);
    const quantity = page.getByLabel(/^Quantity/);
    await quantity.fill('0');
    await page.getByLabel(/^Unit cost/).fill('25');
    const primary = page.getByRole('button', { name: 'Receive 1 item' });
    await expect(primary).toBeEnabled();
    await primary.click();
    await expect(quantity).toHaveAttribute('aria-invalid', 'true');
    await quantity.fill('4');
    await page.route('**/rest/v1/rpc/create_stock_document', async (route) => {
      requestIds.push(route.request().postDataJSON().p_client_request_id);
      if (requestIds.length === 1) {
        const response = await route.fetch();
        expect(response.ok()).toBeTruthy();
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Connection lost' }) });
      } else await route.continue();
    });
    await primary.click();
    await page.getByRole('dialog', { name: 'Post this receipt?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: /connection lost.*input is kept/i })).toBeVisible();
    await expect(quantity).toHaveValue('4');
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    expect(requestIds).toHaveLength(2);
    expect(requestIds[1]).toBe(requestIds[0]);
    const { data, error } = await service.from('stock_documents').select('id').eq('warehouse_id', site.id).eq('kind', 'receive');
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  } finally {
    sqlAsOwner(`delete from stock_ledger where document_id in (select id from stock_documents where warehouse_id = '${site.id}'); delete from stock_document_lines where document_id in (select id from stock_documents where warehouse_id = '${site.id}'); delete from stock_documents where warehouse_id = '${site.id}'; delete from stock_balances where warehouse_id = '${site.id}'; delete from stock_warehouse_keepers where warehouse_id = '${site.id}';`);
    await service.from('stock_warehouses').delete().eq('id', site.id);
    await service.from('stock_items').delete().eq('id', item.id);
    await service.from('stock_units').delete().eq('code', `E2E-U${suffix}`);
    await keeper.cleanup();
  }
});
