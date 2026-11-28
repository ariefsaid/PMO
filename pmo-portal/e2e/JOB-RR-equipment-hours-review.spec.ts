// @e2e-isolation: self-isolated — owns its project-administrator login, asset, project, work order and one submitted usage entry.
// AC-RR-008: the project administrator opens the equipment usage approvals and sees the hours recorded against a work order,
// without any button to approve them.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ok, ORG_ID, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { orgDay } from './support/orgDay';

test.setTimeout(120_000);

test('AC-RR-008 project administrator reads the equipment hours recorded on a work order', async ({ page }) => {
  const admin = serviceClient('JOB-RR-EQ-HOURS');
  const run = runId('rr-eqhrs');
  const reporter = await roleJobUser(admin, 'project_administrator', run);
  let projectId = ''; let woIds: string[] = []; let assetId = '';
  try {
    const fx = await projectWithWorkOrders(admin, run, ['Excavation']);
    projectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);
    assetId = need('asset', await admin.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: `${run} excavator`, default_unit: 'hours' }).select('id').single()).id;
    ok('usage', await admin.from('equipment_usage_entries').insert({
      org_id: ORG_ID, asset_id: assetId, project_id: projectId, work_order_id: woIds[0], work_date: await orgDay(), quantity: 6.5, unit: 'hours', author_id: PM_ID, status: 'Submitted',
    }));
    await reporter.signIn(page);
    await page.goto('/equipment?tab=approvals');
    const section = page.getByRole('region', { name: `${run} excavator` });
    await expect(section.getByText(/6[.,]5/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /approve/i })).toHaveCount(0);
  } finally {
    await cleanupAll(admin, [
      ['equipment_usage_entries', 'asset_id', assetId ? [assetId] : []],
      ['equipment_assets', 'id', assetId ? [assetId] : []],
      ['work_orders', 'id', woIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await reporter.cleanup();
  }
});
