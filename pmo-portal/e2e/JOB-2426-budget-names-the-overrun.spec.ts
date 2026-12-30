// @e2e-isolation: self-isolated — owns a disposable organisation, a Project Manager login, one project, its budget and three paid claims; removes them in finally.
// #2426: a project manager opens a budget with two overruns. The first words under the title name the larger one with its
// amount, a press opens that category, and the next clause filters the list on the categories over budget.
import { test, expect } from '@playwright/test';
import { serviceClient, need, orgToday } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { managedProject } from './support/managedProject';

test('JOB-2426 the budget page names the largest overrun first and opens it', async ({ page }) => {
  const db = serviceClient('JOB-2426');
  const must = need('JOB-2426');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Budget overrun ${crypto.randomUUID()}`, default_currency: 'EUR', built_in_roles_enabled: true, management_views_enabled: true,
  }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    const project = must('project', await db.from('projects').insert(managedProject(manager.id, {
      org_id: org.id, name: 'Harbour office', status: 'Ongoing Project', currency: 'EUR',
    })).select('id').single());
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Office budget', version: 1, status: 'Draft', currency: 'EUR',
    }).select('id').single());
    const categories = ['Labor', 'Materials', 'Equipment', 'Vehicle'] as const;
    must('budget lines', await db.from('budget_line_items').insert(categories.map((category) => ({
      org_id: org.id, budget_version_id: version.id, category, budgeted_amount: 1_000,
    }))).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id').single());
    const at = new Date().toISOString();
    const spent = { Labor: 1_100, Materials: 1_300, Equipment: 950 } as const;
    must('paid claims', await db.from('expense_claims').insert((['Labor', 'Materials', 'Equipment'] as const).map((category) => ({
      org_id: org.id, kind: 'claim', claimant_id: manager!.id, project_id: project.id, budget_category: category, title: `${category} claim`,
      amount: spent[category], currency: 'EUR', status: 'Paid' as const, submitted_at: at, approved_at: at, paid_at: at, paid_on: orgToday(),
    }))).select('id'));

    await manager.signIn(page);
    await page.goto(`/projects/${project.id}/budget`);
    const finding = page.getByTestId('budget-finding');
    await expect(finding.getByRole('listitem')).toHaveText(['Materials is €300 over budget', '1 more over budget', '1 at risk']);

    await finding.getByRole('button', { name: '1 more over budget' }).click();
    await expect(page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: 'Over budget' })).toHaveAttribute('aria-pressed', 'true');
    // The lines come from one insert, so their order in the table is not fixed.
    await expect(page.getByRole('button', { name: /^Open .* budget details$/ })).toHaveCount(2);
    for (const category of ['Labor', 'Materials']) {
      await expect(page.getByRole('button', { name: `Open ${category} budget details` })).toBeVisible();
    }

    await finding.getByRole('button', { name: 'Materials is €300 over budget' }).click();
    const details = page.getByRole('dialog', { name: 'Materials' });
    await expect(details.getByText('€1,300', { exact: true }).first()).toBeVisible();
    await expect(details.getByText('Over budget', { exact: true })).toBeVisible();
  } finally {
    removeJobOrganization(org.id);
    await manager?.remove();
  }
});
