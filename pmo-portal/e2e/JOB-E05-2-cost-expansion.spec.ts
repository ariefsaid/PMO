// @e2e-isolation: self-isolated — creates and cleans up its own project, work order, manager and machine.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanupAll, cleanupEquipment, equipmentCost, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);
let admin: SupabaseClient;
let pm: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let projectId = '';
let workOrderId = '';
let equipment: EquipmentCostFixture | undefined;
test.afterEach(async () => {
  if (!admin) return;
  await cleanupEquipment(admin, equipment);
  await cleanupAll(admin, [['work_orders', 'id', workOrderId ? [workOrderId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
  await pm?.cleanup();
});

test('a project manager opens equipment days, its source and the filtered ledger', async ({ page }) => {
  admin = serviceClient('JOB-E05-2');
  const run = runId('E052');
  pm = await roleJobUser(admin, 'project_manager', run);
  const fixture = await projectWithWorkOrders(admin, run, ['Equipment job'], { managerId: pm.id });
  projectId = fixture.projectId;
  workOrderId = fixture.workOrders[0].id;
  equipment = await equipmentCost(admin, run, projectId, 100, [10, 11, 12, 13, 14].map((day) => ({ woId: workOrderId, day: `2026-11-${day}`, hours: 1 })));
  await pm.signIn(page);
  await page.goto(`/work-orders/${workOrderId}`);
  await openWorkOrderArea(page, 'cost');
  const category = page.getByTestId('wo-category-equipment');
  await expect(category).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('wo-category-direct-total')).toContainText(/No plan|Tanpa rencana/i);
  await expect(page.getByTestId('wo-category-subtotal')).toContainText(/No comparable categories|Tidak ada kategori yang dapat dibandingkan/i);
  await category.getByRole('button').click();
  const item = page.getByTestId('wo-category-item-equipment-0');
  await expect(item).toContainText(run);
  await item.getByRole('button').click();
  const breakdown = page.getByTestId('wo-page-pva-categories');
  await expect(breakdown.getByTestId(/^wo-category-line-/)).toHaveCount(4);
  const more = page.getByTestId('wo-category-more-equipment-0').getByRole('button', { name: /show 1 more line|tampilkan 1 baris lagi/i });
  await expect(more).toBeVisible();
  await more.click();
  await expect(breakdown.getByTestId(/^wo-category-line-/)).toHaveCount(5);
  await expect(page.getByTestId('wo-category-ledger-equipment-0').getByRole('button')).toBeVisible();
  const record = breakdown.getByRole('link', { name: /open record|buka catatan/i }).first();
  const href = await record.getAttribute('href');
  expect(href).toBeTruthy();
  await record.click();
  await expect(page).toHaveURL(new RegExp(href!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // The address changes before the next page draws. Going back before then keeps the category open, and the click below closes it.
  await expect(category).toBeHidden();
  await page.goBack();
  await category.getByRole('button').click();
  await item.getByRole('button').click();
  await page.getByTestId('wo-category-ledger-equipment-0').getByRole('button').click();
  await expect(page.getByTestId('cost-machine-filter')).toContainText(run);
  await expect(page.getByTestId('cost-group-equipment_usage')).toBeVisible();
  await expect(page.getByTestId('cost-machine-filter').getByRole('button')).toBeVisible();
});
