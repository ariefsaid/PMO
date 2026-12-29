// @e2e-isolation: self-isolated — owns two storekeeper logins and two uniquely named stores; posts no document and deletes only its own rows in finally.
/**
 * JOB-3845C — a Storekeeper receives goods and types a store that another person keeps.
 * Goal oracle: the picker names that store's keeper, so the Storekeeper knows whom to ask; their own store is still offered.
 */
import { test, expect } from '@playwright/test';
import { ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeWarehouse, runSuffix, userClient } from './support/stockFixture';

test.setTimeout(120_000);

test('JOB-3845C a Storekeeper who types another store reads who keeps it', async ({ page }) => {
  const svc = serviceClient('JOB-3845C');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const otherName = runId('job-3845c-other');
  const mine = await roleJobUser(svc, 'storekeeper', runId('job-3845c-me'));
  const other = await roleJobUser(svc, 'storekeeper', otherName);
  const stores: string[] = [];
  try {
    const own = await makeWarehouse(admin, sfx, 'OWN', 'central');
    stores.push(own.id);
    const theirs = await makeWarehouse(admin, sfx, 'OTH', 'central');
    stores.push(theirs.id);
    await keeperOf(admin, own.id, mine.id);
    await keeperOf(admin, theirs.id, other.id);

    await mine.signIn(page);
    await page.goto('/stock/new/receive');
    await page.getByRole('combobox', { name: /^Warehouse/ }).click();
    const search = page.getByRole('combobox', { name: /^search /i });
    await search.fill(theirs.name);
    await expect(page.getByText(`${theirs.name} is kept by ${otherName}. Only its keeper receives goods here.`, { exact: true })).toBeVisible({ timeout: 30_000 });
    await search.fill(own.name);
    await expect(page.getByRole('listbox').getByRole('option', { name: own.name })).toBeVisible();
  } finally {
    if (stores.length) {
      sqlAsOwner(`delete from stock_warehouse_keepers where warehouse_id in (${stores.map((id) => `'${id}'`).join(',')});`);
      ok('stores cleanup', await svc.from('stock_warehouses').delete().in('id', stores));
    }
    await mine.cleanup();
    await other.cleanup();
  }
});
