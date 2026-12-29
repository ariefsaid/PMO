// @e2e-isolation: serial — the safety day page only renders while the organisation-wide safety-records switch is on; the spec sets it for the run and restores the prior value. It owns its project, work order and day, deleted in finally.
/**
 * #3093 — the safety officer opens a day's safety record. Goal oracle: the breadcrumb names the record (never "Not found")
 * and the work order link in the header reads the work order's number, not a generic label.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { openWorkOrderArea } from '../support/workOrderArea';

test.setTimeout(120_000);

test('JOB-3093 the safety officer opens a safety day and sees the work order number and a named breadcrumb', async ({ page }) => {
  const svc = serviceClient('JOB-3093');
  const run = runId('3093');
  const safetyOfficer = await roleJobUser(svc, 'safety_officer', runId('3093-so'));
  let switchBefore = false;
  let switchTouched = false;
  let projectId = '';
  let workOrderId = '';
  try {
    const org = need('org switch read', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single());
    switchBefore = Boolean(org.safety_records_enabled);
    ok('org switch on', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    switchTouched = true;
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    const wo = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} vessel erection`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id, wo_number').single());
    workOrderId = wo.id;
    const label = wo.wo_number || `${run} vessel erection`;

    await safetyOfficer.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    await page.getByTestId('safety-section').getByTestId('safety-new-day').click();
    await expect(page).toHaveURL(/\/safety-days\/new\?/, { timeout: 15_000 });

    await expect(page.getByTestId('safety-day-status')).toBeVisible({ timeout: 20_000 });
    const crumbs = page.getByRole('navigation', { name: /breadcrumb/i });
    const expectNamed = async () => {
      await expect(crumbs).toContainText('Safety day', { timeout: 15_000 });
      await expect(crumbs).not.toContainText('Not found');
      await expect(crumbs.getByRole('link', { name: label })).toBeVisible();
      await expect(page.getByRole('main').getByRole('link', { name: label })).toHaveAttribute('href', `/work-orders/${workOrderId}`);
    };
    await expectNamed();
    // The first entry saves the day: the saved record is named the same way.
    await page.getByTestId('safety-officer').getByRole('textbox', { name: /^Report/ }).fill(`${run} briefing held`);
    await page.getByTestId('safety-officer-add').click();
    await expect(page).toHaveURL(/\/safety-days\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expectNamed();
  } finally {
    if (workOrderId) ok('safety days cleanup', await svc.from('safety_days').delete().eq('work_order_id', workOrderId));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    if (switchTouched) ok('org switch restore', await svc.from('organizations').update({ safety_records_enabled: switchBefore }).eq('id', ORG_ID));
    await safetyOfficer.cleanup();
  }
});
