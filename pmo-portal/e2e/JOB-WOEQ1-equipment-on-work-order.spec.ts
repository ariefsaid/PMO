// @e2e-isolation: self-isolated — creates its own uniquely-coded machine and its own work order; cleanup removes the assignment, the machine, the order and the project.
/**
 * JOB-WOEQ1 — a machine on a work order (#3097, first part). The equipment manager records the client's own reference and site
 * pass on the machine, then puts that machine on a work order as a record. The order's materials area lists it with those
 * client facts, which is what the site team and the client read.
 * Goal oracle: the machine is on the order, the order shows the client reference it was given, and the pass reads Approved.
 */
import { test, expect } from '@playwright/test';
import { visibleToast, pickComboboxOption, exactly } from './helpers';
import { need, ORG_ID, serviceClient } from './support/jobJourney';
import { seedWorkOrder } from './support/crewJourney';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(180_000);
const must = need('JOB-WOEQ1');
const db = serviceClient('JOB-WOEQ1');
const code = `E2-${Date.now().toString(36)}`;
const clientRef = 'CL-E2-77';
let assetId = '';
let manager: Awaited<ReturnType<typeof roleJobUser>>;
let wo = { projectId: '', workOrderId: '', title: '' };

test.beforeEach(async () => {
  manager = await roleJobUser(db, 'equipment_manager', runId('e2-em'));
  assetId = must('machine', await db.from('equipment_assets')
    .insert({ org_id: ORG_ID, code, name: 'Site excavator', default_unit: 'hours' }).select('id').single()).id;
  wo = await seedWorkOrder(db, 'JOB-WOEQ1', runId('e2-wo'), 'order');
});

test.afterEach(async () => {
  await db.from('work_order_equipment').delete().eq('asset_id', assetId);
  if (assetId) await db.from('equipment_assets').delete().eq('id', assetId);
  if (wo.workOrderId) { await db.from('work_orders').delete().eq('id', wo.workOrderId); await db.from('projects').delete().eq('id', wo.projectId); }
  await manager?.cleanup();
  assetId = ''; wo = { projectId: '', workOrderId: '', title: '' };
});

test('JOB-WOEQ1 the equipment manager records the client reference and pass, then puts the machine on a work order', async ({ page }) => {
  await manager.signIn(page);

  // The client's own reference and the state of their site pass belong to the machine.
  await page.goto(`/equipment/assets?q=${code}`);
  await page.getByRole('button', { name: 'Row actions' }).first().click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/Client reference/).fill(clientRef);
  await form.getByLabel('Client pass').selectOption('approved');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(visibleToast(page, 'Equipment saved')).toBeVisible({ timeout: 15_000 });

  // The machine goes on the order as a record, and the order reads the client facts back.
  await page.goto(`/work-orders/${wo.workOrderId}`);
  await openWorkOrderArea(page, 'material');
  const section = page.getByTestId('wo-equipment');
  await expect(section).toBeVisible({ timeout: 20_000 });
  await pickComboboxOption(section, page, /Machine to put on this work order/, exactly(`${code} · Site excavator`), code);
  await section.getByRole('button', { name: 'Put on order' }).click();
  await expect(section.getByText('Machine put on the work order')).toBeVisible({ timeout: 15_000 });

  const list = section.getByRole('list', { name: 'Equipment on this work order' });
  await expect(list.getByText(`${code} · Site excavator`)).toBeVisible();
  await expect(list.getByText(clientRef)).toBeVisible();
  await expect(list.getByText('Approved')).toBeVisible();
});
