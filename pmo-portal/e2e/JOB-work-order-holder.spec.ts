// @e2e-isolation: self-isolated — owns and removes its organisation, users, project and draft work order.
import { expect, test } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test('a manager and an engineer see who can issue the draft', async ({ page }) => {
  const db = serviceClient('work order holder');
  const orgId = crypto.randomUUID();
  const run = runId('WOHOLDER');
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let engineer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let author: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    manager = await createJobRoleUser(db, orgId, 'project_manager');
    engineer = await createJobRoleUser(db, orgId, 'engineer');
    author = await createJobRoleUser(db, orgId, 'finance_manager');
    const projectId = crypto.randomUUID();
    ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} project`, status: 'Ongoing Project', project_manager_id: manager.id, currency: 'USD', contract_value: 1000000, tax_treatment: 'exclusive', tax_amount: 0 }));
    const order = need('draft', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} works`, status: 'Draft', order_value: 150000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single());
    // A Project Manager may issue a priced Draft only when its value author outranks them (or is their line manager).
    ok('value author', await db.from('work_orders').update({ order_value_set_by: author.id, order_value_set_at: new Date().toISOString() }).eq('id', order.id));
    for (const user of [manager, engineer]) {
      await user.signIn(page);
      await page.goto(`/work-orders/${order.id}`);
      const line = page.getByTestId('record-header').getByTestId('wo-issue-waiting');
      // First content after a cold load; a slow runner names the holder after 5 s.
      await expect(line).toContainText('Journey project_manager', { timeout: 15_000 });
      await expect(line).toContainText('Next: issue work order.');
      if (user === engineer) await expect(page.getByTestId('record-header').getByRole('button', { name: /^Issue/ })).toHaveCount(0);
    }
  } finally {
    removeJobOrganization(orgId);
    await manager?.remove();
    await engineer?.remove();
    await author?.remove();
  }
});
