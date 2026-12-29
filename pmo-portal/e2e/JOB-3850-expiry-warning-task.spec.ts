// @e2e-isolation: self-isolated — creates its own uniquely-named asset, document type and expired permit each run and deletes them afterwards.
/**
 * #3850: the equipment officer turns an expiry warning into a task, from the expiring documents list.
 * Goal oracle: the task exists and follows the document, the row shows its status and offers no second button after a reload,
 * and renewing the document closes the task with the reason "Document renewed".
 */
import { test, expect } from '@playwright/test';
import { inDays, need, ORG_ID, serviceClient } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { jobRoleUser } from './support/jobRole';
import { localePatch, overrideProfile } from './support/profile-override';
import { runId } from './support/jobFixtures';
import { waitForFonts } from './helpers';

test.setTimeout(150_000);
const LONG_PLACE = 'Gudang utama blok C dekat gerbang timur 2'; // 41 characters
const must = need('JOB-3850');
const db = serviceClient('JOB-3850');
let run = ''; let assetId = ''; let typeId = ''; let documentId = '';
let officer: Awaited<ReturnType<typeof roleJobUser>>;

test.beforeEach(async () => {
  run = runId('expiry-task');
  officer = await roleJobUser(db, 'equipment_officer', runId('expiry-task-eo'));
  assetId = must('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: `${run} truck`, default_unit: 'hours' }).select('id').single()).id;
  typeId = must('type', await db.from('document_types').insert({ org_id: ORG_ID, name: `${run} permit`, applies_to: 'equipment' }).select('id').single()).id;
  documentId = must('permit', await db.from('expiry_documents').insert({ org_id: ORG_ID, subject_kind: 'equipment', asset_id: assetId, type_id: typeId, number: 'PRM-3850', expires_on: inDays(-4) }).select('id').single()).id;
});
test.afterEach(async () => {
  await db.from('tasks').delete().eq('expiry_document_id', documentId);
  await db.from('expiry_documents').delete().eq('asset_id', assetId);
  await db.from('document_types').delete().eq('id', typeId);
  await db.from('equipment_assets').delete().eq('id', assetId);
  await officer.cleanup();
});

test('an expired vehicle document starts one task, which closes when the document is renewed', async ({ page }) => {
  await officer.signIn(page);
  await page.goto('/expiring-documents');
  const row = () => page.getByRole('row', { name: new RegExp(`${run} truck`) });
  await expect(row()).toBeVisible({ timeout: 20_000 });

  // One click on the row opens the follow-up dialog; the officer is the default assignee.
  await row().getByRole('button', { name: `Create task to renew ${run} permit of ${run} truck` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/What needs following up/)).toHaveValue(`Renew ${run} permit · ${run} truck`);
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await expect(dialog).not.toBeVisible({ timeout: 20_000 });

  // The row shows the task's status, and a second press is not offered.
  await expect(row().getByRole('link', { name: /^Open task:/ })).toBeVisible({ timeout: 20_000 });
  await expect(row().getByText('To do')).toBeVisible();
  await expect(row().getByRole('button', { name: /^Create task/ })).toHaveCount(0);
  const created = must('task', await db.from('tasks').select('id, status, assignee_id, project_id').eq('expiry_document_id', documentId));
  expect(created).toHaveLength(1);
  expect(created[0].project_id).toBeNull();

  // After a reload the row still shows the task and still offers no second button.
  await page.reload();
  await expect(row()).toBeVisible({ timeout: 20_000 });
  await expect(row().getByRole('link', { name: /^Open task:/ })).toBeVisible();
  await expect(row().getByRole('button', { name: /^Create task/ })).toHaveCount(0);

  // The officer renews the document on the existing form.
  await row().getByRole('button', { name: `Renew ${run} permit of ${run} truck` }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/^Expiry date/).fill(inDays(400));
  await form.getByRole('button', { name: 'Renew' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Document renewed' })).toBeVisible({ timeout: 20_000 });
  await expect(row()).toHaveCount(0, { timeout: 20_000 });

  // The system closed the task, with the reason.
  const closed = must('closed task', await db.from('tasks').select('status, closed_by_record_type, closed_by_record_status').eq('id', created[0].id).single());
  expect(closed.status).toBe('Done');
  expect(`${closed.closed_by_record_type}/${closed.closed_by_record_status}`).toBe('expiry_document/renewed');
  await page.goto(`/tasks/${created[0].id}`);
  await expect(page.getByText('Document renewed').first()).toBeVisible({ timeout: 20_000 });
});

/**
 * Picture fit: at 1280x720 in Indonesian, with a location of about 40 characters, the widest task status label ("Sedang
 * dikerjakan", stored as "In Progress") and an assignee with a long name, the whole Renew button stays inside the visible table
 * and the table does not scroll sideways. The location shows as a "Disimpan di: ..." line in the person cell; it is not a column.
 * Calculated widths (not measured), in px: person 240 + document 100 + expires 138 + days left 100 + task about 140 (the
 * widest status pill, about 116, plus cell padding 24) + actions 118 = 836 of 950. With the picture's wider document and days left
 * (120 each) it is 876. The old layout also drew "Kept at" as a column (127), which took the sum past 950.
 */
test('Indonesian 1280x720: the Renew button stays whole and the table does not scroll sideways', async ({ page }) => {
  let longAssetId = '';
  const assignee = await jobRoleUser({ service: db, jobRole: 'storekeeper', run: runId('expiry-task-long'), displayName: 'Sample Assignee With A Very Long Display Name' });
  try {
    // The first row has a normal-length name and the open task; the second keeps a long name (the widest the person column must take).
    must('short name', await db.from('equipment_assets').update({ name: `Truck ${run.slice(-4)}` }).eq('id', assetId).select('id'));
    must('location', await db.from('expiry_documents').update({ location_note: LONG_PLACE }).eq('id', documentId).select('id'));
    longAssetId = must('long asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: `${run}-L`, name: `${run} long vehicle name`, default_unit: 'hours' }).select('id').single()).id;
    must('long permit', await db.from('expiry_documents').insert({ org_id: ORG_ID, subject_kind: 'equipment', asset_id: longAssetId, type_id: typeId, number: 'PRM-3851', location_note: LONG_PLACE, expires_on: inDays(-4) }).select('id'));
    must('task', await db.from('tasks').insert({ org_id: ORG_ID, name: `Perpanjang ${run}`, status: 'In Progress', assignee_id: assignee.id, created_by: officer.id, end_date: inDays(30), expiry_document_id: documentId }).select('id'));
    await page.setViewportSize({ width: 1280, height: 720 });
    await officer.signIn(page);
    await overrideProfile(page, localePatch('id'));
    await page.goto('/expiring-documents');
    await expect(page.getByText('Sedang dikerjakan')).toBeVisible({ timeout: 20_000 });
    for (const name of [`Truck ${run.slice(-4)}`, `${run} long vehicle name`]) {
      const row = page.getByRole('row', { name: new RegExp(name) });
      await expect(row).toBeVisible({ timeout: 20_000 });
      const renew = row.getByRole('button', { name: new RegExp(`^Perpanjang ${run} permit`) });
      await expect(renew).toBeVisible();
      await expect(row.getByText(`Disimpan di: ${LONG_PLACE}`)).toBeVisible();
      await waitForFonts(page);
      const fit = await renew.evaluate((button) => {
        let scroller: HTMLElement | null = button.parentElement;
        while (scroller && !(scroller.scrollWidth > scroller.clientWidth + 1 || /(auto|scroll)/.test(getComputedStyle(scroller).overflowX))) scroller = scroller.parentElement;
        const area = (scroller ?? document.documentElement).getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return {
          insideLeft: box.left >= area.left - 0.5,
          insideRight: box.right <= area.right + 0.5,
          scrollsSideways: scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : false,
        };
      });
      expect(fit.insideRight, `the whole Renew button of ${name} lies inside the visible table`).toBe(true);
      expect(fit.insideLeft).toBe(true);
      expect(fit.scrollsSideways, 'the table does not scroll sideways').toBe(false);
    }
  } finally {
    await db.from('tasks').delete().eq('expiry_document_id', documentId);
    if (longAssetId) { await db.from('expiry_documents').delete().eq('asset_id', longAssetId); await db.from('equipment_assets').delete().eq('id', longAssetId); }
    await assignee.cleanup();
  }
});
