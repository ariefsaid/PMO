// @e2e-isolation: self-isolated — each journey owns its purchase, and the restock journey also its item and site store; all are deleted afterwards.
/**
 * JOB-E13 — purchasing jobs send `user_job_started`, then `user_job_done` (story 13.3).
 * Finance does the purchasing jobs of docs/jtbd.md §6: PUR-1 (ask suppliers for quotes), PUR-4 (record what arrived)
 * and PUR-8 (act on a restock request). PUR-2 and PUR-3 are checked in serial/JOB-PU4, PUR-5 in AC-816.
 * Needs a production build (E2E_SERVER=build, what CI serves): the dev server mounts twice, so a form that opens sends two starts.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { createProcurementFixture } from './procurement-fixture';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { need, ok, ORG_ID, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { makeItem, makeWarehouse, postReceive, runSuffix, userClient } from './support/stockFixture';

/** The seeded finance@acme.test person. */
const FINANCE_ID = '00000000-0000-0000-0000-0000000000a3';

test.setTimeout(150_000);

test('JOB-E13 PUR-1 Finance asks for quotes on an approved purchase: start, then done', async ({ page }) => {
  const purchase = await createProcurementFixture({ status: 'Approved', title: 'E13-PUR1' });
  const reference = `RFQ-${purchase.code}`;
  try {
    await installJobTap(page);
    await signIn(page, 'finance@acme.test');
    await page.goto(`${purchase.url}/files`);
    await page.getByTestId('ledger-capture-open').click();
    await expect(page.getByTestId('form-capture-rfq')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('rfq-ref-input').fill(reference);
    await expectJobEvents(page, 'PUR-1', ['user_job_started']);
    await page.getByTestId('rfq-save-btn').click();
    await expect(page.getByTestId('procurement-ledger').getByText(reference).first()).toBeVisible({ timeout: 20_000 });
    await expectJobEvents(page, 'PUR-1', ['user_job_started', 'user_job_done']);
  } finally {
    ok('request for quotes cleanup', await serviceClient('JOB-E13').from('rfqs').delete().eq('procurement_id', purchase.id));
    await purchase.cleanup();
  }
});

test('JOB-E13 PUR-4 Finance records what arrived on an order: start, then done', async ({ page }) => {
  // The buyer raised this purchase: a receipt is recorded by the requester, a Project Manager or an Admin.
  const purchase = await createProcurementFixture({ status: 'Ordered', title: 'E13-PUR4', requestedBy: FINANCE_ID, withSupplier: true });
  try {
    await installJobTap(page);
    await signIn(page, 'finance@acme.test');
    await page.goto(purchase.url);
    await page.getByRole('button', { name: 'Record receipt' }).first().click();
    const form = page.getByTestId('form-create-gr');
    await expect(form).toBeVisible({ timeout: 10_000 });
    await form.getByTestId('btn-save-gr').click();
    const confirm = page.getByRole('dialog').filter({ hasText: /Record this goods receipt\?/i });
    await expect(confirm).toBeVisible({ timeout: 10_000 });
    await expectJobEvents(page, 'PUR-4', ['user_job_started']);
    await confirm.getByRole('button', { name: 'Save GR' }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Received', { timeout: 20_000 });
    await expectJobEvents(page, 'PUR-4', ['user_job_started', 'user_job_done']);
  } finally {
    await purchase.cleanup();
  }
});

test('JOB-E13 PUR-8 Finance buys a low-stock item from the reorder list: start, then done', async ({ page }) => {
  const svc = serviceClient('JOB-E13');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  let itemId = '';
  let siteId = '';
  let receiptId = '';
  let purchaseId = '';
  try {
    const item = await makeItem(admin, sfx, 'R');
    itemId = item.id;
    siteId = (await makeWarehouse(admin, sfx, 'RO', 'site')).id;
    receiptId = await postReceive(admin, siteId, itemId, '5', '25');
    ok('reorder level', await admin.rpc('set_stock_reorder_level', { p_warehouse_id: siteId, p_item_id: itemId, p_level: 20, p_quantity: null }));

    await installJobTap(page);
    await signIn(page, 'finance@acme.test');
    await page.goto('/stock/reorder');
    await page.getByRole('searchbox', { name: 'Item' }).fill(item.code);
    await page.getByRole('button', { name: `Request purchase for ${item.code}` }).click();
    await expect(page).toHaveURL(/\/procurement\/new\?/);
    await expect(page.getByLabel(/^title/i)).toHaveValue(new RegExp(item.code));
    await expectJobEvents(page, 'PUR-8', ['user_job_started']);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/procurement\/[0-9a-f-]{36}/, { timeout: 20_000 });
    purchaseId = page.url().match(/\/procurement\/([0-9a-f-]{36})/)![1];
    await expectJobEvents(page, 'PUR-8', ['user_job_started', 'user_job_done']);
    // The saved purchase names the item and the shortfall (20 to hold, 5 on hand).
    const line = need('purchase line', await svc.from('procurement_items').select('name, quantity').eq('org_id', ORG_ID).eq('procurement_id', purchaseId).single());
    expect(line.name).toContain(item.name);
    expect(Number(line.quantity)).toBe(15);
  } finally {
    if (purchaseId) sqlAsOwner(`delete from procurement_items where procurement_id = '${purchaseId}'; delete from procurement_status_events where procurement_id = '${purchaseId}'; delete from procurements where id = '${purchaseId}';`);
    if (receiptId) sqlAsOwner(`delete from stock_ledger where document_id = '${receiptId}'; delete from stock_document_lines where document_id = '${receiptId}'; delete from stock_documents where id = '${receiptId}';`);
    if (siteId) {
      sqlAsOwner(`delete from stock_reorder_levels where warehouse_id = '${siteId}'; delete from stock_balances where warehouse_id = '${siteId}';`);
      ok('location cleanup', await svc.from('stock_warehouses').delete().eq('id', siteId));
    }
    if (itemId) {
      const unitId = need('unit', await svc.from('stock_items').select('unit_id').eq('id', itemId).single()).unit_id;
      ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
      ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    }
  }
});
