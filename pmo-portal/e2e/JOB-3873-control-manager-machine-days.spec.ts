// @e2e-isolation: self-isolated — creates and cleans up its own project, work order, person and machine.
// #3873: from the machine on the Materials tab, one click shows the days that machine worked on this work order and their total.
// The Project Control Manager signs in: the link follows the right to see cost and plan, which a Project Administrator does not hold.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanupAll, cleanupEquipment, equipmentCost, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);
let admin: SupabaseClient;
let actor: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let projectId = '';
let workOrderId = '';
let equipment: EquipmentCostFixture | undefined;
test.afterEach(async () => {
  if (!admin) return;
  await cleanupAll(admin, [['work_order_equipment', 'work_order_id', workOrderId ? [workOrderId] : []]]);
  await cleanupEquipment(admin, equipment);
  await cleanupAll(admin, [['work_orders', 'id', workOrderId ? [workOrderId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
  await actor?.cleanup();
});

test('JOB-3873 one click on a machine shows the hours it worked on the work order', async ({ page }) => {
  admin = serviceClient('JOB-3873');
  const run = runId('J3873M');
  actor = await roleJobUser(admin, 'project_control_manager', run);
  const fixture = await projectWithWorkOrders(admin, run, ['Equipment job'], { managerId: actor.id });
  projectId = fixture.projectId;
  workOrderId = fixture.workOrders[0].id;
  equipment = await equipmentCost(admin, run, projectId, 100, [10, 11, 12].map((day) => ({ woId: workOrderId, day: `2026-11-${day}`, hours: 4 })));
  ok('machine on the order', await admin.from('work_order_equipment').insert({ org_id: ORG_ID, work_order_id: workOrderId, asset_id: equipment.assetId }));

  await actor.signIn(page);
  await page.goto(`/work-orders/${workOrderId}`);
  await openWorkOrderArea(page, 'material');
  await page.getByTestId('wo-equipment').getByRole('link', { name: /View hours worked/ }).click();

  await expect(page).toHaveURL((url) => url.pathname === `/work-orders/${workOrderId}/cost`);
  await expect(page.getByTestId('cost-machine-filter')).toContainText(run, { timeout: 20_000 });
  await expect(page.getByTestId('cost-machine-filter')).toBeInViewport();
  await expect(page.getByTestId(/^cost-machine-total-/)).toContainText('12');
  await expect(page.getByTestId(/^cost-line-/)).toHaveCount(3);
});
