// @e2e-isolation: self-isolated — its own organisation, a Storekeeper, a Project Manager who maintains the catalogue, a store and a unit; two browser contexts so the keeper's form stays open; deletes the organisation and its users in finally.
// JOB-2793 (warehouse keeper): the goods in front of the keeper are not in the catalogue, and a keeper may not add items. Goal: they ask for the item from the receive form
// and keep the form; the Project Manager opens the notice and adds the item; the keeper searches again and picks it on the same line.
// Not run by its author: browser suites run on the test box.
import { test, expect } from '@playwright/test';
import { need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { exactly, pickComboboxOption } from './helpers';

test.setTimeout(180_000);

test('JOB-2793 a warehouse keeper asks for a missing item from the receive form, and picks it on the same form once it is added', async ({ browser }) => {
  const db = serviceClient('JOB-2793 keeper');
  const must = need('JOB-2793 keeper');
  const suffix = crypto.randomUUID().slice(0, 8);
  const itemName = `PVC pipe ${suffix}`;
  const storeName = `Central store ${suffix}`;
  const org = must('organisation', await db.from('organizations').insert({ name: `Missing item ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const keeper = await createJobRoleUser(db, org.id, 'storekeeper');
  const maintainer = await createJobRoleUser(db, org.id, 'project_manager');
  const keeperContext = await browser.newContext();
  const maintainerContext = await browser.newContext();

  try {
    const store = must('store', await db.from('stock_warehouses').insert({ org_id: org.id, code: `MAIN-${suffix}`, name: storeName, kind: 'central' }).select('id').single());
    must('keeper of the store', await db.from('stock_warehouse_keepers').insert({ org_id: org.id, warehouse_id: store.id, user_id: keeper.id }).select('user_id'));
    const unit = must('unit', await db.from('stock_units').insert({ org_id: org.id, code: 'pc', name: 'Piece', whole_only: true }).select('id').single());
    must('another item', await db.from('stock_items').insert({ org_id: org.id, code: `CEM-${suffix}`, name: 'Cement', unit_id: unit.id }).select('id').single());

    // 1. The keeper fills the receipt and searches for an item that is not in the catalogue.
    const mine = await keeperContext.newPage();
    await keeper.signIn(mine);
    await mine.goto('/stock/new/receive');
    await pickComboboxOption(mine, mine, /^Warehouse/, exactly(storeName));
    await mine.getByLabel(/^Quantity/).fill('12');
    await mine.getByLabel(/^Unit cost/).fill('25');
    const item = mine.getByRole('combobox', { name: /^Item/ });
    const search = mine.getByRole('combobox', { name: /^search /i });
    await item.click();
    await search.fill(itemName);
    await expect(mine.getByText(`No item matches "${itemName}"`)).toBeVisible({ timeout: 20_000 });
    await expect(mine.getByRole('button', { name: /as a new item/ })).toHaveCount(0);

    // 2. One tap sends the request; the form is as it was and nothing is added to the catalogue.
    await mine.getByRole('button', { name: `Ask for "${itemName}" to be added` }).click();
    await expect(mine.getByTestId('material-request-sent')).toBeVisible({ timeout: 20_000 });
    await expect(search).toHaveValue(itemName);
    await mine.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(mine.getByLabel(/^Quantity/)).toHaveValue('12');
    await expect(mine.getByRole('combobox', { name: /^Warehouse/ })).toContainText(storeName);
    expect((await db.from('stock_items').select('id').eq('org_id', org.id).eq('name', itemName)).data ?? []).toHaveLength(0);
    const stored = must('notice', await db.from('notifications').select('owner_id, body').eq('org_id', org.id).eq('metadata->>kind', 'missing_material'));
    expect(stored.map((n) => n.owner_id)).toEqual([maintainer.id]);
    expect(stored[0].body).toContain('(for Receive goods)');

    // 3. The maintainer opens the notice and adds the item from the form that already holds its name.
    const theirs = await maintainerContext.newPage();
    await maintainer.signIn(theirs);
    await theirs.getByRole('button', { name: /notifications/i }).click();
    await theirs.getByRole('button', { name: /missing material requested/i }).click();
    const form = theirs.getByRole('dialog');
    await expect(form.getByLabel(/^name/i)).toHaveValue(itemName, { timeout: 20_000 });
    await form.getByLabel(/^code/i).fill(`PVC-${suffix}`);
    await form.getByLabel(/^unit/i).selectOption({ label: 'Piece (pc)' });
    await form.getByRole('button', { name: 'Create item' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });

    // 4. On the form that never left the screen, the keeper searches again, picks the item and can post the receipt.
    await item.click();
    await search.fill(itemName);
    await mine.getByRole('option', { name: new RegExp(itemName) }).click({ timeout: 20_000 });
    await expect(item).toContainText(itemName);
    await expect(mine.getByLabel(/^Quantity/)).toHaveValue('12');
    await expect(mine.getByRole('button', { name: 'Receive 1 item', exact: true })).toBeEnabled();
  } finally {
    await keeperContext.close();
    await maintainerContext.close();
    removeJobOrganization(org.id);
    await maintainer.remove();
    await keeper.remove();
  }
});
