// @e2e-isolation: self-isolated — owns an organisation, its Admin and two job logins, one project and one equipment plan; changes no shared setting.
/**
 * JOB-3845B — a Project Administrator checks the month's equipment plan of a project where another person made it.
 * Goal oracle: the page does not claim that no plan exists; it says that none is visible to this person and which plans they see.
 */
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { jobRoleUser } from './support/jobRole';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

test('JOB-3845B a Project Administrator is told which equipment plans they see, not that none exists', async ({ page }) => {
  const db = serviceClient('JOB-3845B');
  const run = runId('job-3845b');
  const orgId = crypto.randomUUID();
  const removals: (() => Promise<unknown>)[] = [];
  let orgMade = false;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    orgMade = true;
    const administrator = await createJobRoleUser(db, orgId, 'project_administrator');
    removals.push(administrator.remove);
    const officer = await createJobRoleUser(db, orgId, 'equipment_officer');
    removals.push(officer.remove);
    const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run: `${run}-admin`, displayName: 'Journey Admin' });
    removals.push(admin.cleanup);
    const session = serviceClient('JOB-3845B Admin');
    ok('Admin sign-in', await session.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('purchase types', await session.rpc('set_purchase_types_enabled', { p_enabled: true }));
    ok('plan settings', await session.rpc('set_equipment_plan_settings', { p_enabled: true, p_approval_step: 'senior_role', p_allow_self_approval: false }));
    const project = need('project', await db.from('projects').insert({ org_id: orgId, name: run, status: 'Ongoing Project' }).select('id').single());

    await administrator.signIn(page);
    await page.goto('/equipment-plans');
    await expect(page.getByRole('heading', { name: 'Monthly equipment plan', level: 1 })).toBeVisible({ timeout: 30_000 });
    // The officer's plan is for the month this page opens on, so the page alone cannot tell "none" from "not yours".
    const month = await page.getByLabel('Month', { exact: true }).inputValue();
    ok('plan of another person', await db.from('equipment_plans').insert({ org_id: orgId, project_id: project.id, plan_month: month, created_by: officer.id }));
    await pickComboboxOption(page, page, /^Project/, exactly(run), run);

    await expect(page.getByText('No plan is visible to you for this project and month. You see plans you made and plans of projects where you raised a purchase.', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('No plan for this project and month yet.', { exact: true })).toHaveCount(0);
  } finally {
    if (orgMade) removeJobOrganization(orgId);
    for (const remove of removals) await remove();
  }
});
