// @e2e-isolation: self-isolated — owns a project, work order, submitted report and two disposable logins; all deleted in finally.
/**
 * JOB-3162 — the quantity surveyor attaches the paper-form photo to a report that is already sent (#3162), without withdrawing it.
 * Goal oracle: the photo is on the report and it is still submitted.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { orgDay } from './support/orgDay';

test.setTimeout(120_000);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('JOB-3162 a quantity surveyor adds the paper-form photo to a sent report', async ({ page }) => {
  const svc = serviceClient('JOB-3162');
  const run = runId('p3162');
  const author = await roleJobUser(svc, 'site_supervisor', runId('p3162-a'), 'Engineer');
  const qs = await roleJobUser(svc, 'quantity_surveyor', runId('p3162-q'), 'Engineer');
  let projectId = '';
  let workOrderId = '';
  let reportId = '';
  try {
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    reportId = need('report', await svc.from('daily_site_reports').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: workOrderId, work_date: await orgDay(),
      status: 'submitted', submitted_at: new Date().toISOString(), author_id: author.id,
    }).select('id').single()).id;

    await qs.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted');
  } finally {
    if (reportId) {
      const photos = (await svc.from('dsr_photos').select('file_path').eq('report_id', reportId)).data ?? [];
      if (photos.length) await svc.storage.from('site-report-photos').remove(photos.map((p) => p.file_path));
      ok('photos cleanup', await svc.from('dsr_photos').delete().eq('report_id', reportId));
      ok('report cleanup', await svc.from('daily_site_reports').delete().eq('id', reportId));
    }
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await qs.cleanup();
    await author.cleanup();
  }
});
