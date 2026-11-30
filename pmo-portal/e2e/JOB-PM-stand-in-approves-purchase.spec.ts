// @e2e-isolation: self-isolated — its own organisation, two project manager logins and an engineer login, project, budget, approver row, purchase and stand-in; deletes the organisation and its users in finally.
// JOB-PM stand-in (#3233): a manager approves and stands in for another manager. A within-budget purchase routed to the
// manager away waits; the other manager cannot open it until named as stand-in for spending (OD-SCOPE-3 amendment), then
// approves it on the purchase page.
import { test, expect } from '@playwright/test';
import { inDays, serviceClient, need } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

test('JOB-PM a project manager standing in for another manager approves the purchase routed to them', async ({ page }) => {
  const db = serviceClient('JOB-PM-stand-in');
  const must = need('JOB-PM-stand-in');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Stand-in ${crypto.randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const away = await createJobRoleUser(db, org.id, 'project_manager');
  const standIn = await createJobRoleUser(db, org.id, 'project_manager');
  const requester = await createJobRoleUser(db, org.id, 'engineer');

  try {
    const project = must('project', await db.from('projects').insert({
      org_id: org.id, name: 'Wharf works', status: 'Ongoing Project', currency: 'USD', project_manager_id: away.id,
    }).select('id').single());
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Wharf budget', version: 1, status: 'Draft', currency: 'USD',
    }).select('id').single());
    must('budget line', await db.from('budget_line_items').insert({
      org_id: org.id, budget_version_id: version.id, category: 'Materials', budgeted_amount: 100_000,
    }).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id'));
    // The manager away is the project's named approver.
    must('approver', await db.from('spend_approvers').insert({ org_id: org.id, project_id: project.id, profile_id: away.id }).select('id'));
    const purchase = must('purchase', await db.from('procurements').insert({
      org_id: org.id, title: 'Fender rubber', project_id: project.id, requested_by_id: requester.id, status: 'Requested',
      total_value: 4_000, budget_category: 'Materials', currency: 'USD',
    }).select('id').single());

    // Before a stand-in is named, another manager's project is outside this manager's money: no record, no Approve.
    await standIn.signIn(page);
    await page.goto(`/procurement/${purchase.id}`);
    await expect(page.getByRole('heading', { name: "You don't have access to this record" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);

    // The manager away names the stand-in for this week and lets them decide spending, as they (or an Admin) do in the
    // approval settings.
    must('stand-in', await db.from('approval_stand_ins').insert({
      org_id: org.id, delegator_id: away.id, stand_in_id: standIn.id, starts_on: inDays(-1), ends_on: inDays(5), created_by: away.id,
      covers_spending: true,
    }).select('id'));

    // The goal: the manager standing in approves the purchase.
    await page.reload();
    await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 20_000 });
  } finally {
    removeJobOrganization(org.id);
    await requester.remove();
    await standIn.remove();
    await away.remove();
  }
});
