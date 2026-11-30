// @e2e-isolation: self-isolated — owns an organisation, its project, budget draft and job logins.
import { test, expect } from '@playwright/test';
import { serviceClient, need, ok, runId } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';

test.setTimeout(120_000);

// AC-BAS-010 (#1407 ruling, OD-BUDGET-6): a Project Manager drafts but does not activate; Finance activates.
// The draft here was drafted by someone else, so the Project Manager is refused for their role, not as its drafter.
test('AC-BAS-010 a Project Manager sees no Activate on a budget draft and the server refuses it; Finance activates it', async ({ page }) => {
  const db = serviceClient('budget activation scope');
  const orgId = crypto.randomUUID();
  const tag = runId('bas');
  const cleanups: (() => Promise<void>)[] = [];
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'USD' }));
    const pm = await jobRoleUser({ service: db, org: orgId, jobRole: 'project_manager', displayName: 'Journey PM' }); cleanups.push(pm.cleanup);
    const finance = await createJobRoleUser(db, orgId, 'finance_manager'); cleanups.push(finance.remove);
    const drafter = await createJobRoleUser(db, orgId, 'administrator'); cleanups.push(drafter.remove);
    const project = need('project', await db.from('projects').insert({
      org_id: orgId, name: `${tag} project`, status: 'Ongoing Project', currency: 'USD', project_manager_id: pm.id,
      start_date: '2026-01-01', end_date: '2026-12-31',
    }).select('id').single());
    const version = need('draft', await db.from('budget_versions').insert({
      org_id: orgId, project_id: project.id, version: 1, name: `${tag} budget`, status: 'Draft', budget_mode: 'per_year', created_by: drafter.id,
    }).select('id').single());
    ok('lines', await db.from('budget_line_items').insert([
      { org_id: orgId, budget_version_id: version.id, category: 'Labor', budgeted_amount: 600000, actual_amount: 0, fiscal_year: '2026' },
      { org_id: orgId, budget_version_id: version.id, category: 'Materials', budgeted_amount: 400000, actual_amount: 0, fiscal_year: '2026' },
    ]));
    const budgetPath = `/projects/${project.id}/budget`;
    // No edge function is served in this lane: answer the readiness precheck as AC-732 does (this org has no ERP).
    await page.route('**/functions/v1/adapter-dispatch', async (route) => {
      const body = route.request().postDataJSON() as { action?: string };
      if (body.action !== 'budget-activation-precheck') return route.continue();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        status: 'ready', erpCheck: 'available', fiscalYearNames: ['2026'],
        fiscalYears: [{ name: '2026', start: '2026-01-01', end: '2026-12-31' }], issues: [],
      }) });
    });

    // The Project Manager opens the waiting draft: no Activate, no Return.
    await pm.signIn(page);
    await page.goto(budgetPath);
    await expect(page.getByTestId('budget-loading')).not.toBeVisible({ timeout: 15_000 });
    const pmBanner = page.getByRole('region', { name: 'Draft waiting for approval' });
    await expect(pmBanner).toContainText(`${tag} budget`, { timeout: 15_000 });
    await expect(pmBanner.getByRole('button', { name: /^Activate/ })).toHaveCount(0);
    await expect(pmBanner.getByRole('button', { name: 'Return', exact: true })).toHaveCount(0);

    // The server refuses the Project Manager's activation, whatever the screen shows.
    const pmClient = serviceClient('budget activation scope pm');
    ok('pm sign-in', await pmClient.auth.signInWithPassword({ email: pm.email, password: pm.password }));
    const refused = await pmClient.rpc('activate_budget_version', { version_id: version.id });
    expect(refused.error?.code).toBe('42501');

    // Finance activates it on the screen.
    await finance.signIn(page);
    await page.goto(budgetPath);
    await expect(page.getByTestId('budget-loading')).not.toBeVisible({ timeout: 15_000 });
    const financeBanner = page.getByRole('region', { name: 'Draft waiting for approval' });
    await expect(financeBanner).toContainText(`${tag} budget`, { timeout: 15_000 });
    await financeBanner.getByRole('button', { name: /^Activate v\d+$/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Activate version', exact: true }).click();
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    const activated = page.getByRole('region', { name: 'Budget versions' }).getByRole('row').filter({ hasText: `${tag} budget` });
    await expect(activated.getByRole('cell', { name: 'Active', exact: true })).toBeVisible({ timeout: 15_000 });
  } finally {
    for (const cleanup of cleanups.reverse()) await cleanup().catch(() => undefined);
    removeJobOrganization(orgId);
  }
});
