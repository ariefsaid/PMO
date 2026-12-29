// @e2e-isolation: self-isolated — owns its organisation, Project Manager, client, project, late phase, task and overdue invoice.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { orgDay } from './support/orgDay';

test('JOB-2133 a project manager opens a project in trouble and the header says so', async ({ page }) => {
  const db = serviceClient('JOB-2133-pm');
  const suffix = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({
    name: `Project health ${suffix}`, built_in_roles_enabled: true, default_currency: 'USD', default_timezone: 'Asia/Jakarta',
  }).select('id').single());
  let pm: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    pm = await createJobRoleUser(db, org.id, 'project_manager');
    const client = need('client', await db.from('companies').insert({ org_id: org.id, name: `Client ${suffix}`, type: 'Client' }).select('id').single());
    const project = need('project', await db.from('projects').insert({
      org_id: org.id, name: `Health ${suffix}`, client_id: client.id, project_manager_id: pm.id, status: 'Ongoing Project', currency: 'USD',
      contract_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, start_date: await orgDay(-90), end_date: await orgDay(-5),
    }).select('id').single());
    const phase = need('late phase', await db.from('project_milestones').insert({
      org_id: org.id, project_id: project.id, name: 'Structure', sort_order: 1, target_date: await orgDay(-12),
    }).select('id').single());
    need('open task', await db.from('tasks').insert({
      org_id: org.id, project_id: project.id, name: 'Pour the slab', status: 'In Progress', milestone_id: phase.id, assignee_id: pm.id,
    }).select('id').single());
    need('overdue invoice', await db.from('sales_invoices').insert({
      org_id: org.id, project_id: project.id, customer_id: client.id, si_number: null, pmo_number: `INV-${suffix}`, pmo_native: true,
      native_lines: [{ description: 'Structure', qty: 1, rate: 1_000 }], invoice_date: await orgDay(-30), erp_due_date: await orgDay(-9),
      amount: 1_000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', status: 'Unpaid', erp_outstanding_amount: 1_000,
      approved_at: new Date().toISOString(),
    }).select('id').single());

    await pm.signIn(page);
    await page.goto(`/projects/${project.id}`);
    const header = page.getByTestId('record-header');
    const pill = header.getByRole('button', { name: 'Behind schedule +1' });
    await expect(pill).toBeVisible();
    // The filled action is the project's next job; Edit stays in the menu.
    const actions = header.getByTestId('record-header-actions');
    await expect(actions.getByRole('button', { name: /update phases|chase payment|raise invoice/i })).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);

    await pill.click();
    const panel = page.getByTestId('project-health-panel');
    await expect(panel).toContainText('Structure is late');
    await expect(panel).toContainText('Customer invoice overdue');
    await panel.getByRole('link', { name: 'Needs attention' }).click();
    await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeFocused();
    await expect(page.getByTestId('needs-attention-rows')).toContainText('Structure is late');
  } finally {
    try { removeJobOrganization(org.id); } finally { await pm?.remove(); }
  }
});
