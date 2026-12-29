// @e2e-isolation: self-isolated — owns its project-control-manager login, its project and its Draft work order; deletes them in finally.
/**
 * #3846: the Project Control Manager issues a draft from the row menu of a project's order list. Goal oracle: the order is issued,
 * the person is back on that list with the row marked, and the message names the number the order just got.
 */
import { test, expect } from '@playwright/test';
import { cleanupAll, dropProject, need, ok, ORG_ID, profileId, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3846 the project control manager issues a draft from the list and stays on the list', async ({ page }) => {
  const db = serviceClient('JOB-3846 issue');
  const run = runId('job3846i');
  const pcm = await roleJobUser(db, 'project_control_manager', run);
  const projectId = crypto.randomUUID();
  const workOrderId = crypto.randomUUID();
  const title = `${run} drainage order`;
  try {
    ok('project', await db.from('projects').insert({
      id: projectId, org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 1_000_000,
      tax_treatment: 'exclusive', tax_amount: 0,
    }));
    ok('draft work order', await db.from('work_orders').insert({
      id: workOrderId, org_id: ORG_ID, project_id: projectId, title, status: 'Draft', order_value: 100_000, tax_treatment: 'exclusive',
      tax_amount: 0, currency: 'USD',
    }));
    // A Project Manager level role may issue a priced draft only when the person who set its value outranks them.
    ok('value author', await db.from('work_orders').update({
      order_value_set_by: await profileId(db, 'finance@acme.test'), order_value_set_at: new Date().toISOString(),
    }).eq('id', workOrderId));

    await pcm.signIn(page);
    await page.goto(`/projects/${projectId}/orders`);
    // The plan-versus-actual table further down names the same order; the list's row is the one with the row menu.
    const row = page.getByRole('row').filter({ hasText: title }).filter({ has: page.getByRole('button', { name: 'Row actions', exact: true }) });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await row.getByRole('button', { name: 'Row actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Issue work order' }).click();
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Issue work order' });
    await expect(confirm).toBeEnabled({ timeout: 60_000 });
    await confirm.click();

    await expect(page).toHaveURL((url) => url.pathname === `/projects/${projectId}/orders` && url.searchParams.get('wo') === workOrderId, { timeout: 30_000 });
    const issued = need('issued order', await db.from('work_orders').select('status, wo_number').eq('id', workOrderId).single());
    expect(issued.status).toBe('Issued');
    expect(issued.wo_number).toBeTruthy();
    await expect(page.getByRole('status').filter({ hasText: `${issued.wo_number} issued` }).first()).toBeAttached({ timeout: 10_000 });
    await expect(row).toContainText('Issued', { timeout: 30_000 });
    await expect(row).toHaveAttribute('data-current', 'true');
  } finally {
    await cleanupAll(db, [
      ['work_order_billing_steps', 'work_order_id', [workOrderId]],
      ['work_order_closeout_items', 'work_order_id', [workOrderId]],
      ['work_orders', 'id', [workOrderId]],
    ]);
    await dropProject(db, projectId, []);
    await pcm.cleanup();
  }
});
