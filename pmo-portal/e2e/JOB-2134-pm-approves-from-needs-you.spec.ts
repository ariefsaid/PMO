// @e2e-isolation: self-isolated — owns its organisation, two logins, project, budget, approver row and purchase; removes them in finally.
// JOB-2134: a Project Manager opens Needs you, sees the waiting purchase first (no company figures above it), approves it
// from the row, and it leaves the queue.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { localePatch, overrideProfile } from './support/profile-override';

test.setTimeout(120_000);

test('JOB-2134 a Project Manager approves the one purchase waiting in Needs you and it leaves the list', async ({ page }) => {
  const db = serviceClient('JOB-2134');
  const tag = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({ name: `Queue ${tag}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const people: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];
  try {
    const manager = await createJobRoleUser(db, org.id, 'project_manager');
    people.push(manager);
    const requester = await createJobRoleUser(db, org.id, 'engineer');
    people.push(requester);
    const project = need('project', await db.from('projects').insert({ org_id: org.id, name: `Project ${tag}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id }).select('id').single());
    const budget = need('budget', await db.from('budget_versions').insert({ org_id: org.id, project_id: project.id, name: 'Budget', version: 1, status: 'Draft', currency: 'USD' }).select('id').single());
    need('budget line', await db.from('budget_line_items').insert({ org_id: org.id, budget_version_id: budget.id, category: 'Materials', budgeted_amount: 100_000 }).select('id'));
    need('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', budget.id).select('id'));
    need('approver', await db.from('spend_approvers').insert({ org_id: org.id, project_id: project.id, profile_id: manager.id }).select('id'));
    const title = `Rebar ${tag}`;
    const purchase = need('purchase', await db.from('procurements').insert({ org_id: org.id, project_id: project.id, title, requested_by_id: requester.id, status: 'Requested', total_value: 1000, budget_category: 'Materials', currency: 'USD' }).select('id').single());

    await overrideProfile(page, localePatch('en'));
    await manager.signIn(page);
    await page.goto('/procurement?view=table');
    await page.getByRole('combobox', { name: 'Procurement lists' }).selectOption('needs-you');
    const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: `Open ${title}` }) });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row).toContainText(`Project ${tag}`);
    await expect(page.getByRole('heading', { level: 2, name: 'Procurement list' })).toBeAttached();
    await expect(page.getByRole('region', { name: 'Procurement stages' })).toHaveCount(0);
    await expect(page.getByTestId('summary-total-ordered')).toHaveCount(0);

    await row.getByRole('button', { name: 'Row actions' }).click();
    await page.getByRole('menuitem', { name: 'Approve', exact: true }).click();
    await page.getByRole('dialog', { name: 'Approve this procurement?' }).getByRole('button', { name: 'Approve', exact: true }).click();

    await expect(row).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByText('Nothing needs your attention')).toBeVisible();
    await expect.poll(async () => (await db.from('procurements').select('status').eq('id', purchase.id).single()).data?.status).toBe('Approved');
  } finally {
    removeJobOrganization(org.id);
    for (const person of people.reverse()) await person.remove();
  }
});
