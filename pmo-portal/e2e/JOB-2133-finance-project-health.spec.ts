// @e2e-isolation: self-isolated — owns its organisation, finance officer, project, phase, budget and accounting binding.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { orgDay } from './support/orgDay';

test('JOB-2133 a finance officer sees that a project with unknown spending cannot be judged yet', async ({ page }) => {
  const db = serviceClient('JOB-2133-finance');
  const suffix = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({
    name: `Project health ${suffix}`, built_in_roles_enabled: true, default_currency: 'USD', default_timezone: 'Asia/Jakarta',
  }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    officer = await createJobRoleUser(db, org.id, 'finance_officer');
    // The accounting system keeps the spending, and it has sent no figure yet: spending is unknown, not zero.
    need('accounting binding', await db.from('external_org_bindings').insert({
      org_id: org.id, external_tier: 'erpnext', status: 'active', site_url: `https://health-${suffix}.example.test`, secret_ref: `health-${suffix}`,
    }).select('id').single());
    const project = need('project', await db.from('projects').insert({
      org_id: org.id, name: `Health ${suffix}`, status: 'Ongoing Project', currency: 'USD', contract_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id').single());
    need('phase on time', await db.from('project_milestones').insert({
      org_id: org.id, project_id: project.id, name: 'Structure', sort_order: 1, target_date: await orgDay(60),
    }).select('id').single());
    const version = need('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Approved', version: 1, status: 'Draft', currency: 'USD',
    }).select('id').single());
    need('budget line', await db.from('budget_line_items').insert({
      org_id: org.id, budget_version_id: version.id, category: 'Labor', description: 'Labor', budgeted_amount: 5_000,
    }).select('id').single());
    need('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id').single());

    await officer.signIn(page);
    await page.goto(`/projects/${project.id}`);
    const header = page.getByTestId('record-header');
    const pill = header.getByRole('button', { name: 'Cannot judge yet', exact: true });
    await expect(pill).toBeVisible();
    await expect(header.getByText('On track')).toHaveCount(0);
    await pill.click();
    await expect(page.getByTestId('project-health-panel')).toContainText('Not known yet: spending');
  } finally {
    try { removeJobOrganization(org.id); } finally { await officer?.remove(); }
  }
});
