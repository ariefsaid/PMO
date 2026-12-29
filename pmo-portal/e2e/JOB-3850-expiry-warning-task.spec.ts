// @e2e-isolation: self-isolated — creates its own uniquely-named asset, document type and expired permit each run and deletes them afterwards.
/**
 * #3850: the equipment officer turns an expiry warning into a task, from the expiring documents list.
 * Goal oracle: the task exists and follows the document, the row shows its status and offers no second button after a reload,
 * and renewing the document closes the task with the reason "Document renewed".
 */
import { test, expect } from '@playwright/test';
import { inDays, need, ORG_ID, serviceClient } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';

test.setTimeout(150_000);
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
