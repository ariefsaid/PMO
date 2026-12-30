// @e2e-isolation: self-isolated — owns its organisation, items, balances and storekeeper; all of it is deleted in afterAll.
// #2995: a storekeeper finds an item that stands on a late page of the stock list by its tag, opens it, goes Back and stands on the same page.
// The below-level view, which is also one server page now, still lists a material that was never stocked.
import { test, expect } from '@playwright/test';
import { need, ok, serviceClient, uniq } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { addBuilderFilter } from './support/filter-builder';

test.setTimeout(150_000);

const db = serviceClient('JOB-2995');
let orgId = '';
let keeper: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;

test.beforeAll(async () => {
  orgId = need('organisation', await db.from('organizations').insert({ name: `Late page ${uniq()}`, default_currency: 'IDR', default_timezone: 'Asia/Jakarta', built_in_roles_enabled: true }).select('id').single()).id;
  keeper = await createJobRoleUser(db, orgId, 'storekeeper');
  const own = { org_id: orgId };
  const unit = need('unit', await db.from('stock_units').insert({ ...own, code: 'pc', name: 'Piece', whole_only: true }).select('id').single());
  const tag = need('tag', await db.from('stock_tags').insert({ ...own, name: 'Client supplied' }).select('id').single());
  const store = need('store', await db.from('stock_warehouses').insert({ ...own, code: 'MAIN', name: 'Main store', kind: 'central' }).select('id').single());
  ok('keeper', await db.from('stock_warehouse_keepers').insert({ ...own, warehouse_id: store.id, user_id: keeper.id }));
  // Sixty items, 25 on a page. The last thirty carry the tag, so VALVE-60 is on page 3 of the list and on page 2 of the tag. VALVE-61 was never stocked.
  const items = need('items', await db.from('stock_items').insert(Array.from({ length: 61 }, (_, i) => ({
    ...own, code: `VALVE-${i + 1}`, name: `Valve number ${i + 1}`, unit_id: unit.id, tag_id: i >= 30 && i < 60 ? tag.id : null,
  }))).select('id, code')) as { id: string; code: string }[];
  ok('balances', await db.from('stock_balances').insert(items.filter((x) => x.code !== 'VALVE-61').map((x) => ({ ...own, item_id: x.id, warehouse_id: store.id, qty_on_hand: 5, value_on_hand: 50 }))));
  ok('level', await db.from('stock_reorder_levels').insert({ ...own, item_id: items.find((x) => x.code === 'VALVE-61')!.id, warehouse_id: store.id, reorder_level: 4, set_by: keeper.id }));
});

test.afterAll(async () => {
  await keeper?.remove();
  if (orgId) removeJobOrganization(orgId);
});

test('JOB-2995 a storekeeper finds an item on a late page by its tag, opens it, and Back returns to that page', async ({ page }) => {
  await keeper!.signIn(page);
  await page.goto('/stock');
  await expect(page.getByText('VALVE-1', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('VALVE-60', { exact: true })).toHaveCount(0);

  await addBuilderFilter(page, 'Tag', { option: 'Client supplied' });
  await expect(page.getByText('VALVE-31', { exact: true })).toBeVisible();
  await expect(page.getByText('Showing 1 to 25 of 30')).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('VALVE-60', { exact: true })).toBeVisible();
  await expect(page.getByText('Showing 26 to 30 of 30')).toBeVisible();

  await page.getByRole('link', { name: 'Valve number 60' }).click();
  await expect(page).toHaveURL(/\/stock\/ledger\?item=/);

  await page.goBack();
  await expect(page).toHaveURL(/\/stock\?.*page=2/);
  await expect(page.getByText('VALVE-60', { exact: true })).toBeVisible();
  await expect(page.getByText('Showing 26 to 30 of 30')).toBeVisible();
  await expect(page.getByText('VALVE-31', { exact: true })).toHaveCount(0);
});

test('JOB-2995 the below-level view lists a material that was never stocked, and offers to buy it', async ({ page }) => {
  await keeper!.signIn(page);
  await page.goto('/stock');
  await expect(page.getByText('VALVE-1', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('combobox', { name: 'Views' }).selectOption('below');
  await expect(page.getByText('VALVE-61', { exact: true })).toBeVisible();
  await expect(page.getByText('VALVE-1', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request purchase for VALVE-61' })).toBeVisible();
});
