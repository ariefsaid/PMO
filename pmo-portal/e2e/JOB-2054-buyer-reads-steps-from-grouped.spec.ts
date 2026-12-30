// @e2e-isolation: self-isolated — owns an organisation, its Buyer login, a project and one ordered purchase; deletes the organisation afterwards.
/** #2054: the Buyer opens a purchase from the Grouped view, reads its steps and history in the drawer, and goes on to the full page. */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('JOB-2054 the Buyer reads the step timeline from a Grouped row and opens the full page', async ({ page }) => {
  const db = serviceClient('JOB-2054 buyer');
  const tag = runId('drawer-buyer');
  const orgId = crypto.randomUUID();
  let buyer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
  try {
    buyer = await createJobRoleUser(db, orgId, 'buyer');
    const project = need('project', await db.from('projects').insert({ org_id: orgId, name: tag, status: 'Ongoing Project', project_manager_id: buyer.id }).select('id').single());
    const title = `${tag} cable`;
    const purchase = need('purchase', await db.from('procurements').insert({
      org_id: orgId, project_id: project.id, requested_by_id: buyer.id, title, status: 'Ordered', total_value: 20, currency: 'USD',
    }).select('id').single());
    ok('order', await db.from('purchase_orders').insert({
      org_id: orgId, procurement_id: purchase.id, po_number: `PO-${tag}`, status: 'Issued', date: '2026-01-15', amount: 20, currency: 'USD',
    }));

    await buyer.signIn(page);
    await page.goto('/procurement?tab=all&view=grouped');
    await page.getByRole('link', { name: title, exact: true }).click({ timeout: 30_000 });
    const drawer = page.getByRole('dialog', { name: title });
    const timeline = drawer.getByRole('region', { name: 'Step timeline' });
    await expect(timeline.getByRole('listitem').filter({ hasText: 'Order' })).toContainText('15 Jan');
    await expect(timeline.getByRole('listitem').filter({ hasText: 'Receive' })).toContainText('Not recorded');

    await timeline.getByRole('button', { name: 'Full history' }).click();
    const history = page.getByRole('dialog', { name: 'History', exact: true });
    await expect(history).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(history).toHaveCount(0);
    await expect(drawer).toBeVisible();

    await drawer.getByRole('link', { name: 'Open full page' }).click();
    await expect(page).toHaveURL(new RegExp(`/procurement/${purchase.id}$`));
    await expect(page.getByTestId('record-header')).toContainText(title, { timeout: 20_000 });
  } finally {
    await buyer?.remove();
    removeJobOrganization(orgId);
  }
});
