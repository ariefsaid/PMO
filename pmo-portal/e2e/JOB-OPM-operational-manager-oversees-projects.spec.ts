// @e2e-isolation: self-isolated — owns a disposable organisation, its logins, project, procurement and budget draft; the whole organisation and logins are removed in finally.
// JOB-OPM (AC-OPM-007, Operational Manager): on a project they do not manage, the Operational Manager sees its money position and its
// procurement, and activates the Draft budget the Project Manager drafted; the finance module is not offered to them.
import { test, expect, type Page } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

// The accounting-system boundary is stubbed so the activation check and the budget push never reach a live system.
async function stubAdapter(page: Page) {
  await page.route('**/functions/v1/adapter-dispatch', async (route) => {
    const body = route.request().postDataJSON() as { action?: string; domain?: string; operation?: string; record?: { id?: string } };
    if (body.action === 'budget-activation-precheck') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        status: 'ready', erpCheck: 'available', fiscalYearNames: ['2026'],
        fiscalYears: [{ name: '2026', start: '2026-01-01', end: '2026-12-31' }], issues: [],
      }) });
      return;
    }
    if (body.domain === 'budget' && body.operation === 'create') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ externalRecordId: `Budget/${body.record?.id}`, canonical: body.record }) });
      return;
    }
    await route.continue();
  });
}

test('AC-OPM-007 an Operational Manager oversees a project they do not manage and activates its drafted budget', async ({ page }) => {
  const db = serviceClient('JOB-OPM operational manager');
  const orgId = crypto.randomUUID();
  const run = runId('ops-mgr');
  let ops: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let pm: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    ops = await createJobRoleUser(db, orgId, 'operational_manager');
    pm = await createJobRoleUser(db, orgId, 'project_manager');

    // A project the Project Manager manages, its procurement, and the budget Draft the Project Manager prepared.
    const projectId = crypto.randomUUID();
    ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} plant upgrade`, status: 'Ongoing Project', currency: 'USD', contract_value: 500_000, tax_treatment: 'exclusive', tax_amount: 0, project_manager_id: pm.id, start_date: '2026-01-01', end_date: '2026-12-31' }));
    ok('procurement', await db.from('procurements').insert({ org_id: orgId, project_id: projectId, title: `${run} valve order`, requested_by_id: pm.id, currency: 'USD', status: 'Draft' }));
    const versionId = need('budget draft', await db.from('budget_versions').insert({ org_id: orgId, project_id: projectId, version: 1, name: `${run} budget`, status: 'Draft', budget_mode: 'per_year', created_by: pm.id, currency: 'USD' }).select('id').single()).id as string;
    ok('budget lines', await db.from('budget_line_items').insert([
      { org_id: orgId, budget_version_id: versionId, category: 'Labor', budgeted_amount: 300_000, actual_amount: 0, fiscal_year: '2026' },
      { org_id: orgId, budget_version_id: versionId, category: 'Materials', budgeted_amount: 100_000, actual_amount: 0, fiscal_year: '2026' },
    ]));

    await stubAdapter(page);
    await ops.signIn(page);

    // the project's money position, though they do not manage it
    await page.goto(`/projects/${projectId}`);
    await expect(page.getByRole('heading', { name: `${run} plant upgrade` }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Money position').first()).toBeVisible({ timeout: 30_000 });

    // the project's procurement
    await page.goto('/procurement');
    await expect(page.getByRole('main').getByText(`${run} valve order`).first()).toBeVisible({ timeout: 30_000 });

    // the Draft the Project Manager drafted: the Operational Manager activates it
    await page.goto(`/projects/${projectId}/budget`);
    await expect(page.getByTestId('budget-loading')).not.toBeVisible({ timeout: 30_000 });
    const banner = page.getByRole('region', { name: 'Draft waiting for approval' });
    await expect(banner).toContainText(`${run} budget`, { timeout: 30_000 });
    await banner.getByRole('button', { name: /^Activate v\d+$/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Activate version', exact: true }).click();
    await expect(dialog).not.toBeVisible({ timeout: 30_000 });
    await expect(banner).not.toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await db.from('budget_versions').select('status').eq('id', versionId).single()).data?.status, { timeout: 30_000 }).toBe('Active');

    // the finance module is not offered to them
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Finance', exact: true })).toHaveCount(0);
    await page.goto('/finance');
    await expect(page.getByText('Finance is available to Finance, Executive and Admin roles.')).toBeVisible({ timeout: 30_000 });
  } finally {
    removeJobOrganization(orgId);
    for (const id of [ops?.id, pm?.id].filter(Boolean)) ok('login cleanup', await db.auth.admin.deleteUser(id!));
  }
});
