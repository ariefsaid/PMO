// @e2e-isolation: self-isolated — a throwaway organisation of its own (a project with a contract line and a material allowance, a site location, an item, the storekeeper); the whole organisation is removed in finally.
// Scope 3.5.28 on screen as the job role: the storekeeper (Material Control) reads the project's consumption report: 8 issued against an allowance of 5 is flagged over allowance, by month, with who issued it.
// The reorder half of the row is the storekeeper journey JOB-W11 (the below-minimum list and the purchase request from it).
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, orgProject, receive, stockItem, warehouse } from './support/scopeStock';

test.setTimeout(180_000);

test('JOB-SC-3.5.28 the storekeeper reads the consumption report: 8 used against 5 allowed is over allowance, by month, with the issuer', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.5.28');
  const run = runId('sc3528');
  const org = await scopeOrg(svc, run);
  try {
    const admin = await org.user('administrator');
    const keeper = await org.user('storekeeper');
    const adminDb = await clientFor(admin);
    const keeperDb = await clientFor(keeper);
    const fx = await orgProject(svc, org.id, run, ['A']);
    const boq = need('contract line', await svc.from('boq_items').insert({ org_id: org.id, project_id: fx.projectId, item_code: 'W-1', description: 'Slab', unit: 'm3', quantity: 50, rate: 1000 }).select('id').single());
    const site = await warehouse(svc, org.id, `S${run.slice(-5)}`, 'site', fx.projectId);
    const item = await stockItem(svc, org.id, `CON${run.slice(-6)}`);
    ok('allowance', await svc.from('boq_material_allowances').insert({ org_id: org.id, boq_item_id: boq.id, item_id: item.id, planned_quantity: 5 }));
    const k = await adminDb.rpc('set_stock_warehouse_keeper', { p_warehouse_id: site.id, p_user_id: keeper.id, p_assigned: true });
    if (k.error) throw new Error('keeper: ' + k.error.message);
    await receive(adminDb, site.id, item.id, '20');
    ok('issue', await keeperDb.rpc('create_stock_document', {
      p_header: { kind: 'issue', warehouse_id: site.id, project_id: fx.projectId },
      p_lines: [{ item_id: item.id, quantity: '8', boq_item_id: boq.id }], p_post: true, p_client_request_id: randomUUID(),
    }));

    await keeper.signIn(page);
    await page.goto(`/projects/${fx.projectId}/materials`);
    const allowance = page.getByRole('table', { name: 'Against allowance' });
    const row = allowance.getByRole('row').filter({ hasText: item.code });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row).toContainText('Over allowance');
    await expect(row).toContainText('+3');
    const months = page.getByRole('table', { name: 'By month' });
    const monthRow = months.getByRole('row').filter({ hasText: item.code });
    await expect(monthRow).toBeVisible();
    await expect(monthRow).toContainText(`${run} storekeeper`);
  } finally {
    await org.drop();
  }
});
