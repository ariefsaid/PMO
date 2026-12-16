// @e2e-isolation: self-isolated — its own organisation, a Finance user and a Project Manager, one project; the storage upload is made to fail in the browser; deletes the organisation and its users in finally.
// JOB-3515 (a failed upload must not leave an empty Draft document behind). Goal: Finance, who may add documents but may not delete them, adds a document with a file, the upload fails,
// the form stays open with the typed details for a retry, and no empty Draft is left in the register, also after a reload. The clean-up goes through the author-only discard action (migration 3010), not a wider delete.
// Runtime prerequisites: migration 3010 applied (scripts/e2e-local.sh resets and applies all), SUPABASE_SERVICE_ROLE_KEY from that script. Command: cd pmo-portal && ../scripts/with-test-lock.sh npx playwright test --project=chromium e2e/JOB-3515-failed-upload-leaves-no-draft.spec.ts
import { test, expect } from '@playwright/test';
import { need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

test('JOB-3515 a failed upload leaves no empty Draft for Finance, and the form keeps the typed details', async ({ browser }) => {
  const db = serviceClient('JOB-3515');
  const must = need('JOB-3515');
  const suffix = crypto.randomUUID().slice(0, 8);
  const title = `Failed upload ${suffix}`;
  const org = must('organisation', await db.from('organizations').insert({ name: `Failed upload ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const finance = await createJobRoleUser(db, org.id, 'finance_officer');
  const manager = await createJobRoleUser(db, org.id, 'project_manager');
  const context = await browser.newContext();
  try {
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: `Quay ${suffix}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id }).select('id').single());
    const page = await context.newPage();
    await finance.signIn(page);
    // Every file upload to storage fails, as on a dropped connection.
    await page.route('**/storage/v1/object/**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'upload failed' }) }));
    await page.goto(`/projects/${project.id}`);
    await page.getByRole('tab', { name: 'Documents' }).click();
    await page.getByRole('button', { name: /add document/i }).click();
    await page.getByRole('menuitem', { name: 'Upload a document' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/title/i).fill(title);
    await dialog.getByLabel(/code/i).fill(`FU-${suffix}`);
    await dialog.getByLabel(/category/i).selectOption('Drawing');
    await dialog.getByLabel('File').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
    await dialog.getByRole('button', { name: /^add document$/i }).click();

    // The form stays open with what was typed, so the upload can be tried again.
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/title/i)).toHaveValue(title);
    // No empty Draft is left behind (the discard ran as the author), and nobody else's rows are touched.
    await expect.poll(async () => (await db.from('project_documents').select('id').eq('project_id', project.id)).data?.length ?? -1, { timeout: 20_000 }).toBe(0);

    // After a reload the register shows no such document either.
    await page.unroute('**/storage/v1/object/**');
    await page.reload();
    await page.getByRole('tab', { name: 'Documents' }).click();
    await expect(page.getByText(title)).toHaveCount(0);
  } finally {
    await context.close();
    removeJobOrganization(org.id);
    await manager.remove();
    await finance.remove();
  }
});
