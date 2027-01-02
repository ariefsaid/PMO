// @e2e-isolation: self-isolated — unique items, site warehouse and storekeeper login per run; the posted stock ledger is append-only so codes carry a per-run suffix, and the journey deletes what it made.
/** JOB-E07 — the receive form's bottom bar shows from the first paint: the reason names the next missing step
 * (warehouse, then item), the primary names the count ("Receive 2 items") and posts, and a person who cannot post
 * (an Admin viewing as an Engineer) sees the same bar disabled with the reason.
 * Goal oracle: site stock rises by 4 and 2, by the keeper's own receipt. */
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption, signIn } from './helpers';
import { runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, runSuffix, userClient } from './support/stockFixture';
import { chooseItem, expectOnHand } from './support/stockUi';

test.setTimeout(180_000);

test('JOB-E07 the storekeeper reads the bar, picks a warehouse and two items, sees "Receive 2 items" and posts; a non-keeper sees the bar disabled with the reason', async ({ page }) => {
  const sfxA = runSuffix();
  const sfxB = runSuffix();
  const admin = await userClient('admin@acme.test');
  const service = serviceClient('JOB-E07');
  const keeper = await roleJobUser(service, 'storekeeper', runId('e07-sk'));
  const itemA = await makeItem(admin, sfxA, 'ITA');
  const itemB = await makeItem(admin, sfxB, 'ITB');
  const site = await makeWarehouse(admin, sfxA, 'SITE', 'site');
  await keeperOf(admin, site.id, keeper.id);
  const docIds: string[] = [];
  const docId = () => page.url().match(/\/stock\/documents\/([0-9a-f-]{36})$/)?.[1] ?? '';

  try {
    // 1. The bar is on screen before any field is filled: the primary is disabled and the reason names the warehouse.
    await installJobTap(page);
    await keeper.signIn(page);
    await page.goto('/stock/new/receive');
    const primary = page.getByRole('button', { name: /^Receive (items|\d+ items?)$/ });
    const reason = page.getByTestId('form-bar-reason');
    await expect(page.getByTestId('form-bar')).toBeVisible();
    await expect(primary).toBeDisabled();
    await expect(primary).toHaveText('Receive items');
    await expect(reason).toHaveText('Choose a warehouse first');

    // 2. The reason advances to the next missing step once the warehouse is chosen.
    await pickComboboxOption(page, page, /^Warehouse/, exactly(site.name));
    await expect(reason).toHaveText('Choose an item first');
    await expect(primary).toBeDisabled();

    // 3. Two lines are filled; the primary names the result and its count, and no reason shows.
    await chooseItem(page, itemA.code);
    await page.getByLabel(/^Quantity/).fill('4');
    await page.getByLabel(/^Unit cost/).fill('25');
    await page.getByRole('button', { name: /Add another line/ }).click();
    await page.getByRole('combobox', { name: /^Item 2/ }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(itemB.code);
    await page.getByRole('option', { name: new RegExp(itemB.code) }).click();
    await page.getByLabel(/^Quantity 2/).fill('2');
    await page.getByRole('textbox', { name: /^Unit cost.* 2$/ }).fill('15');
    await expect(primary).toHaveText('Receive 2 items');
    await expect(primary).toBeEnabled();
    await expect(reason).toHaveCount(0);

    // 4. The primary posts through the confirmation that names item, quantity and place.
    await expectJobEvents(page, 'CF-SK-1', ['user_job_started']);
    await primary.click();
    await page.getByRole('dialog', { name: 'Post this receipt?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    docIds.push(docId());
    await expectJobEvents(page, 'CF-SK-1', ['user_job_started', 'user_job_done']);

    // 5. Goal: site stock rose by 4 of A and 2 of B, by the keeper's own receipt.
    await expectOnHand(page, site, itemA.code, '4');
    await expectOnHand(page, site, itemB.code, '2');

    // 6. A person who cannot post (an Admin viewing as an Engineer) sees the bar disabled with the reason; pressing it posts nothing.
    await signIn(page, 'admin@acme.test', { goto: '/stock/new/receive' });
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('group', { name: 'View as role' }).getByRole('menuitemradio', { name: 'Engineer' }).click();
    // A full navigation clears the temporary presentation role.
    await expect(page.getByTestId('impersonation-banner')).toContainText('Engineer');
    const viewAsPrimary = page.getByRole('button', { name: /^Receive (items|\d+ items?)$/ });
    await expect(viewAsPrimary).toBeDisabled();
    await expect(page.getByTestId('form-bar-reason')).toHaveText('You are viewing as another role, so nothing can be posted.');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(site.name));
    await expect(viewAsPrimary).toBeDisabled();
    await viewAsPrimary.click({ force: true });
    await expect(page).toHaveURL(/\/stock\/new\/receive$/);
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /return to admin/i }).click();
  } finally {
    for (const id of docIds) sqlAsOwner(`delete from stock_ledger where document_id = '${id}'; delete from stock_document_lines where document_id = '${id}'; delete from stock_documents where id = '${id}';`);
    sqlAsOwner(`delete from stock_balances where warehouse_id = '${site.id}'; delete from stock_warehouse_keepers where warehouse_id = '${site.id}';`);
    await service.from('stock_warehouses').delete().eq('id', site.id);
    await service.from('stock_items').delete().eq('id', itemA.id);
    await service.from('stock_items').delete().eq('id', itemB.id);
    await service.from('stock_units').delete().eq('code', `E2E-U${sfxA}`);
    await service.from('stock_units').delete().eq('code', `E2E-U${sfxB}`);
    await keeper.cleanup();
  }
});
