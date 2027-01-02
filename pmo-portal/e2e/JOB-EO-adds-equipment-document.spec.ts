// @e2e-isolation: self-isolated — creates its own uniquely-named asset and document type each run and deletes them (and the added document) afterwards.
/**
 * AC-EO-ADD-001: the equipment officer collects a unit's permit into the register (chart step 40): opens the unit, adds a document with an expiry date.
 * Goal oracle: the document appears in the unit's Documents list with its number and expiry date, and is stored against that unit.
 */
import { test, expect } from '@playwright/test';
import { inDays, need, ORG_ID, serviceClient } from './support/jobJourney';
import { signIn, waitForFonts } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';

test.setTimeout(120_000);
const must = need('JOB-EO-ADD-DOC');
const db = serviceClient('JOB-EO-ADD-DOC');
let run = ''; let assetId = ''; let typeId = '';
let officer: Awaited<ReturnType<typeof roleJobUser>>;

test.beforeEach(async () => {
  run = runId('eo-adddoc');
  officer = await roleJobUser(db, 'equipment_officer', runId('eo-adddoc-eo'));
  assetId = must('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: `${run} crane`, default_unit: 'hours' }).select('id').single()).id;
  typeId = must('type', await db.from('document_types').insert({ org_id: ORG_ID, name: `${run} permit`, applies_to: 'equipment' }).select('id').single()).id;
});
test.afterEach(async () => {
  await db.from('expiry_documents').delete().eq('asset_id', assetId);
  await db.from('document_types').delete().eq('id', typeId);
  await db.from('equipment_assets').delete().eq('id', assetId);
  await officer.cleanup();
});

test('AC-EO-ADD-001 the equipment officer adds a document with an expiry date to a unit', async ({ page, browser }) => {
  await installJobTap(page);
  await officer.signIn(page);
  await page.goto(`/equipment/assets/${assetId}`);
  await expect(page.getByText('No documents on this record', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Add document' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/Document type/).selectOption({ label: `${run} permit` });
  await form.getByLabel(/^Number/).fill('PRM-77');
  await form.getByLabel(/^Issue date/).fill(inDays(-30));
  await form.getByLabel(/^Expiry date/).fill(inDays(300));
  await form.getByLabel(/^Kept at/).fill('Site office');
  await expectJobEvents(page, 'CF-EQ-5', ['user_job_started']);
  await form.getByRole('button', { name: 'Save document' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Document saved' })).toBeVisible({ timeout: 20_000 });
  await expect(form).not.toBeVisible();
  await expectJobEvents(page, 'CF-EQ-5', ['user_job_started', 'user_job_done']);
  await page.reload();
  await expect(page.getByRole('row', { name: new RegExp(`${run} permit.*PRM-77`) })).toBeVisible({ timeout: 20_000 });
  // #3849: at 1280 px Archive is on screen without a sideways scroll, and it opens its confirmation. The officer may
  // edit but not archive, so the Admin's page is the one with the widest Actions column.
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, 'admin@acme.test');
  await adminPage.goto(`/equipment/assets/${assetId}`);
  const archive = adminPage.getByRole('button', { name: 'Archive PRM-77' });
  await expect(archive).toBeVisible({ timeout: 20_000 });
  await waitForFonts(adminPage);
  const [archiveBox, tableBox] = [await archive.boundingBox(), await adminPage.locator('[data-slot="data-grid-table"]').filter({ has: archive }).locator('xpath=..').boundingBox()];
  expect(archiveBox!.x + archiveBox!.width).toBeLessThanOrEqual(tableBox!.x + tableBox!.width);
  await archive.click();
  await adminPage.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await adminContext.close();
  const doc = await db.from('expiry_documents').select('number, expires_on, subject_kind, archived_at').eq('asset_id', assetId).single();
  expect(doc.data).toMatchObject({ number: 'PRM-77', expires_on: inDays(300), subject_kind: 'equipment', archived_at: null });
});
