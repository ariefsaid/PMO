// @e2e-isolation: self-isolated — imports uniquely-coded equipment rows from its own workbook as its own job-role user and deletes them afterwards.
/**
 * JOB-E9 — bulk import from the Equipment screen (#3268). The equipment manager opens Equipment, imports a workbook of machines
 * with the same importer the Assets screen uses, and sees them on the machines list and under Assets.
 * Goal oracle: Import sits beside New equipment, the imported machines are listed on Equipment without a reload and under Assets;
 * a site supervisor (no right to create machines) is offered no Import.
 */
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { ORG_ID, serviceClient } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';

test.setTimeout(180_000);
const db = serviceClient('JOB-E9');
const run = `000-E9-${Date.now().toString(36)}`;
let manager: Awaited<ReturnType<typeof roleJobUser>>;
let supervisor: Awaited<ReturnType<typeof roleJobUser>>;

test.beforeEach(async () => {
  manager = await roleJobUser(db, 'equipment_manager', runId('e9-em'));
  supervisor = await roleJobUser(db, 'site_supervisor', runId('e9-ss'));
});
test.afterEach(async () => {
  const assets = await db.from('equipment_assets').select('id').eq('org_id', ORG_ID).like('code', `${run}%`);
  const ids = (assets.data ?? []).map((a) => a.id as string);
  if (ids.length) {
    for (const table of ['equipment_rental_terms', 'equipment_status_days', 'equipment_status_history']) await db.from(table).delete().in('asset_id', ids);
    await db.from('equipment_assets').delete().in('id', ids);
  }
  await manager.cleanup();
  await supervisor.cleanup();
});

test('JOB-E9 the equipment manager imports machines from the Equipment screen and finds them there and under Assets', async ({ page }) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Equipment');
  ws.addRow(['Asset code', 'Name', 'Default unit', 'Ownership']);
  for (let i = 1; i <= 2; i++) ws.addRow([`${run}-${i}`, `Screen import ${i}`, 'hours', 'owned']);
  const buffer = Buffer.from(await wb.xlsx.writeBuffer() as ArrayBuffer);

  await manager.signIn(page);
  await page.goto('/equipment');
  const actions = page.getByRole('button', { name: 'New equipment' }).locator('xpath=..');
  await actions.getByRole('button', { name: /^import$/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/choose an \.xlsx file/i).setInputFiles({ name: 'equipment.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await dialog.getByRole('button', { name: /^next$/i }).click();
  await expect(dialog.getByRole('group', { name: 'Show rows' }).getByRole('button', { name: 'New 2' })).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Save 2 rows' }).click();
  // New, changed, no change, refused.
  await expect(dialog.getByTestId('import-server-result').locator('dd')).toHaveText(['2', '0', '0', '0'], { timeout: 30_000 });
  await dialog.getByRole('button', { name: /^done$/i }).click();

  await expect(page.getByRole('link', { name: `${run}-1` })).toBeVisible();
  await page.goto('/equipment/assets');
  await expect(page.getByText(`${run}-2`)).toBeVisible();
});

test('JOB-E9 a site supervisor is offered no Import on the Equipment screen', async ({ page }) => {
  await supervisor.signIn(page);
  await page.goto('/equipment');
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^import$/i })).toHaveCount(0);
});
