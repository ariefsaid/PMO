// @e2e-isolation: self-isolated — each Finance journey owns its organisation, project, records, and files.
// Requires migration 3010, local Supabase Storage, and the service and anon keys supplied by scripts/e2e-local.sh.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openRowMenu } from './document-file-upload.helpers';
import { ok } from './support/jobFixtures';
import { need, serviceClient } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { seedSession, signInJourneyActor } from './support/seedSession';
import { openWorkOrderArea } from './support/workOrderArea';

const PDF = fileURLToPath(new URL('./fixtures/tiny-upload.pdf', import.meta.url));
const FILE_NAME = 'tiny-upload.pdf';
const BUCKET = 'project-documents';
const SURFACES = ['Project Documents', 'SPK work-order Documents'] as const;
const REJECTIONS = [
  { description: 'the upload URL cannot be signed', method: 'POST' },
  { description: 'storage rejects the signed upload', method: 'PUT' },
] as const;

test.setTimeout(180_000);

for (const surface of SURFACES) {
  test(`JOB-3515 Finance can retry a failed upload in ${surface} without leaving an empty Draft`, async ({ page }) => {
    const db = serviceClient('JOB-3515');
    const must = need('JOB-3515');
    const suffix = crypto.randomUUID().slice(0, 8);
    const title = `Drawing ${suffix}`;
    const code = `FU-${suffix}`;
    const category = 'Drawing';
    const revision = 'B';
    const docDate = '2026-12-01';
    const org = must('organisation', await db.from('organizations').insert({
      name: `Failed upload ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true,
    }).select('id').single());

    const storedPaths = new Set<string>();
    let finance: Awaited<ReturnType<typeof jobRoleUser>> | undefined;
    let manager: Awaited<ReturnType<typeof jobRoleUser>> | undefined;
    try {
      finance = await jobRoleUser({ service: db, org: org.id, jobRole: 'finance_officer' });
      manager = await jobRoleUser({ service: db, org: org.id, jobRole: 'project_manager' });
      const project = must('project', await db.from('projects').insert({
        org_id: org.id, name: `Quay ${suffix}`, status: 'Ongoing Project', project_manager_id: manager.id,
      }).select('id').single());
      const workOrder = surface === 'SPK work-order Documents'
        ? must('SPK work order', await db.from('work_orders').insert({
          org_id: org.id, project_id: project.id, title: `SPK ${suffix}`, wo_number: `SPK-${suffix}`,
          status: 'Issued', issued_at: new Date().toISOString(), tax_treatment: 'exclusive', tax_amount: 0,
        }).select('id').single())
        : null;

      const projectDocuments = async () => must('read project documents', await db
        .from('project_documents').select('id, org_id, project_id, work_order_id, author_id, title, code, category, revision, doc_date, status, source, file_path')
        .eq('org_id', org.id).eq('project_id', project.id));

      await signInJourneyActor(page, finance.email, finance.password);
      if (workOrder) {
        await page.goto(`/work-orders/${workOrder.id}`);
        await openWorkOrderArea(page, 'documents');
      } else {
        await page.goto(`/projects/${project.id}`);
        await page.getByRole('tab', { name: 'Documents', exact: true }).click();
      }
      const emptyRegister = page.getByText(workOrder
        ? 'No visible documents are linked to this work order yet.'
        : 'No documents yet', { exact: true });
      await expect(emptyRegister).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: 'Add document', exact: true }).click();
      if (!workOrder) await page.getByRole('menuitem', { name: 'Upload a document' }).click();

      const dialog = page.getByRole('dialog', { name: 'Add document' });
      const titleInput = dialog.getByLabel(/title/i);
      const codeInput = dialog.getByLabel('Code', { exact: true });
      const categoryInput = dialog.getByLabel(/category/i);
      const revisionInput = dialog.getByLabel('Revision', { exact: true });
      const dateInput = dialog.getByLabel('Document date', { exact: true });
      const fileInput = dialog.getByLabel('File', { exact: true });
      const chooseFile = dialog.getByRole('button', { name: 'Choose file', exact: true });
      const submit = dialog.getByRole('button', { name: 'Add document', exact: true });
      const pdfBytes = await readFile(PDF);
      await titleInput.fill(title);
      await codeInput.fill(code);
      await categoryInput.selectOption(category);
      await revisionInput.fill(revision);
      await dateInput.fill(docDate);
      await dateInput.blur();
      const displayedDate = await dateInput.inputValue();
      await fileInput.setInputFiles(PDF);

      const storageRoute = `/storage/v1/object/upload/sign/${BUCKET}/`;
      const projectUpload = (url: URL) => url.pathname.startsWith(`${storageRoute}${org.id}/${project.id}/`);
      let rejectMethod: 'POST' | 'PUT' | undefined;
      await page.route(projectUpload, async (route) => {
        const method = route.request().method();
        if (method === 'PUT') {
          storedPaths.add(new URL(route.request().url()).pathname.slice(storageRoute.length));
        }
        if (method !== rejectMethod) {
          await route.fallback();
          return;
        }
        await route.fulfill({
          status: 500,
          headers: { 'access-control-allow-origin': '*' },
          json: { message: 'Upload failed' },
        });
      });

      const warnings = page.locator('[data-sonner-toast]').filter({ hasText: /no document was added/i });
      for (const [index, rejection] of REJECTIONS.entries()) {
        await test.step(rejection.description, async () => {
          rejectMethod = rejection.method;
          const [upload, discard] = await Promise.all([
            page.waitForResponse((response) => projectUpload(new URL(response.url())) && response.request().method() === rejection.method),
            page.waitForResponse((response) => new URL(response.url()).pathname === '/rest/v1/rpc/discard_own_empty_draft_document'
              && response.request().method() === 'POST'),
            submit.click(),
          ]);
          expect(upload.status()).toBe(500);
          expect(discard.ok()).toBe(true);
          await expect(warnings).toHaveCount(index + 1);
          await expect(warnings.and(page.locator('[data-front="true"]'))).toBeVisible();
          expect(await projectDocuments()).toEqual([]);

          await expect(dialog).toBeVisible();
          for (const [input, value] of [
            [titleInput, title], [codeInput, code], [categoryInput, category],
            [revisionInput, revision], [dateInput, displayedDate],
          ] as const) {
            await expect(input).toBeVisible();
            await expect(input).toBeEnabled();
            await expect(input).toHaveValue(value);
          }
          await expect(chooseFile).toBeVisible();
          await expect(chooseFile).toBeEnabled();
          await expect(dialog.getByText(FILE_NAME, { exact: true })).toBeVisible();
          expect(await fileInput.evaluate((input: HTMLInputElement) => Array.from(input.files ?? [], (file) => ({
            name: file.name, size: file.size,
          })))).toEqual([{ name: FILE_NAME, size: pdfBytes.length }]);
          await expect(submit).toBeEnabled();
          await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
        });
      }

      rejectMethod = undefined;
      const [upload] = await Promise.all([
        page.waitForResponse((response) => projectUpload(new URL(response.url())) && response.request().method() === 'PUT'),
        submit.click(),
      ]);
      expect(upload.ok()).toBe(true);
      await expect(dialog).toBeHidden();

      await page.reload();
      if (workOrder) await openWorkOrderArea(page, 'documents');
      // After the reload the tab can already carry its count ("Documents 1"), so match the start of the name.
      else await page.getByRole('tab', { name: /^Documents\b/ }).click();

      const row = page.getByRole('row').filter({ has: page.getByText(title, { exact: true }) });
      await expect(row).toHaveCount(1, { timeout: 20_000 });
      await expect(row.getByText('Draft', { exact: true })).toBeVisible();
      await expect(row.getByText(FILE_NAME, { exact: true })).toBeVisible();
      const rows = await projectDocuments();
      expect(rows).toHaveLength(1);
      const [draft] = rows;
      const filePath = `${org.id}/${project.id}/${draft.id}/${FILE_NAME}`;
      expect(draft).toMatchObject({
        org_id: org.id, project_id: project.id, work_order_id: workOrder?.id ?? null, author_id: finance.id,
        title, code, category, revision, doc_date: docDate, status: 'Draft', source: 'upload', file_path: filePath,
      });
      const storedFile = must('load the attached file', await db.storage.from(BUCKET).download(filePath));
      expect(Buffer.from(await storedFile.arrayBuffer())).toEqual(pdfBytes);

      if (!workOrder) {
        await openRowMenu(page, row);
        await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toHaveCount(0);
      } else {
        await expect(row.getByRole('button', { name: `Replace file for ${title}` })).toBeVisible();
        await expect(row.getByRole('button', { name: /delete/i })).toHaveCount(0);
      }

      // Verify the same Finance login is still denied a normal table deletion.
      const financeApi = await seedSession(finance.email, finance.password);
      const deleted = must('Finance table DELETE', await financeApi.from('project_documents')
        .delete().eq('id', draft.id).select('id'));
      expect(deleted).toEqual([]);
      expect(await projectDocuments()).toEqual(rows);
    } finally {
      try {
        if (storedPaths.size) ok('remove uploaded fixture files', await db.storage.from(BUCKET).remove([...storedPaths]));
      } finally {
        removeJobOrganization(org.id);
        await manager?.cleanup();
        await finance?.cleanup();
      }
    }
  });
}
