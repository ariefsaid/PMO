// @e2e-isolation: self-isolated — owns a project, work order and a disposable project administrator; documents, files and rows deleted in finally.
/** JOB-3124 — a project administrator adds a drawing to a work order in one form: pick the file, save, the drawing is on the work order with its file (#3124). */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('JOB-3124 one form adds the drawing and its file to a work order', async ({ page }) => {
  const svc = serviceClient('JOB-3124');
  const run = runId('d3124');
  const pa = await roleJobUser(svc, 'project_administrator', runId('d3124-pa'));
  let projectId = '';
  let workOrderId = '';
  try {
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    await pa.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    await page.getByRole('button', { name: 'Add document' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Title/).fill(`${run} general arrangement`);
    await dialog.getByLabel('File').setInputFiles({ name: 'ga.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await dialog.getByRole('button', { name: 'Add document', exact: true }).click();
    await expect.poll(async () => (await svc.from('project_documents').select('file_path').eq('work_order_id', workOrderId).maybeSingle()).data?.file_path ?? null, { timeout: 30_000 }).not.toBeNull();
  } finally {
    const docs = workOrderId ? (await svc.from('project_documents').select('file_path').eq('work_order_id', workOrderId)).data ?? [] : [];
    const paths = docs.map((d) => d.file_path).filter(Boolean) as string[];
    if (paths.length) await svc.storage.from('project-documents').remove(paths);
    if (workOrderId) ok('documents cleanup', await svc.from('project_documents').delete().eq('work_order_id', workOrderId));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await pa.cleanup();
  }
});
