// @e2e-isolation: serial - turns the organisation's two-step transfer mode on for the journey (an org-wide switch every stock journey reads); reset in afterEach. Creates its own disposable storekeeper logins, stock item, unit and two keeperless warehouses per run, and deletes all owned rows in the final block.
/**
 * JOB-RSD — the warehouse-keeper default across a whole two-step transfer (RR-3, FR-RSD-006).
 * No keeper is named on either warehouse and no Admin sets one. A storekeeper sends the transfer; they cannot
 * count their own shipment (STK_SELF_RECEIVE, unchanged); a SECOND storekeeper — named nowhere — receives it,
 * because the destination names no keeper. On-hand follows.
 */
import { test, expect } from '@playwright/test';
import { ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { makeItem, makeWarehouse, postReceive, runSuffix, userClient } from '../support/stockFixture';

test.setTimeout(240_000);

test('JOB-RSD a storekeeper sends, a second storekeeper receives for a keeperless destination', async ({ page }) => {
  const svc = serviceClient('JOB-RSD');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const sender = await roleJobUser(svc, 'storekeeper', runId('rsd-sk-a'));
  const receiver = await roleJobUser(svc, 'storekeeper', runId('rsd-sk-b'));
  let itemId = '';
  let unitId = '';
  let warehouseA = '';
  let warehouseB = '';
  let receiptId = '';
  let transferId = '';
  let transitId = '';
  let priorMode: string | undefined;
  try {
    const item = await makeItem(admin, sfx, 'RD');
    itemId = item.id;
    const itemRow = await svc.from('stock_items').select('unit_id').eq('id', itemId).single();
    unitId = (itemRow.data?.unit_id as string | undefined) ?? '';
    // Both warehouses keep their shipped default: no stock_warehouse_keepers row is created for either.
    const from = await makeWarehouse(admin, sfx, 'RA', 'central');
    warehouseA = from.id;
    const to = await makeWarehouse(admin, sfx, 'RB', 'central');
    warehouseB = to.id;
    const keepers = await svc.from('stock_warehouse_keepers').select('warehouse_id').in('warehouse_id', [warehouseA, warehouseB]);
    if (keepers.error) throw new Error('keeper read: ' + keepers.error.message);
    if ((keepers.data ?? []).length > 0) throw new Error('precondition: a keeper is named; the default-under-test would not be exercised');
    receiptId = await postReceive(admin, warehouseA, item.id, '10', '25');

    // Fixture: the two-step mode, as an Admin would turn it on; the prior mode is restored at the end.
    const orgId = (await admin.from('stock_warehouses').select('org_id').eq('id', warehouseA).single()).data?.org_id as string;
    priorMode = (await svc.from('organizations').select('stock_transfer_mode').eq('id', orgId).single()).data?.stock_transfer_mode;
    const mode = await admin.rpc('set_stock_transfer_mode', { p_mode: 'two_step' });
    expect(mode.error).toBeNull();

    // 1. The storekeeper sends the transfer from the keeperless source.
    await sender.signIn(page);
    await page.goto('/stock/transfers/new');
    await page.getByRole('combobox', { name: /From warehouse/ }).selectOption({ label: `${from.code} - ${from.name}` });
    await page.getByRole('combobox', { name: /To warehouse/ }).selectOption({ label: `${to.code} - ${to.name}` });
    await page.getByRole('combobox', { name: /^Item/ }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(item.code);
    await page.getByRole('option', { name: new RegExp(item.code) }).click();
    await page.getByRole('textbox', { name: /^Quantity/ }).fill('4');
    await page.getByRole('button', { name: 'Send stock transfer' }).click();
    const sendConfirm = page.getByRole('dialog', { name: 'Send this transfer?' });
    await expect(sendConfirm).toBeVisible();
    await sendConfirm.getByRole('button', { name: 'Send transfer', exact: true }).click();
    await expect(page.getByText('In transit').first()).toBeVisible({ timeout: 20_000 });
    transferId = page.url().split('/').pop()!;

    // The sender never counts their own shipment (STK_SELF_RECEIVE, unchanged by the default).
    await expect(page.getByText('You sent this stock transfer, so someone else counts it on arrival.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Confirm receipt' })).toHaveCount(0);

    // 2. Goal: a SECOND storekeeper — named nowhere — receives it for the keeperless destination.
    await receiver.signIn(page);
    await page.goto(`/stock/transfers/${transferId}`);
    await expect(page.getByText('Count what arrived')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(page.getByText('Receipt recorded').first()).toBeVisible({ timeout: 20_000 });

    // 3. Goal: the stock followed — site B reads 4 in the one all-locations view.
    await page.goto('/stock');
    await page.getByPlaceholder('Search items').fill(item.code);
    await expect(page.getByRole('row').filter({ hasText: to.name }).locator('span.tabular-nums').first()).toHaveText(/^4(?:[.,]0+)?(?:\s|$)/, { timeout: 20_000 });
  } finally {
    // Nothing in this block may throw past it: the org-wide transfer mode is restored first (every later spec
    // reads it), and each cleanup step is contained.
    if (priorMode && priorMode !== 'two_step') {
      try { ok('mode restore', await admin.rpc('set_stock_transfer_mode', { p_mode: priorMode })); }
      catch (err) { console.error('JOB-RSD mode restore failed:', err); }
    }
    try {
      const docIds = [receiptId].filter(Boolean);
      if (transferId) {
        sqlAsOwner(`delete from stock_handover_confirmations where transfer_id = '${transferId}'; delete from stock_transfer_lines where transfer_id = '${transferId}'; delete from stock_transfers where id = '${transferId}';`);
        const legs = await svc.from('stock_documents').select('id').eq('two_step_id', transferId);
        for (const l of (legs.data ?? [])) docIds.push(l.id as string);
        const t = await svc.from('stock_transfers').select('transit_warehouse_id').eq('id', transferId).single();
        transitId = (t.data?.transit_warehouse_id as string | undefined) ?? '';
      }
      if (docIds.length) {
        const list = docIds.map((id) => `'${id}'`).join(',');
        sqlAsOwner(`delete from stock_ledger where document_id in (${list}); delete from stock_document_lines where document_id in (${list}); delete from stock_documents where id in (${list});`);
      }
    } catch (err) { console.error('JOB-RSD transfer cleanup failed:', err); }
    try {
      const whIds = [warehouseA, warehouseB, transitId].filter(Boolean);
      for (const warehouseId of whIds) {
        sqlAsOwner(`delete from stock_balances where warehouse_id = '${warehouseId}'; delete from stock_warehouse_keepers where warehouse_id = '${warehouseId}'; delete from stock_warehouses where id = '${warehouseId}';`);
      }
      if (itemId) sqlAsOwner(`delete from public.stock_items where id = '${itemId}'; delete from public.stock_units where id = '${unitId}';`);
    } catch (err) { console.error('JOB-RSD stock fixture cleanup failed:', err); }
    try { await sender.cleanup(); } catch (err) { console.error('JOB-RSD sender cleanup failed:', err); }
    try { await receiver.cleanup(); } catch (err) { console.error('JOB-RSD receiver cleanup failed:', err); }
  }
});
