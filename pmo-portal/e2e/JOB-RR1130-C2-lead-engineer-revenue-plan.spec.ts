// @e2e-isolation: self-isolated — owns a disposable organisation (revenue plan on), its Lead Engineer login, project, Draft work order and plan row; the organisation and login are removed in finally.
// JOB-RR1130-C2 (role rights, 2876): the Lead Engineer opens a Draft work order and reads its revenue plan (the whole plan) beside the work it will cost.
import { test, expect } from '@playwright/test';
import { ok, need, runId, serviceClient } from './support/jobFixtures';
import { openWorkOrderArea } from './support/workOrderArea';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(150_000);

test('JOB-RR1130-C2 a Lead Engineer sees the revenue plan of a Draft work order', async ({ page }) => {
  const db = serviceClient('JOB-RR1130-C2');
  const orgId = crypto.randomUUID();
  const run = runId('rr-c2');
  let lead: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    ok('plan on', await db.from('org_revenue_plan_settings').update({ enabled: true }).eq('org_id', orgId));
    lead = await createJobRoleUser(db, orgId, 'lead_engineer');
    const projectId = crypto.randomUUID();
    ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }));
    const woId = need('draft work order', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} site works`, status: 'Draft', order_value: 150_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single()).id as string;
    // e2e-org-day: allow — this journey creates its own UTC organisation, so the UTC day is its organisation day
    ok('plan row', await db.from('work_order_revenue_plan').insert({ org_id: orgId, project_id: projectId, work_order_id: woId, plan_date: new Date().toISOString().slice(0, 10), amount: 12_345 }));

    await lead.signIn(page);
    await page.goto(`/work-orders/${woId}`);
    await expect(page.getByText(`${run} site works`).first()).toBeVisible({ timeout: 30_000 });
    await openWorkOrderArea(page, 'cost');
    const plan = page.getByTestId('wo-page-revenue-plan');
    await expect(plan).toBeVisible({ timeout: 30_000 });
    await expect(plan.getByTestId('wo-revenue-plan-total')).toContainText('12,345');
    await expect(plan.getByText(/restricted for your role/i)).toHaveCount(0);
    // Read only: the Lead Engineer does not write the plan.
    await expect(plan.getByRole('button', { name: 'Enter plan' })).toHaveCount(0);
  } finally {
    removeJobOrganization(orgId);
    if (lead) ok('login cleanup', await db.auth.admin.deleteUser(lead.id));
  }
});
