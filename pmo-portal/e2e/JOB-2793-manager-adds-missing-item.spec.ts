// @e2e-isolation: self-isolated — its own organisation, a Project Manager who keeps its one store, a unit and one similar item; deletes the organisation, its posted receipt and the user in finally.
// JOB-2793 (stock manager): the goods in front of them are not in the catalogue, and they may add items. Goal: they add the item from the receive form, carry on, and post the
// receipt with it. Outcome: the store holds the received quantity of the new item.
// Not run by its author: browser suites run on the test box.
import { test, expect } from '@playwright/test';
import { need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { exactly, pickComboboxOption } from './helpers';

test.setTimeout(120_000);

test('JOB-2793 a stock manager adds a missing item from the receive form and posts the receipt with it', async ({ page }) => {
  const db = serviceClient('JOB-2793 manager');
  const must = need('JOB-2793 manager');
  const suffix = crypto.randomUUID().slice(0, 8);
  const itemCode = `CEM-NEW-${suffix}`;
  const similarCode = `CEM-OLD-${suffix}`;
  const storeName = `Central store ${suffix}`;
  const org = must('organisation', await db.from('organizations').insert({ name: `New item ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const manager = await createJobRoleUser(db, org.id, 'project_manager');

  try {
    const store = must('store', await db.from('stock_warehouses').insert({ org_id: org.id, code: `MAIN-${suffix}`, name: storeName, kind: 'central' }).select('id').single());
    must('keeper of the store', await db.from('stock_warehouse_keepers').insert({ org_id: org.id, warehouse_id: store.id, user_id: manager.id }).select('user_id'));
    const unit = must('unit', await db.from('stock_units').insert({ org_id: org.id, code: 'bag', name: 'Bag', whole_only: true }).select('id').single());
    must('a similar item', await db.from('stock_items').insert({ org_id: org.id, code: similarCode, name: 'Cement 50kg', unit_id: unit.id }).select('id').single());

    // 1. The receipt is half filled when the item turns out to be missing.
    await manager.signIn(page);
    await page.goto('/stock/new/receive');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(storeName));
    await page.getByLabel(/^Quantity/).fill('12');
    await page.getByLabel(/^Unit cost/).fill('25');
    const item = page.getByRole('combobox', { name: /^Item/ });
    const search = page.getByRole('combobox', { name: /^search /i });
    await item.click();
    await search.fill('Cement 50 kgs');
    await page.getByRole('button', { name: 'Add "Cement 50 kgs" as a new item' }).click();

    // 2. The list closes and the New item form holds the typed name, with the warning about the similar item. Saving picks the new item on the line.
    const form = page.getByRole('dialog', { name: 'New item' });
    await expect(form.getByLabel(/^Name/)).toHaveValue('Cement 50 kgs', { timeout: 20_000 });
    await expect(search).toHaveCount(0);
    await expect(form.getByText(similarCode)).toBeVisible();
    await form.getByLabel(/^Code/).fill(itemCode);
    await form.getByLabel(/^Unit/).selectOption({ label: 'Bag (bag)' });
    await form.getByRole('button', { name: 'Create item' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });
    await expect(item).toContainText(itemCode, { timeout: 20_000 });
    await expect(page.getByLabel(/^Quantity/)).toHaveValue('12');
    await expect(page.getByRole('combobox', { name: /^Warehouse/ })).toContainText(storeName);

    // 3. The receipt posts with the new item, and the store holds it.
    await page.getByRole('button', { name: 'Receive 1 item', exact: true }).click();
    await page.getByRole('dialog', { name: 'Post this receipt?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    const created = must('new item', await db.from('stock_items').select('id').eq('org_id', org.id).eq('code', itemCode).single());
    const balance = must('balance', await db.from('stock_balances').select('qty_on_hand').eq('warehouse_id', store.id).eq('item_id', created.id).single());
    expect(Number(balance.qty_on_hand)).toBe(12);
  } finally {
    removeJobOrganization(org.id);
    await manager.remove();
  }
});
