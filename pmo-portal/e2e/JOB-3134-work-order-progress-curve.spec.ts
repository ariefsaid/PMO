// @e2e-isolation: self-isolated — creates a project-control-manager login, dated work order, contract line and confirmed acceptance, then deletes them.
// JOB-3134: a project control manager sees cumulative planned and actual progress on the work-order page.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

let admin: SupabaseClient | undefined;
let pcm: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let projectId = '';
let workOrderIds: string[] = [];
let boqId = '';
let acceptanceId = '';

test.afterEach(async () => {
  try {
    if (!admin) return;
    if (acceptanceId) {
      sqlAsOwner(`delete from public.work_order_acceptance_lines where acceptance_id = '${acceptanceId}'; delete from public.work_order_acceptances where id = '${acceptanceId}';`);
      acceptanceId = '';
    }
    await cleanupAll(admin, [
      ['work_order_lines', 'work_order_id', workOrderIds],
      ['boq_items', 'id', boqId ? [boqId] : []],
      ['work_orders', 'id', workOrderIds],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    projectId = ''; workOrderIds = []; boqId = '';
  } finally {
    await pcm?.cleanup();
    pcm = undefined;
  }
});

test('JOB-3134 a project control manager sees the work order progress curve', async ({ page }, testInfo) => {
  admin = serviceClient('JOB-3134');
  const run = runId('JOB3134');
  pcm = await roleJobUser(admin, 'project_control_manager', run);
  const fx = await projectWithWorkOrders(admin, run, ['Progress curve'], { startDate: inDays(-14), endDate: inDays(14) });
  projectId = fx.projectId;
  workOrderIds = fx.workOrders.map((workOrder) => workOrder.id);
  const workOrder = fx.workOrders[0];
  boqId = need('contract line', await admin.from('boq_items').insert({
    org_id: ORG_ID, project_id: projectId, item_code: 'CURVE', description: 'Curve scope', unit: 'ea', quantity: 20, rate: 100,
  }).select('id').single()).id as string;
  ok('work-order allocation', await admin.from('work_order_lines').insert({
    org_id: ORG_ID, work_order_id: workOrder.id, boq_item_id: boqId, quantity: 20,
  }));
  const finance = need('finance profile', await admin.from('profiles').select('id').eq('org_id', ORG_ID).eq('email', 'finance@acme.test').single());
  acceptanceId = need('confirmed acceptance', await admin.from('work_order_acceptances').insert({
    org_id: ORG_ID, project_id: projectId, work_order_id: workOrder.id, acceptance_date: inDays(-4),
    is_final: false, status: 'Confirmed', prepared_by: finance.id, confirmed_by: finance.id,
    confirmed_at: new Date().toISOString(), confirm_basis: 'standard',
  }).select('id').single()).id as string;
  ok('acceptance line', await admin.from('work_order_acceptance_lines').insert({
    acceptance_id: acceptanceId, boq_item_id: boqId, quantity: 8,
  }));

  await pcm.signIn(page);
  await page.goto(`/work-orders/${workOrder.id}`);
  await openWorkOrderArea(page, 'scope');
  const curve = page.getByTestId('wo-progress-curve');
  await expect(curve).toBeVisible({ timeout: 30_000 });
  await expect(curve.locator('.recharts-line')).toHaveCount(2);
  await testInfo.attach('progress-curve.png', { body: await curve.screenshot(), contentType: 'image/png' });
});
