// @e2e-isolation: self-isolated — creates its own uniquely-named asset, document type and expired permit each run and deletes them afterwards.
/**
 * AC-RR-010: the equipment officer opens the expiring documents list and renews an expired equipment document.
 * Goal oracle: the expired permit is listed for the officer, and after the renewal it has left the list with its new date stored.
 */
import { test, expect } from '@playwright/test';
import { inDays, need, ORG_ID, serviceClient } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';

test.setTimeout(120_000);
const must = need('JOB-RR-EQDOC');
const db = serviceClient('JOB-RR-EQDOC');
let run = ''; let assetId = ''; let typeId = '';
let officer: Awaited<ReturnType<typeof roleJobUser>>;

test.beforeEach(async () => {
  run = runId('rr-eqdoc');
  officer = await roleJobUser(db, 'equipment_officer', runId('rr-eqdoc-eo'));
  assetId = must('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: `${run} crane`, default_unit: 'hours' }).select('id').single()).id;
  typeId = must('type', await db.from('document_types').insert({ org_id: ORG_ID, name: `${run} permit`, applies_to: 'equipment' }).select('id').single()).id;
  must('permit', await db.from('expiry_documents').insert({ org_id: ORG_ID, subject_kind: 'equipment', asset_id: assetId, type_id: typeId, number: 'PRM-9', expires_on: inDays(-5) }).select('id').single());
});
test.afterEach(async () => {
  await db.from('expiry_documents').delete().eq('asset_id', assetId);
  await db.from('document_types').delete().eq('id', typeId);
  await db.from('equipment_assets').delete().eq('id', assetId);
  await officer.cleanup();
});

test('AC-RR-010 the equipment officer renews an expired equipment document from the expiring list', async ({ page }) => {
  await officer.signIn(page);
  await page.goto('/equipment/expiring');
  const row = page.getByRole('row', { name: new RegExp(`${run} crane`) });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.getByText('Expired 5 days ago')).toBeVisible();
  await row.getByRole('button', { name: `Renew ${run} permit of ${run} crane`, exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/^Expiry date/).fill(inDays(400));
  await form.getByRole('button', { name: 'Renew' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Document renewed' })).toBeVisible({ timeout: 20_000 });
  await expect(form).not.toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`${run} crane`) })).toHaveCount(0, { timeout: 20_000 });
  const doc = await db.from('expiry_documents').select('expires_on, archived_at').eq('asset_id', assetId).single();
  expect(doc.data?.expires_on).toBe(inDays(400));
  expect(doc.data?.archived_at).toBeNull();
});
