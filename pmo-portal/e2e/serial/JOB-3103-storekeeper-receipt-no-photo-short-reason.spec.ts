// @e2e-isolation: serial — turns on the organisation-wide two-step transfer mode and waives the receipt photos for the run, and restores both (one_step, photos required) and removes all owned rows in finally.
/**
 * JOB-3103 — a storekeeper sends a transfer to a work order's site, receives it short with no photo, and gives the shortfall a reason.
 * 1. The sending storekeeper picks the destination: the site supervisor of its work order is already the receiver.
 * 2. The receiving storekeeper counts 2 of 3, confirms the receipt with no photo (the organisation waived them), and the transfer waits on the shortfall.
 * 3. Goal: the storekeeper picks "Damaged" from the reason list, sends the shortfall back, and the transfer closes with the reason on record.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, postReceive, runSuffix, userClient } from '../support/stockFixture';
import { ADMIN_SEED_EMAIL, transferMode } from '../support/transferJourney';
import { chooseOption } from '../helpers';

test.setTimeout(240_000);

test('JOB-3103 storekeeper receives a transfer short with no photo and picks the shortfall reason from the list', async ({ page }) => {
  const svc = serviceClient('JOB-3103');
  const admin = await userClient(ADMIN_SEED_EMAIL);
  const sfx = runSuffix();
  const run = runId('3103');
  const sender = await roleJobUser(svc, 'storekeeper', runId('3103-send'));
  const receiver = await roleJobUser(svc, 'storekeeper', runId('3103-recv'));
  const supervisorRun = runId('3103-sup');
  const supervisor = await roleJobUser(svc, 'site_supervisor', supervisorRun);
  const before = await transferMode(svc);
  const photosBefore = need('photo rule', await svc.from('organizations').select('stock_receipt_photos_required').eq('id', ORG_ID).single()).stock_receipt_photos_required as boolean;
  let projectId = '';
  let workOrderId = '';
  let itemId = '';
  let unitId = '';
  let sourceId = '';
  let destId = '';
  let receiptId = '';
  let transferId = '';
  try {
    const item = await makeItem(admin, sfx, 'J3103');
    itemId = item.id;
    unitId = (need('item unit', await svc.from('stock_items').select('unit_id').eq('id', itemId).single()).unit_id as string);
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single()).id;
    const source = await makeWarehouse(admin, sfx, 'CEN', 'central');
    sourceId = source.id;
    const dest = await makeWarehouse(admin, sfx, 'SITE', 'site', projectId);
    destId = dest.id;
    await keeperOf(admin, source.id, sender.id);
    await keeperOf(admin, dest.id, receiver.id);
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} site work`, status: 'Issued', issued_at: new Date().toISOString(),
      order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD', site_warehouse_id: dest.id, responsible_person_id: supervisor.id,
    }).select('id').single()).id;
    receiptId = await postReceive(admin, source.id, item.id, '5', '20');
    ok('two-step', await admin.rpc('set_stock_transfer_mode', { p_mode: 'two_step' }));
    ok('photos waived', await admin.rpc('set_stock_receipt_photos_required', { p_required: false }));

    // 1. The sender chooses the destination; the work order's site supervisor is already the receiver.
    await sender.signIn(page);
    await page.goto('/stock/transfers/new');
    await chooseOption(page, page, /From warehouse/, `${source.code} - ${source.name}`, source.name);
    await chooseOption(page, page, /To warehouse/, `${dest.code} - ${dest.name}`, dest.name);
    await expect(page.getByRole('combobox', { name: /Receiver/ })).toContainText(supervisorRun, { timeout: 15_000 });
    await page.getByRole('combobox', { name: /^Item/ }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(item.code);
    await page.getByRole('option', { name: new RegExp(item.code) }).click();
    await page.getByRole('textbox', { name: /^Quantity/ }).fill('3');
    await page.getByRole('button', { name: 'Send stock transfer' }).click();
    const confirm = page.getByRole('dialog', { name: 'Send this transfer?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Send transfer', exact: true }).click();
    await expect(page.getByText('In transit').first()).toBeVisible({ timeout: 20_000 });
    transferId = page.url().split('/').pop() ?? '';
    expect(transferId).toMatch(/^[0-9a-f-]{36}$/);

    // 2. The site storekeeper counts 2 of 3 and confirms the receipt with no photo.
    await receiver.signIn(page);
    await page.goto(`/stock/transfers/${transferId}`);
    await page.getByRole('textbox', { name: /^Counted/ }).fill('2');
    await page.getByRole('textbox', { name: /^Accepted/ }).fill('2');
    await page.getByRole('checkbox', { name: 'Confirm the handover in PMO now' }).click();
    await expect(page.getByText('Photo of the goods (optional)')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(page.getByRole('region', { name: 'Shortfalls' })).toBeVisible({ timeout: 20_000 });

    // 3. Goal: the reason comes from the list; no outcome is open until one is chosen, and the transfer closes with it on record.
    await expect(page.getByRole('button', { name: 'Send back' })).toBeDisabled();
    await page.getByRole('combobox', { name: /Why is it short/ }).selectOption({ label: 'Damaged' });
    await page.getByRole('button', { name: 'Send back' }).click();
    await expect(page.getByRole('region', { name: 'Summary' })).toContainText('Closed', { timeout: 20_000 });
    await expect(page.getByText(/Damaged/).first()).toBeVisible();
    const line = need('shortfall line', await svc.from('stock_transfer_lines').select('short_reason_code, short_resolution').eq('transfer_id', transferId).single());
    expect(line).toMatchObject({ short_reason_code: 'damaged', short_resolution: 'returned' });
  } finally {
    if (transferId) {
      sqlAsOwner(`
        delete from stock_handover_confirmations where transfer_id = '${transferId}';
        delete from stock_transfer_lines where transfer_id = '${transferId}';
        delete from stock_transfers where id = '${transferId}';
      `);
    }
    if (itemId) {
      sqlAsOwner(`
        delete from stock_ledger where item_id = '${itemId}';
        delete from stock_balances where item_id = '${itemId}';
        delete from stock_document_lines where item_id = '${itemId}';
      `);
    }
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    const whIds = [sourceId, destId].filter(Boolean);
    if (whIds.length) {
      const list = whIds.map((id) => `'${id}'`).join(',');
      sqlAsOwner(`
        delete from stock_documents where warehouse_id in (${list}) or to_warehouse_id in (${list})${receiptId ? ` or id = '${receiptId}'` : ''};
        delete from stock_warehouse_keepers where warehouse_id in (${list});
      `);
      ok('warehouses cleanup', await svc.from('stock_warehouses').delete().in('id', whIds));
    }
    await admin.rpc('set_stock_receipt_photos_required', { p_required: photosBefore });
    await admin.rpc('set_stock_transfer_mode', { p_mode: before });
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    if (itemId) ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
    if (unitId) ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    await sender.cleanup();
    await receiver.cleanup();
    await supervisor.cleanup();
  }
});
