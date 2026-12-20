// @e2e-isolation: self-isolated — owns its organisation, storekeeper, warehouse, items and reorder levels.
import { expect, test } from '@playwright/test';
import { need, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('a storekeeper filters, pages and requests a purchase from the reorder list', async ({ page }) => {
  const db = serviceClient('reorder-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Reorder pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  let keeper: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    keeper = await createJobRoleUser(db, org.id, 'storekeeper');
    const keeperId = keeper.id;
    const unitId = crypto.randomUUID();
    const warehouseId = crypto.randomUUID();
    const ids = Array.from({ length: 51 }, () => crypto.randomUUID());
    const itemValues = ids.map((id, i) => `('${id}', '${org.id}', 'J-${String(i).padStart(2, '0')}', 'Journey item ${String(i).padStart(2, '0')}', '${unitId}')`).join(',');
    const levelValues = ids.map((id) => `('${org.id}', '${id}', '${warehouseId}', 10, '${keeperId}')`).join(',');
    sqlAsOwner(`set local session_replication_role = origin;
      insert into stock_units (id, org_id, code, name) values ('${unitId}', '${org.id}', 'pc', 'Piece');
      insert into stock_warehouses (id, org_id, code, name, kind) values ('${warehouseId}', '${org.id}', 'WH', 'Journey store', 'central');
      insert into stock_items (id, org_id, code, name, unit_id) values ${itemValues};
      insert into stock_reorder_levels (org_id, item_id, warehouse_id, reorder_level, set_by) values ${levelValues};`);
    await keeper.signIn(page);
    await page.goto('/stock/reorder');
    await page.getByRole('searchbox', { name: 'Item' }).fill('Journey');
    await expect(page.getByRole('row', { name: /Journey item 00/ })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('row', { name: /Journey item 50/ })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('button', { name: 'Request purchase for J-00' }).click();
    await expect(page).toHaveURL(/\/procurement\/new\?/);
  } finally {
    try { removeJobOrganization(org.id); } finally { if (keeper) await keeper.remove(); }
  }
});
