// @e2e-isolation: self-isolated — owns a disposable organisation (one Checks task template line naming the engineer key, one Lead Engineer, no Engineer), its project and Draft work order; the organisation and login are removed in finally.
// JOB-RR1130-C4 (role rights, 2878): a Draft work order copies the scoping check; the Lead Engineer, the only engineer-level officer, finds it in My tasks and closes it.
import { test, expect } from '@playwright/test';
import { ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(150_000);

test('JOB-RR1130-C4 a Lead Engineer closes the scoping check a Draft work order copied to them', async ({ page }) => {
  const db = serviceClient('JOB-RR1130-C4');
  const orgId = crypto.randomUUID();
  const run = runId('rr-c4');
  const check = `${run} scoping check`;
  let lead: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    lead = await createJobRoleUser(db, orgId, 'lead_engineer');
    // The standard checks are a "Checks" task template applied on capture (2922).
    const template = await db.from('task_templates').insert({ org_id: orgId, name: 'Checks', record_type: 'work_order', auto_event: 'work_order_captured' }).select('id').single();
    ok('checks template', template);
    ok('standard check', await db.from('task_template_items').insert({ org_id: orgId, template_id: template.data!.id, position: 1, name: check, owner_kind: 'job_role', owner_job_role: 'engineer', anchor: 'applied', start_offset_days: 0, duration_days: 3 }));
    const projectId = crypto.randomUUID();
    ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }));
    ok('draft work order', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} site works`, status: 'Draft', order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }));

    await lead.signIn(page);
    await page.goto('/my-tasks');
    const link = page.getByRole('main').getByRole('link', { name: check });
    await expect(link).toBeVisible({ timeout: 30_000 });
    await link.click();
    const statusButton = page.getByRole('button', { name: `Status for ${check}` });
    await statusButton.click();
    await page.getByLabel(`Status for ${check}`).selectOption('Done');
    await expect.poll(async () => (await db.from('tasks').select('status').eq('org_id', orgId).eq('name', check).single()).data?.status, { timeout: 15_000 }).toBe('Done');
  } finally {
    removeJobOrganization(orgId);
    if (lead) ok('login cleanup', await db.auth.admin.deleteUser(lead.id));
  }
});
