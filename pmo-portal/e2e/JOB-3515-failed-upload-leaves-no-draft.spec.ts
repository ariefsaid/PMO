// @e2e-isolation: self-isolated — its own organisation, a Finance user and a Project Manager, one project; the storage upload is made to fail in the browser; deletes the organisation and its users in finally.
// JOB-3515 (a failed upload must not leave an empty Draft document behind). Goal: Finance, who may add documents but may not delete them, adds a document with a file, the upload fails,
// the form stays open with the typed details for a retry, and no empty Draft is left in the register, also after a reload. The clean-up goes through the author-only discard action (migration 3010), not a wider delete.
// Runtime prerequisites: migration 3010 applied (scripts/e2e-local.sh resets and applies all), SUPABASE_SERVICE_ROLE_KEY from that script. Command: cd pmo-portal && ../scripts/with-test-lock.sh npx playwright test --project=chromium e2e/JOB-3515-failed-upload-leaves-no-draft.spec.ts
import { test, expect } from '@playwright/test';
import { need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

test('JOB-3515 a failed upload leaves no empty Draft for Finance, and the form keeps the typed details', async ({ page }) => {
  const db = serviceClient('JOB-3515');
  const must = need('JOB-3515');
  const suffix = crypto.randomUUID().slice(0, 8);
  const title = `Failed upload ${suffix}`;
  const org = must('organisation', await db.from('organizations').insert({ name: `Failed upload ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  let finance: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    finance = await createJobRoleUser(db, org.id, 'finance_officer');
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: `Quay ${suffix}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id }).select('id').single());
    await finance.signIn(page);
    const uploadSigning = `**/storage/v1/object/upload/sign/project-documents/${org.id}/${project.id}/**`;
    await page.route(uploadSigning, (route) => route.fulfill({ status: 500, json: { message: 'upload failed' } }));
    await page.goto(`/projects/${project.id}`);
    await page.getByRole('tab', { name: 'Documents' }).click();
    await page.getByRole('button', { name: /add document/i }).click();
    await page.getByRole('menuitem', { name: 'Upload a document' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/title/i).fill(title);
    await dialog.getByLabel(/code/i).fill(`FU-${suffix}`);
    await dialog.getByLabel(/category/i).selectOption('Drawing');
    await dialog.getByLabel('File').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
    const [uploadResponse] = await Promise.all([
      page.waitForResponse(uploadSigning),
      dialog.getByRole('button', { name: /^add document$/i }).click(),
    ]);
    expect(uploadResponse.status()).toBe(500);

    // The form stays open with what was typed, so the upload can be tried again.
    await expect(page.getByRole('alert', { includeHidden: true }).filter({ hasText: /no document was added/i })).toBeAttached();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/title/i)).toHaveValue(title);
    await expect(dialog.getByLabel(/code/i)).toHaveValue(`FU-${suffix}`);
    // The discard ran as the author and left the register empty.
    await expect.poll(async () => (await db.from('project_documents').select('id').eq('project_id', project.id)).data?.length ?? -1, { timeout: 20_000 }).toBe(0);

    // After a reload the register shows no such document either.
    await page.unroute(uploadSigning);
    await page.reload();
    await page.getByRole('tab', { name: 'Documents' }).click();
    await expect(page.getByText('No documents yet', { exact: true })).toBeVisible();
  } finally {
    removeJobOrganization(org.id);
    await manager?.remove();
    await finance?.remove();
  }
});
