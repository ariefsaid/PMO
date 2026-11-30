// @e2e-isolation: self-isolated — a throwaway organisation of its own (project, float with its custodian, the finance manager, administrator and executive logins); the whole organisation is removed in finally.
/**
 * JOB-SC-6.11 — the site's monthly cash plan, by the person who keeps the cash. The custodian (a Project Manager) drafts the month's plan on the float page,
 * adds a line and submits it; the plan then waits for its approver (the second person) and shows as Submitted with the planned amount.
 */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, orgProject } from './support/scopeStock';

test.setTimeout(240_000);

test('JOB-SC-6.11 the site custodian drafts the month plan with a line and submits it for approval', async ({ page }) => {
  const svc = serviceClient('JOB-SC-6.11');
  const run = runId('sc611');
  const org = await scopeOrg(svc, run);
  try {
    const custodian = await org.user('project_manager', 'custodian');
    const finance = await org.user('finance_manager');
    const admin = await org.user('administrator');
    const fx = await orgProject(svc, org.id, run, ['site'], custodian.id);
    // The float is established by Finance and its amount decided by the Administrator, as in the real process.
    const financeDb = await clientFor(finance);
    const adminDb = await clientFor(admin);
    const floatId = need('float', await financeDb.rpc('establish_imprest_float', { p_project: fx.projectId, p_custodian: custodian.id, p_amount: 5_000_000 })).valueOf() as string;
    const change = need('float change', await svc.from('imprest_float_changes').select('id').eq('float_id', floatId).single());
    ok('decide amount', await adminDb.rpc('decide_imprest_float_change', { p_change: change.id, p_approve: true, p_notes: null }));

    await custodian.signIn(page);
    await page.goto(`/imprest/${floatId}`);
    await page.getByRole('button', { name: 'New plan' }).first().click();
    await expect(page.getByText('Draft plan created')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Show lines' }).first().click();
    await page.getByLabel('Budget category').selectOption({ label: 'Vehicle' });
    await page.getByLabel('Planned amount').fill('2000000');
    await page.getByRole('button', { name: 'Save line' }).click();
    await page.getByRole('button', { name: 'Submit plan' }).click();

    // Goal: the plan stands as submitted with its planned amount, waiting for the approver.
    await expect(page.getByText('Submitted').first()).toBeVisible({ timeout: 20_000 });
    const plan = need('plan', await svc.from('imprest_plans').select('status, total').eq('float_id', floatId).single());
    expect(plan.status).toBe('Submitted');
    expect(Number(plan.total)).toBe(2_000_000);
  } finally {
    await org.drop();
  }
});
