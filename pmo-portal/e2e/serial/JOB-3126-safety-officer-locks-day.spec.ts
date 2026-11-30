// @e2e-isolation: serial — the work-order safety section only renders while the organisation-wide safety-records switch is on; the spec sets it for the run and restores the prior value. It owns its project, work order and safety day, deleted in finally.
/**
 * JOB-3126 — the safety officer locks a safety day another person started (#3126). Goal oracle: the day shows as locked, no refusal.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { orgToday } from '../support/jobJourney';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3126 the safety officer locks a safety day the site supervisor started', async ({ page }) => {
  const svc = serviceClient('JOB-3126');
  const run = runId('s3126');
  const starter = await roleJobUser(svc, 'site_supervisor', runId('s3126-sup'), 'Engineer');
  const officer = await roleJobUser(svc, 'safety_officer', runId('s3126-off'), 'Engineer');
  let switchBefore = false;
  let switchTouched = false;
  let projectId = '';
  let workOrderId = '';
  let dayId = '';
  try {
    switchBefore = Boolean(need('org switch read', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single()).safety_records_enabled);
    ok('org switch on', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    switchTouched = true;
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    dayId = need('day', await svc.from('safety_days').insert({ org_id: ORG_ID, project_id: projectId, work_order_id: workOrderId, work_date: orgToday(), author_id: starter.id }).select('id').single()).id;

    await officer.signIn(page);
    await page.goto(`/safety-days/${dayId}`);
    await page.getByTestId('safety-submit').click();
    await page.getByRole('button', { name: 'Submit and lock' }).last().click();
    await expect(page.getByText('Locked').first()).toBeVisible({ timeout: 15_000 });
  } finally {
    if (workOrderId) ok('safety days cleanup', await svc.from('safety_days').delete().eq('work_order_id', workOrderId));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    if (switchTouched) ok('org switch restore', await svc.from('organizations').update({ safety_records_enabled: switchBefore }).eq('id', ORG_ID));
    await officer.cleanup();
    await starter.cleanup();
  }
});
