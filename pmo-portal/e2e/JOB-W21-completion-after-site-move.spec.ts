// @e2e-isolation: self-isolated — creates its own disposable material coordinator and storekeeper logins, item, central and site locations, work item and work order per run, and deletes all owned rows in finally.
/**
 * JOB-W21 — material completion right after a move to the work order's site store.
 * The material coordinator moves 8 of 10 units from the central store to the work order's site store; the storekeeper uses 3 there.
 * The work order's Material completion page then reads issued 8, used 3, left 5, for both of them.
 */
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { pickComboboxOption, exactly, waitForFonts } from './helpers';
import { need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { chooseItem, chooseWorkOrder } from './support/jobStock';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, makeWorkItem, postReceive, runSuffix, SEED_PROJECT_ID, SEED_PROJECT_NAME, userClient } from './support/stockFixture';

test.setTimeout(240_000);

test('JOB-W21 after a move to the site store the completion page reads issued 8, used 3, left 5', async ({ page }) => {
  const svc = serviceClient('JOB-W21');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const coordinator = await roleJobUser(svc, 'material_coordinator', runId('w21-mc'));
  const storekeeper = await roleJobUser(svc, 'storekeeper', runId('w21-sk'));
  const workOrderId = randomUUID();
  const number = `WO-W21-${sfx}`;
  let workOrderMade = false;
  let itemId = '';
  let unitId = '';
  let centralId = '';
  let siteId = '';
  const docIds: string[] = [];
  try {
    const item = await makeItem(admin, sfx, 'W21');
    itemId = item.id;
    unitId = need('unit', await svc.from('stock_items').select('unit_id').eq('id', item.id).single()).unit_id;
    const central = await makeWarehouse(admin, sfx, 'CEN', 'central');
    centralId = central.id;
    const site = await makeWarehouse(admin, sfx, 'SITE', 'site', SEED_PROJECT_ID);
    siteId = site.id;
    const work = await makeWorkItem(admin, sfx);
    await keeperOf(admin, central.id, coordinator.id);
    await keeperOf(admin, site.id, storekeeper.id);
    docIds.push(await postReceive(admin, central.id, item.id, '10', '25'));
    const project = need('project', await svc.from('projects').select('org_id,currency').eq('id', SEED_PROJECT_ID).single());
    ok('work order', await svc.from('work_orders').insert({ id: workOrderId, org_id: project.org_id, project_id: SEED_PROJECT_ID,
      title: `Site move ${sfx}`, wo_number: number, status: 'Issued', issued_at: new Date().toISOString(),
      order_value: 10000, tax_treatment: 'exclusive', tax_amount: 0, currency: project.currency }));
    workOrderMade = true;

    // 1. Material coordinator moves 8 to the work order's site store.
    await coordinator.signIn(page);
    await page.goto('/stock/new/transfer');
    await pickComboboxOption(page, page, /^From warehouse/, exactly(central.name), central.code);
    await pickComboboxOption(page, page, /^To warehouse/, exactly(site.name), site.code);
    await chooseWorkOrder(page, number);
    await chooseItem(page, item.code);
    await page.getByLabel(/^Quantity/).fill('8');
    await page.getByRole('button', { name: 'Post stock transfer' }).click();
    await page.getByRole('dialog', { name: 'Post this stock transfer?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    docIds.push(page.url().split('/').pop() ?? '');

    // The page right after the move: 8 issued, nothing used, 8 left (never 0 issued).
    const completionRow = (p: Page) => p.getByTestId('material-completion-page').getByRole('row').filter({ hasText: item.code });
    const reads = async (p: Page, issued: string, used: string, left: string) => {
      await p.goto(`/work-orders/${workOrderId}/material-completion`);
      const cells = completionRow(p).getByRole('cell');
      await expect(completionRow(p)).toBeVisible({ timeout: 20_000 });
      await expect(cells.nth(1)).toHaveText(issued);
      await expect(cells.nth(2)).toHaveText(used);
      await expect(cells.last()).toHaveText(left);
    };
    await reads(page, '8', '0', '8');

    // 2. Storekeeper uses 3 from the site store on the work order.
    await storekeeper.signIn(page);
    await page.goto('/stock/new/issue');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(site.name), site.code);
    await pickComboboxOption(page, page, /^Project/, exactly(SEED_PROJECT_NAME), SEED_PROJECT_NAME);
    await pickComboboxOption(page, page, /^Work item/, exactly(work.description), work.item_code);
    await chooseWorkOrder(page, number);
    await chooseItem(page, item.code);
    await page.getByLabel(/^Quantity/).fill('3');
    await page.getByRole('button', { name: 'Post issue' }).click();
    await page.getByRole('dialog', { name: 'Post this issue?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    docIds.push(page.url().split('/').pop() ?? '');

    // 3. Goal: the storekeeper and the coordinator both read issued 8, used 3, left 5.
    await reads(page, '8', '3', '5');
    // The storekeeper reads the whole report at 1280 x 720: every column inside the table, nothing cut off.
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForFonts(page);
    const table = page.getByTestId('material-completion-page').getByTestId('print-table');
    await expect(table.getByRole('columnheader')).toHaveText(['Material', 'Issued', '− Used', '+ Returned', '± Count difference', '= Left']);
    for (const header of await table.getByRole('columnheader').all()) await expect(header).toBeInViewport({ ratio: 1 });
    expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await coordinator.signIn(page);
    await reads(page, '8', '3', '5');
  } finally {
    const ids = docIds.filter(Boolean);
    if (ids.length) {
      const list = ids.map((id) => `'${id}'`).join(',');
      sqlAsOwner(`delete from stock_ledger where document_id in (${list}); delete from stock_document_lines where document_id in (${list}); delete from stock_documents where id in (${list});`);
    }
    if (workOrderMade) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    for (const id of [centralId, siteId].filter(Boolean)) {
      sqlAsOwner(`delete from stock_balances where warehouse_id = '${id}'; delete from stock_warehouse_keepers where warehouse_id = '${id}';`);
      ok('location cleanup', await svc.from('stock_warehouses').delete().eq('id', id));
    }
    ok('work item cleanup', await svc.from('boq_items').delete().eq('project_id', SEED_PROJECT_ID).eq('item_code', `E2E-W${sfx}`));
    if (itemId) ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
    if (unitId) ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    await storekeeper.cleanup();
    await coordinator.cleanup();
  }
});
