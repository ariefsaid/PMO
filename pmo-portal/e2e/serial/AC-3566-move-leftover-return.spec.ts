// @e2e-isolation: serial — turns the organisation-wide work-order transfer switch on, and restores it in finally.
/** #3566 — a project manager opens Move leftover from a work order's stock and Cancel returns to that work order, on a wide screen and a phone. */
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { need, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { openWorkOrderArea } from '../support/workOrderArea';
import { makeItem, makeWorkItem, postReceive, runSuffix, userClient, SEED_PROJECT_ID } from '../support/stockFixture';

test.setTimeout(300_000);

const PICTURES = process.env.E2E_3566_PICTURES ?? 'test-results/3566';

test('#3566 a project manager cancels Move leftover and lands back on the work order it started from', async ({ page }) => {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const service = serviceClient('#3566');
  const pm = await roleJobUser(service, 'project_manager', runId('3566-pm'));
  let originalTransfers: boolean | null = null;
  let originalScope: string | null = null;
  let siteId = '';
  let itemId = '';
  let workItemId = '';
  let unitId = '';
  let woId = '';
  try {
    const project = need('project', await service.from('projects').select('org_id,currency').eq('id', SEED_PROJECT_ID).single());
    const settings = need('stock settings', await service.from('organizations').select('stock_handover_scope, stock_wo_transfers').eq('id', project.org_id).single());
    originalTransfers = settings.stock_wo_transfers;
    originalScope = settings.stock_handover_scope;
    expect((await admin.rpc('set_stock_handover_scope', { p_scope: 'transfers' })).error).toBeNull();
    woId = randomUUID();
    const wo = await service.from('work_orders').insert({ id: woId, org_id: project.org_id, project_id: SEED_PROJECT_ID, title: `Leftover ${sfx}`, wo_number: `WO-L${sfx}`,
      status: 'Issued', issued_at: new Date().toISOString(), order_value: 10000, tax_treatment: 'exclusive', tax_amount: 0, currency: project.currency });
    if (wo.error) throw wo.error;
    const item = await makeItem(admin, sfx, 'L');
    itemId = item.id;
    const work = await makeWorkItem(admin, sfx);
    workItemId = work.id;
    unitId = need('unit', await admin.from('stock_units').select('id').eq('code', `E2E-U${sfx}`).single()).id;
    siteId = need('site', await admin.from('stock_warehouses').insert({ code: `E2E-WL${sfx}`, name: `Leftover site ${sfx}`, kind: 'site', project_id: SEED_PROJECT_ID }).select('id').single()).id;
    await postReceive(admin, siteId, item.id, '10', '25');
    const issue = await admin.rpc('create_stock_document', { p_header: { kind: 'issue', warehouse_id: siteId, project_id: SEED_PROJECT_ID, work_order_id: woId }, p_lines: [{ item_id: item.id, quantity: '6', boq_item_id: work.id }], p_post: true });
    if (issue.error) throw issue.error;
    // The work order is named by the cost attribution, as the issue form does right after it saves.
    expect((await admin.rpc('set_cost_attribution', { p_source: 'stock_document', p_ids: [issue.data], p_work_order_id: woId, p_discipline_id: null })).error).toBeNull();
    expect((await admin.rpc('set_stock_wo_transfers', { p_on: true })).error).toBeNull();

    mkdirSync(PICTURES, { recursive: true });
    await pm.signIn(page);
    for (const [name, viewport] of [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(viewport);
      await page.goto(`/work-orders/${woId}`);
      await openWorkOrderArea(page, 'material');
      const move = page.getByRole('link', { name: 'Move leftover to another work order' });
      await expect(move).toBeVisible({ timeout: 30_000 });
      await move.click();
      await expect(page).toHaveURL(/\/stock\/work-order-transfer$/);
      await page.screenshot({ path: `${PICTURES}/3566-transfer-${name}.png`, fullPage: false });
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page).toHaveURL(new RegExp(`/work-orders/${woId}`), { timeout: 20_000 });
      await expect(page.getByTestId('wo-area-material')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('link', { name: 'Move leftover to another work order' })).toBeVisible();
      await page.screenshot({ path: `${PICTURES}/3566-back-on-work-order-${name}.png`, fullPage: false });
    }
  } finally {
    if (siteId) {
      sqlAsOwner(`delete from stock_ledger where item_id = '${itemId || '00000000-0000-0000-0000-000000000000'}';
        delete from stock_balances where item_id = '${itemId || '00000000-0000-0000-0000-000000000000'}';
        delete from stock_document_lines where document_id in (select id from stock_documents where warehouse_id = '${siteId}');
        delete from stock_documents where warehouse_id = '${siteId}';
        delete from stock_warehouse_keepers where warehouse_id = '${siteId}';
        delete from stock_warehouses where id = '${siteId}';`);
    }
    if (woId) sqlAsOwner(`delete from work_orders where id = '${woId}';`);
    if (workItemId) sqlAsOwner(`delete from boq_items where id = '${workItemId}';`);
    if (itemId) sqlAsOwner(`delete from stock_items where id = '${itemId}';`);
    if (unitId) sqlAsOwner(`delete from stock_units where id = '${unitId}';`);
    if (originalTransfers !== null) expect((await admin.rpc('set_stock_wo_transfers', { p_on: originalTransfers })).error).toBeNull();
    if (originalScope) expect((await admin.rpc('set_stock_handover_scope', { p_scope: originalScope })).error).toBeNull();
    await pm.cleanup();
  }
});
