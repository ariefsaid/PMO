// @e2e-isolation: self-isolated — a throwaway organisation of its own (the work-order transfer switch, a project with two work orders and a contract line, a site location, an item, the storekeeper); the whole organisation is removed in finally.
// Scope 3.5.20 on screen as the job role: the storekeeper moves leftover material from one work order to another on one document, without the stock leaving the site.
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, orgProject, receive, stockItem, warehouse } from './support/scopeStock';

test.setTimeout(240_000);

test('JOB-SC-3.5.20 the storekeeper moves 3 of 8 leftover units from work order A to work order B on one document; the site stock stays', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.5.20');
  const run = runId('sc3520');
  const org = await scopeOrg(svc, run, { stock_wo_transfers: true });
  try {
    const admin = await org.user('administrator');
    const keeper = await org.user('storekeeper');
    const adminDb = await clientFor(admin);
    const fx = await orgProject(svc, org.id, run, ['A', 'B']);
    const [woA, woB] = fx.workOrders;
    const boq = need('contract line', await svc.from('boq_items').insert({ org_id: org.id, project_id: fx.projectId, item_code: 'W-1', description: 'Slab', unit: 'm3', quantity: 50, rate: 1000 }).select('id').single());
    const site = await warehouse(svc, org.id, `S${run.slice(-5)}`, 'site', fx.projectId);
    const item = await stockItem(svc, org.id, `WOT${run.slice(-6)}`);
    const k = await adminDb.rpc('set_stock_warehouse_keeper', { p_warehouse_id: site.id, p_user_id: keeper.id, p_assigned: true });
    if (k.error) throw new Error('keeper: ' + k.error.message);
    await receive(adminDb, site.id, item.id, '20');
    // 8 units were issued to work order A.
    const issue = await adminDb.rpc('create_stock_document', {
      p_header: { kind: 'issue', warehouse_id: site.id, project_id: fx.projectId },
      p_lines: [{ item_id: item.id, quantity: '8', boq_item_id: boq.id }], p_post: true, p_client_request_id: randomUUID(),
    });
    ok('issue', issue);
    ok('attribute to A', await adminDb.rpc('set_cost_attribution', { p_source: 'stock_document', p_ids: [issue.data], p_work_order_id: woA.id, p_discipline_id: null }));

    await keeper.signIn(page);
    await page.goto('/stock/work-order-transfer');
    await page.getByRole('combobox', { name: /^Project/ }).selectOption({ label: fx.name });
    await page.getByRole('combobox', { name: /^From work order/ }).selectOption({ label: `${woA.number} - ${woA.title}` });
    await page.getByRole('combobox', { name: /^To work order/ }).selectOption({ label: `${woB.number} - ${woB.title}` });
    await page.getByRole('combobox', { name: /^Where the material is/ }).selectOption({ label: `${site.code} - ${site.name}` });
    await page.getByRole('combobox', { name: /^Item/ }).selectOption({ label: `${item.code} - ${item.name}` });
    await expect(page.getByText(/Held by the work order: 8/)).toBeVisible();
    await page.getByLabel(/^Quantity/).fill('3');
    await page.getByRole('button', { name: 'Move to the other work order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move to the other work order' }).click();
    await expect(page).toHaveURL(/\/stock\/work-order-transfer\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    // One document with its two halves.
    await expect(page.getByText('Return from the first work order')).toBeVisible();
    await expect(page.getByText('Issue to the second work order')).toBeVisible();

    // Goal: A now holds 5, B holds 3, and the site location still holds 12 (20 received - 8 issued; the move did not touch the stock).
    await page.goto('/stock/work-order-transfer');
    await page.getByRole('combobox', { name: /^Project/ }).selectOption({ label: fx.name });
    await page.getByRole('combobox', { name: /^From work order/ }).selectOption({ label: `${woA.number} - ${woA.title}` });
    await expect(page.getByRole('combobox', { name: /^Item/ })).toContainText(item.code);
    await page.getByRole('combobox', { name: /^Item/ }).selectOption({ label: `${item.code} - ${item.name}` });
    await expect(page.getByText(/Held by the work order: 5/)).toBeVisible();
    const on = need('balance', await svc.from('stock_balances').select('qty_on_hand').eq('warehouse_id', site.id).eq('item_id', item.id).single());
    expect(Number(on.qty_on_hand)).toBe(12);
  } finally {
    await org.drop();
  }
});
