// @e2e-isolation: self-isolated — owns its client, project, work order, contract line and confirmed acceptance (a confirmed acceptance is permanent, so the project is archived at the end), plus two disposable job-role logins.
// JOB-RR1130-C1 (role rights, 2875): the Lead Engineer opens the billing plan and sees work the client accepted that nobody has claimed, with its age;
// the Project Control Manager reaches the same page. Neither is a Finance login. Nothing is raised.
import { test, expect } from '@playwright/test';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';
import { inDays } from './support/jobJourney';

test.setTimeout(150_000);

test('JOB-RR1130-C1 a Lead Engineer and a Project Control Manager read the billing plan: accepted, not claimed, and how long it has waited', async ({ page }) => {
  const db = serviceClient('JOB-RR1130-C1');
  const run = runId('rr-c1');
  const lead = await jobRoleUser({ service: db, jobRole: 'lead_engineer', run: `${run}-lead` });
  const pcm = await jobRoleUser({ service: db, jobRole: 'project_control_manager', run: `${run}-pcm` });
  let projectId = '';
  try {
    const finance = need('finance user', await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('email', 'finance@acme.test').single()).id as string;
    const companyId = need('client', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} Client`, type: 'Client' }).select('id').single()).id as string;
    projectId = need('project', await db.from('projects').insert({
      org_id: ORG_ID, name: run, status: 'Ongoing Project', currency: 'IDR', client_id: companyId, contract_value: 100_000_000,
      tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 12, tax_base_numerator: 11, tax_base_denominator: 12,
    }).select('id').single()).id as string;
    const boqId = need('boq', await db.from('boq_items').insert({
      org_id: ORG_ID, project_id: projectId, item_code: 'RR-1', description: `${run} item`, unit: 'm', quantity: 100, rate: 1000, earning_basis: 'unit_rate', line_no: 1,
    }).select('id').single()).id as string;
    const woId = need('work order', await db.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} order`, status: 'Issued', order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'IDR',
    }).select('id').single()).id as string;
    ok('order line', await db.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: woId, boq_item_id: boqId, quantity: 20 }));
    const acceptanceId = need('acceptance', await db.from('work_order_acceptances').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: woId, acceptance_date: inDays(-10), is_final: false, status: 'Confirmed',
      prepared_by: finance, confirmed_by: finance, confirmed_at: new Date(Date.now() - 10 * 86_400_000).toISOString(), confirm_basis: 'standard',
    }).select('id').single()).id as string;
    ok('acceptance line', await db.from('work_order_acceptance_lines').insert({ acceptance_id: acceptanceId, boq_item_id: boqId, quantity: 12 }));

    await lead.signIn(page);
    await page.goto('/finance/billing-plan');
    const lineRow = page.getByTestId('billing-plan-line').filter({ hasText: run });
    await expect(lineRow).toBeVisible({ timeout: 30_000 });
    await expect(lineRow.getByTestId('billing-plan-age')).toContainText(/\b(9|10|11) (days since accepted|hari sejak diterima)/);

    await pcm.signIn(page);
    await page.goto('/finance/billing-plan');
    await expect(page.getByTestId('billing-plan-line').filter({ hasText: run })).toBeVisible({ timeout: 30_000 });

    const claims = await db.from('progress_claims').select('id', { count: 'exact', head: true }).eq('project_id', projectId);
    expect(claims.count).toBe(0);
  } finally {
    if (projectId) ok('archive project', await db.from('projects').update({ archived_at: new Date().toISOString() }).eq('id', projectId));
    await lead.cleanup();
    await pcm.cleanup();
  }
});
