// @e2e-isolation: self-isolated — owns its client, project, issued work order and billing-officer login; deletes them in finally; no organisation setting changes.
// Scope 3.4.15 on screen as the job role: the billing officer opens the monthly billing plan, finds the work order's unclaimed value as a candidate,
// picks it to see it against the month, and leaves; nothing is claimed or invoiced, and the pick is gone when the page is opened again.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('JOB-SC-3.4.15 billing officer picks a billing plan candidate, sees it against the month, and nothing is claimed or invoiced', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.4.15');
  const run = runId('sc3415');
  const officer = await roleJobUser(svc, 'billing_officer', `${run}-bill`);
  let companyId = ''; let projectId = ''; let woId = '';
  try {
    companyId = need('client', await svc.from('companies').insert({ org_id: ORG_ID, name: `${run} Client`, type: 'Client' }).select('id').single()).id;
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} plan project`, status: 'Ongoing Project', currency: 'USD', client_id: companyId, contract_value: 1_000_000, tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id').single()).id;
    woId = crypto.randomUUID();
    ok('work order', await svc.from('work_orders').insert({
      id: woId, org_id: ORG_ID, project_id: projectId, title: `${run} order`, status: 'Issued', wo_number: `WO-${run.slice(-8)}`,
      issued_at: new Date().toISOString(), order_value: 250_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));

    await officer.signIn(page);
    await page.goto(`/finance/billing-plan?project=${projectId}`);
    const line = page.getByTestId('billing-plan-line').filter({ hasText: `WO-${run.slice(-8)}` });
    await expect(line).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('billing-plan-statement')).toContainText('Candidates only. Nothing here raises a claim or an invoice.');
    await expect(page.getByTestId('billing-plan-picked')).toContainText('0');
    await line.getByRole('checkbox').check();
    await expect(page.getByTestId('billing-plan-picked')).toContainText('250,000');

    // Nothing was claimed or invoiced by picking.
    expect((await svc.from('progress_claims').select('id').eq('project_id', projectId)).data).toHaveLength(0);
    expect((await svc.from('sales_invoices').select('id').eq('project_id', projectId)).data).toHaveLength(0);

    // The picks are the officer's to hold: they reset when the page is opened again.
    await page.reload();
    await expect(page.getByTestId('billing-plan-line').filter({ hasText: `WO-${run.slice(-8)}` })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('billing-plan-picked')).not.toContainText('250,000');
  } finally {
    await cleanupAll(svc, [['work_orders', 'id', woId ? [woId] : []], ['projects', 'id', projectId ? [projectId] : []], ['companies', 'id', companyId ? [companyId] : []]]);
    await officer.cleanup();
  }
});
