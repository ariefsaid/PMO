// @e2e-isolation: self-isolated — owns its project, budget, approver and purchase and deletes them after the executive decision.
import { expect, test } from '@playwright/test';
import { signIn } from './helpers';
import { installJobTap, expectJobEvents } from './support/jobAnalytics';
import { ORG_ID, PM_ID, need, ok, serviceClient } from './support/jobFixtures';

test.setTimeout(120_000);

test('JOB-E13 an executive decides a purchase and records the job events', async ({ page }) => {
  const db = serviceClient('JOB-E13-executive');
  const tag = `E13-EXEC-${Date.now()}`;
  let projectId = '';
  let purchaseId = '';
  try {
    const executive = need('executive', await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('email', 'exec@acme.test').single());
    projectId = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: tag, status: 'Ongoing Project', project_manager_id: PM_ID }).select('id').single()).id;
    const budget = need('budget', await db.from('budget_versions').insert({ org_id: ORG_ID, project_id: projectId, name: tag, version: 1, status: 'Draft' }).select('id').single());
    ok('budget line', await db.from('budget_line_items').insert({ org_id: ORG_ID, budget_version_id: budget.id, category: 'Materials', budgeted_amount: 1_000_000 }));
    ok('budget activation', await db.from('budget_versions').update({ status: 'Active' }).eq('id', budget.id));
    ok('approver', await db.from('spend_approvers').insert({ org_id: ORG_ID, project_id: projectId, profile_id: executive.id }));
    purchaseId = need('purchase', await db.from('procurements').insert({ org_id: ORG_ID, title: `${tag} cable`, project_id: projectId, requested_by_id: '00000000-0000-0000-0000-0000000000a4', status: 'Requested', total_value: 400_000, budget_category: 'Materials' }).select('id').single()).id;
    await signIn(page, 'exec@acme.test');
    await installJobTap(page);
    await page.goto('/approvals?scope=procurement');
    await expectJobEvents(page, 'DIR-2', ['user_job_started']);
    await page.getByRole('button', { name: new RegExp(tag) }).first().click();
    await page.getByRole('link', { name: 'Open procurement' }).click();
    // The inbox stays drawn while the purchase page loads, and its preview has its own Approve button.
    await expect(page.getByTestId('procurement-status-badge')).toBeVisible();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 15_000 });
    await expectJobEvents(page, 'DIR-2', ['user_job_started', 'user_job_done']);
  } finally {
    if (purchaseId) {
      await db.from('procurement_status_events').delete().eq('procurement_id', purchaseId);
      await db.from('procurements').delete().eq('id', purchaseId);
    }
    if (projectId) {
      await db.from('spend_approvers').delete().eq('project_id', projectId);
      await db.from('budget_versions').delete().eq('project_id', projectId);
      await db.from('projects').delete().eq('id', projectId);
    }
  }
});
