// @e2e-isolation: self-isolated — creates its own uniquely-named asset, document type and expiring permit each run and deletes them afterwards; reads the seeded Admin only.
/**
 * JOB-E8 — equipment documents expiring (#2527). The equipment manager opens expiring documents.
 * Goal oracle: a unit whose permit expires in 7 days is listed with its days left.
 */
import { test, expect } from '@playwright/test';
import { inDays, need, ORG_ID, serviceClient } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';

test.setTimeout(120_000);
const must = need('JOB-E8');
const db = serviceClient('JOB-E8');
// Unique per test run (not per module): --repeat-each reruns this module in parallel, and the asset
// code has a live-unique constraint, so a shared suffix would collide across repeats.
let run = '';
let assetId = ''; let typeId = '';
let manager: Awaited<ReturnType<typeof roleJobUser>>;

test.beforeEach(async () => {
  run = runId('e8');
  manager = await roleJobUser(db, 'equipment_manager', runId('e8-em'));
  assetId = must('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: `${run} crane`, default_unit: 'hours' }).select('id').single()).id;
  typeId = must('type', await db.from('document_types').insert({ org_id: ORG_ID, name: `${run} permit`, applies_to: 'equipment' }).select('id').single()).id;
  must('permit', await db.from('expiry_documents').insert({ org_id: ORG_ID, subject_kind: 'equipment', asset_id: assetId, type_id: typeId, number: 'PRM-7', expires_on: inDays(7) }).select('id').single());
});
test.afterEach(async () => {
  await db.from('expiry_documents').delete().eq('asset_id', assetId);
  await db.from('document_types').delete().eq('id', typeId);
  await db.from('equipment_assets').delete().eq('id', assetId);
  await manager.cleanup();
});

test('JOB-E8 an equipment manager sees a unit whose permit expires in 7 days, with its days left', async ({ page }) => {
  await manager.signIn(page);
  await page.goto('/equipment/expiring');
  const row = page.getByRole('row', { name: new RegExp(`${run} crane`) });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.getByText(`${run} permit`)).toBeVisible();
  await expect(row.getByRole('cell', { name: /^[67]$/ })).toBeVisible();
});

test('JOB-E8 the equipment manager renews an expiring permit from the list and it leaves the list', async ({ page }) => {
  await manager.signIn(page);
  await page.goto('/equipment/expiring');
  const row = page.getByRole('row', { name: new RegExp(`${run} crane`) });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.getByRole('link', { name: `Open the record of ${run} crane` })).toBeVisible();
  await row.getByRole('button', { name: `Renew ${run} permit of ${run} crane`, exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/^Expiry date/).fill(inDays(400));
  await form.getByRole('button', { name: 'Renew' }).click();
  // The save has landed when the confirmation shows (it renders after the PATCH returns). While the
  // dialog is open the app shell is `inert`, so the list rows are outside the accessibility tree and
  // a count-0 there proves nothing — assert the row has left only after the dialog has closed, then
  // read the database.
  await expect(page.getByRole('status').filter({ hasText: 'Document renewed' })).toBeVisible({ timeout: 20_000 });
  await expect(form).not.toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`${run} crane`) })).toHaveCount(0, { timeout: 20_000 });
  const doc = await db.from('expiry_documents').select('expires_on').eq('asset_id', assetId).single();
  expect(doc.data?.expires_on).toBe(inDays(400));
});
