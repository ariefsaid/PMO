// @e2e-isolation: serial — sets the organisation-wide handover scope and proof timing, which every stock journey reads; both are restored in finally.
/** JOB-F23 — the organisation wants the signed paper before an issue posts: the storekeeper's entry is kept as a draft with the upload open,
 *  and after the paper is attached the same draft posts and the stock goes down. */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { exactly, pickComboboxOption } from '../helpers';
import { roleJobUser } from '../support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, makeWorkItem, postReceive, runSuffix, userClient, SEED_PROJECT_ID, SEED_PROJECT_NAME } from '../support/stockFixture';
import { chooseItem } from '../support/jobStock';

test.setTimeout(180_000);

test('JOB-F23 an issue without the signed paper waits as a draft, and posts once the storekeeper attaches it', async ({ page }) => {
  const svc = serviceClient('JOB-F23');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const storekeeper = await roleJobUser(svc, 'storekeeper', runId('f23-sk'));
  const project = need('project', await svc.from('projects').select('org_id').eq('id', SEED_PROJECT_ID).single());
  const before = need('settings', await svc.from('organizations').select('stock_handover_scope, stock_proof_timing').eq('id', project.org_id).single());
  let itemId = '';
  let warehouseId = '';
  let workId = '';
  try {
    const item = await makeItem(admin, sfx, 'F23');
    itemId = item.id;
    const store = await makeWarehouse(admin, sfx, 'F23', 'central');
    warehouseId = store.id;
    const work = await makeWorkItem(admin, sfx);
    workId = work.id;
    await postReceive(admin, store.id, item.id, '10', '25');
    await keeperOf(admin, store.id, storekeeper.id);
    ok('scope', await admin.rpc('set_stock_handover_scope', { p_scope: 'transfers_and_issues' }));
    ok('timing', await admin.rpc('set_stock_proof_timing', { p_timing: 'before_posting' }));

    await storekeeper.signIn(page);
    await page.goto('/stock/new/issue');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(store.name));
    await pickComboboxOption(page, page, /^Project/, exactly(SEED_PROJECT_NAME), SEED_PROJECT_NAME);
    await pickComboboxOption(page, page, /^Work item/, exactly(`${work.item_code} - ${work.description}`));
    await chooseItem(page, item.code);
    await page.getByLabel(/^Quantity/).fill('4');
    await page.getByRole('button', { name: 'Post issue' }).click();
    await page.getByRole('dialog', { name: 'Post this issue?' }).getByRole('button', { name: 'Post', exact: true }).click();

    // The entry is not lost: the same document opens as a draft, with the upload ready.
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await expect(page.getByText('Draft', { exact: true }).first()).toBeVisible();
    await page.getByLabel('Choose file').setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await page.getByRole('button', { name: 'Upload attachment' }).click();
    await expect(page.getByRole('button', { name: 'signed.pdf' })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Post', exact: true }).click();
    await page.getByRole('alertdialog', { name: 'Post this stock document?' }).getByRole('button', { name: 'Post', exact: true }).click();

    await expect.poll(async () => need('documents', await svc.from('stock_documents').select('status').eq('warehouse_id', store.id).eq('kind', 'issue')), { timeout: 20_000 })
      .toEqual([{ status: 'Posted' }]);
    expect(Number(need('balance', await svc.from('stock_balances').select('qty_on_hand').eq('item_id', item.id).eq('warehouse_id', store.id).single()).qty_on_hand)).toBe(6);
  } finally {
    ok('scope back', await admin.rpc('set_stock_handover_scope', { p_scope: before.stock_handover_scope }));
    ok('timing back', await admin.rpc('set_stock_proof_timing', { p_timing: before.stock_proof_timing }));
    if (itemId && warehouseId) {
      sqlAsOwner(`delete from stock_ledger where item_id = '${itemId}'; delete from stock_balances where item_id = '${itemId}'; delete from stock_document_lines where item_id = '${itemId}';`);
      sqlAsOwner(`delete from stock_document_files where document_id in (select id from stock_documents where warehouse_id = '${warehouseId}'); delete from stock_documents where warehouse_id = '${warehouseId}'; delete from stock_warehouse_keepers where warehouse_id = '${warehouseId}';`);
      ok('location cleanup', await svc.from('stock_warehouses').delete().eq('id', warehouseId));
      ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
    }
    if (workId) ok('work item cleanup', await svc.from('boq_items').delete().eq('id', workId));
    await storekeeper.cleanup();
  }
});
