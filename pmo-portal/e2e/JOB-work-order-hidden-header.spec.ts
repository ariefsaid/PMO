// @e2e-isolation: self-isolated — creates and removes its organisation, users, project and work order.
import { expect, test } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';

test('an engineer reads the work order header without a hidden price', async ({ page }) => {
  const db = serviceClient('hidden work order header');
  const orgId = crypto.randomUUID();
  const run = runId('WOHIDDEN');
  let engineer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let admin: Awaited<ReturnType<typeof jobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    engineer = await createJobRoleUser(db, orgId, 'engineer');
    admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run });
    const adminClient = serviceClient('hidden header admin');
    ok('admin sign in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('hide prices', await adminClient.rpc('set_hide_prices_enabled', { p_enabled: true }));
    const projectId = crypto.randomUUID();
    ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }));
    const order = need('work order', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} works`, status: 'Issued', order_value: 150000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single());
    await page.setViewportSize({ width: 390, height: 844 });
    await engineer.signIn(page);
    await page.goto(`/work-orders/${order.id}`);
    const header = page.getByTestId('record-header');
    await expect(header.getByRole('heading', { name: `${run} works` })).toBeVisible();
    for (const label of ['Project', 'Client', 'Progress']) await expect(header.getByText(label, { exact: true })).toBeVisible();
    // Approved header: a hidden figure has no box of its own. One line names it and says who gives access.
    await expect(header.getByText('Order value', { exact: true })).toHaveCount(0);
    // Each part that still loads is a status of its own (#2087), so name this one by its text.
    await expect(header.getByRole('status').filter({ hasText: '1 figure hidden for your role: Order value · Ask an administrator for access' })).toBeVisible();
    await expect(header.getByTestId('wo-order-value')).toHaveCount(0);
    await expect(header).not.toContainText('150,000');
    await expect(header.getByTestId('record-header-details-toggle')).toHaveCount(0);
    await header.getByRole('button', { name: 'History' }).click();
    const history = page.getByRole('dialog', { name: 'History' });
    await expect(history.getByTestId('history-event').first()).toBeVisible();
    for (const button of await history.getByRole('button', { name: 'View details' }).all()) await button.click();
    await expect(history).not.toContainText('150,000');
    await expect(history).not.toContainText('150000');
  } finally {
    removeJobOrganization(orgId);
    await engineer?.remove();
    await admin?.cleanup();
  }
});
