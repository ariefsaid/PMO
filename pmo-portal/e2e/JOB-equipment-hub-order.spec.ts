// @e2e-isolation: self-isolated — owns both machines, their statuses and the equipment manager login.
import { test, expect } from '@playwright/test';
import { need, ORG_ID, orgToday, serviceClient } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';
import { waitForFonts } from './helpers';

const must = need('equipment hub order');
const db = serviceClient('equipment hub order');
let manager: Awaited<ReturnType<typeof roleJobUser>>;
let ids: string[] = [];
let downCode = ''; let readyCode = ''; let downId = '';

test.beforeEach(async () => {
  const run = runId('hub');
  downCode = `000-${run}-down`; readyCode = `000-${run}-ready`;
  manager = await roleJobUser(db, 'equipment_manager', runId('hub-manager'));
  const assets = must('assets', await db.from('equipment_assets').insert([
    { org_id: ORG_ID, code: downCode, name: 'Down machine', default_unit: 'hours' },
    { org_id: ORG_ID, code: readyCode, name: 'Ready machine', default_unit: 'hours' },
  ]).select('id,code'));
  ids = assets.map((a) => a.id);
  downId = assets.find((a) => a.code === downCode)!.id;
  must('statuses', await db.from('equipment_status_days').insert(assets.map((a) => ({ org_id: ORG_ID, asset_id: a.id, status_date: orgToday(), status: a.code === downCode ? 'broken' : 'ready' }))).select('id'));
});
test.afterEach(async () => {
  for (const table of ['equipment_downtime_proofs', 'equipment_status_days', 'equipment_status_history']) await db.from(table).delete().in('asset_id', ids);
  await db.from('equipment_assets').delete().in('id', ids);
  await manager.cleanup();
});

test('equipment manager reads the down machine first and saves its status', async ({ page }) => {
  await manager.signIn(page);
  await page.goto('/equipment');
  const grid = page.getByRole('table', { name: 'Equipment status' });
  const down = grid.getByRole('row').filter({ has: page.getByRole('link', { name: downCode, exact: true }) });
  const ready = grid.getByRole('row').filter({ has: page.getByRole('link', { name: readyCode, exact: true }) });
  await expect(down).toBeVisible({ timeout: 20_000 });
  await expect(ready).toHaveCount(0);
  await page.getByRole('button', { name: /Show ready machines|Tampilkan mesin siap/ }).click();
  await expect(ready).toBeVisible();
  expect(await down.evaluate((row, code) => Boolean(row.compareDocumentPosition(Array.from(row.parentElement!.querySelectorAll('tr')).find((r) => r.textContent?.includes(code))!) & Node.DOCUMENT_POSITION_FOLLOWING), readyCode)).toBe(true);
  await down.getByRole('combobox', { name: `Status of ${downCode}` }).selectOption('ready');
  await page.getByRole('button', { name: 'Save statuses' }).click();
  await expect(down.getByTestId(`today-status-${downCode}`)).toHaveText('Ready');
  const saved = must('saved status', await db.from('equipment_status_days').select('status').eq('asset_id', downId).eq('status_date', orgToday()).single());
  expect(saved.status).toBe('ready');
  await page.goto(`/equipment/assets/${downId}`);
  const header = page.getByTestId('record-header');
  await expect(header.getByRole('heading', { name: 'Down machine' })).toBeVisible();
  await expect(header.getByText(downCode, { exact: true })).toBeVisible();
  await header.getByRole('link', { name: 'Availability' }).click();
  await expect(page).toHaveURL(/\/equipment\/availability$/);
});


test('equipment manager opens availability from the phone asset header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await manager.signIn(page);
  await page.goto(`/equipment/assets/${downId}`);
  await waitForFonts(page);
  const bar = page.getByTestId('record-mobile-primary');
  const link = bar.getByRole('link', { name: 'Availability' });
  await expect(link).toBeVisible();
  const bounds = await link.boundingBox();
  const barBounds = await bar.boundingBox();
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  expect(bounds!.width).toBeGreaterThanOrEqual(barBounds!.width - 24);
  await link.click();
  await expect(page).toHaveURL(/\/equipment\/availability$/);
});
