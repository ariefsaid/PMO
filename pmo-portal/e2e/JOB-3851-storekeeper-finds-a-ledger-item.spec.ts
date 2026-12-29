// @e2e-isolation: self-isolated — creates its own disposable storekeeper login, two items and one site store per run, and deletes all owned rows in finally.
/** #3851: the Storekeeper finds the entries of one item in the stock ledger by the item's code. */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, postReceive, runSuffix, userClient } from './support/stockFixture';

test.setTimeout(120_000);

test('JOB-3851 the storekeeper finds one item in the stock ledger', async ({ page }) => {
  const svc = serviceClient('JOB-3851-ledger');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const keeper = await roleJobUser(svc, 'storekeeper', runId('ledger-sk'));
  const items: { id: string; code: string; unitId: string }[] = [];
  const docs: string[] = [];
  let storeId = '';
  try {
    const store = await makeWarehouse(admin, sfx, 'LED', 'site');
    storeId = store.id;
    await keeperOf(admin, store.id, keeper.id);
    for (const tag of ['A', 'B']) {
      const item = await makeItem(admin, `${sfx}${tag}`, 'LED');
      items.push({ id: item.id, code: item.code, unitId: need('unit', await svc.from('stock_items').select('unit_id').eq('id', item.id).single()).unit_id });
      docs.push(await postReceive(admin, store.id, item.id, '5'));
    }
    await keeper.signIn(page);
    await page.goto(`/stock/ledger?warehouse=${store.id}`);
    const row = (code: string) => page.getByRole('row').filter({ hasText: code });
    await expect(row(items[0].code)).toHaveCount(1, { timeout: 30_000 });
    await expect(row(items[1].code)).toHaveCount(1);
    const search = page.getByRole('searchbox', { name: 'Search document or item' });
    await search.fill(items[1].code);
    await expect(row(items[0].code)).toHaveCount(0);
    await expect(row(items[1].code)).toHaveCount(1);
    await search.fill('');
    await expect(row(items[0].code)).toHaveCount(1);
  } finally {
    if (docs.length) {
      const list = docs.map((id) => `'${id}'`).join(',');
      sqlAsOwner(`delete from stock_ledger where document_id in (${list}); delete from stock_document_lines where document_id in (${list}); delete from stock_documents where id in (${list});`);
    }
    if (storeId) {
      sqlAsOwner(`delete from stock_balances where warehouse_id = '${storeId}'; delete from stock_warehouse_keepers where warehouse_id = '${storeId}';`);
      ok('store cleanup', await svc.from('stock_warehouses').delete().eq('id', storeId));
    }
    for (const item of items) {
      ok('item cleanup', await svc.from('stock_items').delete().eq('id', item.id));
      ok('unit cleanup', await svc.from('stock_units').delete().eq('id', item.unitId));
    }
    await keeper.cleanup();
  }
});
