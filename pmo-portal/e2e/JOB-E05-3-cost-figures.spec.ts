// @e2e-isolation: self-isolated — creates and removes its own manager, project, work order and purchase.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanupAll, need, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);
let admin: SupabaseClient;
let pm: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let projectId = ''; let workOrderId = ''; let purchaseId = ''; let orderId = '';
test.afterEach(async () => {
  if (!admin) return;
  await cleanupAll(admin, [['purchase_orders', 'id', orderId ? [orderId] : []], ['procurements', 'id', purchaseId ? [purchaseId] : []], ['work_orders', 'id', workOrderId ? [workOrderId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
  await pm?.cleanup();
});

test('a project manager reads cost figures, unknown plan and excluded purchase', async ({ page }) => {
  admin = serviceClient('JOB-E05-3');
  const run = runId('E053');
  pm = await roleJobUser(admin, 'project_manager', run);
  const fixture = await projectWithWorkOrders(admin, run, ['Figure job'], { managerId: pm.id });
  projectId = fixture.projectId; workOrderId = fixture.workOrders[0].id;
  purchaseId = need('purchase', await admin.from('procurements').insert({ org_id: ORG_ID, project_id: projectId, title: `${run} order`, status: 'Ordered', currency: 'USD' }).select('id').single()).id;
  orderId = need('order', await admin.from('purchase_orders').insert({ org_id: ORG_ID, procurement_id: purchaseId, work_order_id: workOrderId, status: 'Issued', amount: 500, currency: 'USD' }).select('id').single()).id;
  await pm.signIn(page);
  await page.goto(`/work-orders/${workOrderId}`);
  await openWorkOrderArea(page, 'cost');
  const figures = page.getByTestId('wo-cost-figures');
  await expect(figures.getByTestId(/^wo-cost-figure-/)).toHaveCount(6, { timeout: 20_000 });
  await expect(page.getByTestId('wo-cost-figure-plan')).toContainText('—');
  await expect(page.getByTestId('wo-cost-figures-recovery')).toContainText(/plan|rencana/i);
  // The recovery line opens the cost ledger, which the cost tab does not draw by default.
  await page.getByTestId('wo-cost-figures-recovery').getByRole('button', { name: /review cost records|tinjau/i }).click();
  await expect(page.locator('#work-order-cost-ledger')).toBeVisible();
  await expect(page.getByTestId('wo-cost-commitments')).toContainText(/supplier bill|invoice supplier/i);
  await expect(page.getByTestId('wo-page-pva-allocated')).toBeVisible();
});
