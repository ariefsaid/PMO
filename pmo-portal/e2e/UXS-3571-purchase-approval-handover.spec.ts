// @e2e-isolation: self-isolated — owns a disposable organisation, unique role profiles, project, active budget, approver, supplier and request; removes all of them after the journey.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pickComboboxOption } from './helpers';
import { jobRoleUser } from './support/jobRole';
import { need, ok, serviceClient, runId } from './support/jobFixtures';
import { removeJobOrganization } from './support/jobRoleUser';

const fixtures = JSON.parse(readFileSync(new URL('./UXS-3571-role-handover-fixtures.json', import.meta.url), 'utf8')) as {
  journeys: { purchaseApproval: { goal: string; sender: string; recipient: string; nextRecipient: string; rejectedViewer: string } };
};
const scenario = fixtures.journeys.purchaseApproval;

test.setTimeout(150_000);

test('UXS-3571 purchase request is handed from its engineer to the named finance approver and procurement manager', async ({ page }) => {
  const db = serviceClient('UXS-3571 purchase handover');
  const orgId = crypto.randomUUID();
  ok('UXS-3571 purchasing organisation', await db.from('organizations').insert({
    id: orgId, name: `UXS-3571 ${crypto.randomUUID()}`, default_currency: 'IDR', built_in_roles_enabled: true,
  }));
  const requester = await jobRoleUser({ service: db, jobRole: scenario.sender, org: orgId, run: `ux3571-purchase-requester-${crypto.randomUUID()}`, displayName: 'Mira Sen — Materials requester' });
  const approver = await jobRoleUser({ service: db, jobRole: scenario.recipient, org: orgId, run: `ux3571-purchase-approver-${crypto.randomUUID()}`, displayName: 'Ayu Pratama — Named finance approver' });
  const buyer = await jobRoleUser({ service: db, jobRole: scenario.nextRecipient, org: orgId, run: `ux3571-purchase-buyer-${crypto.randomUUID()}`, displayName: 'Raka Putra — Procurement manager' });
  const viewer = await jobRoleUser({ service: db, jobRole: scenario.rejectedViewer, org: orgId, run: `ux3571-purchase-viewer-${crypto.randomUUID()}`, displayName: 'Dian Wibowo — Separate quantity surveyor' });
  const tag = runId('UXS-3571 purchasing handover');
  let projectId = '';
  let budgetId = '';
  let procurementId = '';
  let supplierId = '';
  let failure: unknown;
  const cleanupFailures: string[] = [];
  const cleanup = async (label: string, op: () => PromiseLike<{ error: { message: string } | null }>) => {
    try { const result = await op(); if (result.error) cleanupFailures.push(`${label}: ${result.error.message}`); }
    catch (error) { cleanupFailures.push(`${label}: ${(error as Error).message}`); }
  };

  try {
    const actors = need('UXS-3571 purchase actors', await db.from('profiles').select('id,role,built_in_role').in('id', [requester.id, approver.id, buyer.id, viewer.id]));
    const roleById = new Map(actors.map(({ id, built_in_role }) => [id, built_in_role]));
    expect(roleById.get(requester.id)).toBe(scenario.sender);
    expect(roleById.get(approver.id)).toBe(scenario.recipient);
    expect(roleById.get(buyer.id)).toBe(scenario.nextRecipient);
    expect(roleById.get(viewer.id)).toBe(scenario.rejectedViewer);
    const project = need('UXS-3571 purchase project', await db.from('projects').insert({ org_id: orgId, name: tag, status: 'Ongoing Project', currency: 'IDR', project_manager_id: buyer.id }).select('id').single());
    projectId = project.id;
    const budget = need('UXS-3571 purchase budget', await db.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: `${tag} budget`, version: 1, status: 'Draft', currency: 'IDR' }).select('id').single());
    budgetId = budget.id;
    ok('UXS-3571 budget line', await db.from('budget_line_items').insert({ org_id: orgId, budget_version_id: budgetId, category: 'Materials', budgeted_amount: 1_000_000 }));
    ok('UXS-3571 activate budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', budgetId));
    ok('UXS-3571 assigned approver', await db.from('spend_approvers').insert({ org_id: orgId, project_id: projectId, profile_id: approver.id }));
    supplierId = need('UXS-3571 supplier', await db.from('companies').insert({ org_id: orgId, name: `${tag} Copper Supply`, type: 'Vendor' }).select('id').single()).id;

    // Start at the Engineer's menu and save the fictional request through the normal request form.
    await requester.signIn(page);
    await page.getByRole('link', { name: 'Procurement', exact: true }).click();
    await page.getByTestId('list-page-header').getByRole('button', { name: 'New procurement', exact: true }).click();
    await page.getByLabel('Title').fill(`${tag} cable request`);
    await pickComboboxOption(page, page, /^Project$/i, new RegExp(tag), tag);
    await page.getByLabel('Budget category').selectOption('Materials');
    const addRow = page.getByTestId('line-items-section').getByRole('row').filter({ hasText: 'New line' });
    await addRow.getByLabel(/new item description/i).fill(`${tag} cable`);
    await addRow.getByLabel(/new item quantity/i).fill('2');
    await addRow.getByLabel(/new item unit price/i).fill('25000');
    await addRow.getByRole('button', { name: /add line item/i }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: `${tag} cable request` })).toBeVisible();
    procurementId = page.url().split('/procurement/')[1].split(/[/?#]/)[0];
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Draft');
    const ownership = need('UXS-3571 requester ownership', await db.from('procurements').select('requested_by_id').eq('id', procurementId).single());
    expect(ownership.requested_by_id).toBe(requester.id);

    await page.getByRole('button', { name: 'Submit for approval', exact: true }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested', { timeout: 20_000 });
    await expect(page.getByTestId('procurement-waiting')).toContainText('Ayu Pratama — Named finance approver');

    // A different Engineer job role may not open the request; a missing control is not mistaken for a load failure.
    await viewer.signIn(page);
    await page.getByRole('link', { name: 'Procurement', exact: true }).click();
    await page.goto(`/procurement/${procurementId}`);
    await expect(page.getByTestId('procurement-no-access')).toContainText("You don't have access to this record", { timeout: 20_000 });

    // The named Finance Manager finds the request in their menu's Approvals queue; ownership and route are visible.
    await approver.signIn(page);
    await page.getByRole('link', { name: 'Approvals', exact: true }).click();
    const procurementScope = page.getByRole('group', { name: 'Approvals scope' }).getByRole('button', { name: /Procurement cases/ });
    if (await procurementScope.count()) await procurementScope.click();
    const queue = page.getByRole('region', { name: 'Approvals queue' });
    const request = queue.getByText(`${tag} cable request`, { exact: true });
    await expect(request).toBeVisible({ timeout: 25_000 });
    await expect(queue).toContainText('Mira Sen — Materials requester');
    await request.click();
    await expect(page.getByRole('region', { name: 'Approval preview' })).toContainText(`${tag} cable request`);
    await page.getByRole('link', { name: 'Open procurement', exact: true }).click();
    // The decision maker sees the decision context. The requester saw the assigned approver above.
    await expect(page.getByRole('button', { name: 'Account menu' })).toContainText('Ayu Pratama — Named finance approver');
    await expect(page.getByTestId('sod-ready-hint')).toContainText('You may approve or return this procurement');
    await expect(page.getByTestId('sod-ready-hint')).toContainText('Budget line used');
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const confirmation = page.getByRole('dialog');
    await confirmation.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 20_000 });
    const decided = need('UXS-3571 approver ownership', await db.from('procurements').select('approved_by_id').eq('id', procurementId).single());
    expect(decided.approved_by_id).toBe(approver.id);

    // The named Procurement Manager is the next recipient. The order remains gated until that actor supplies the vendor.
    await buyer.signIn(page);
    await page.getByRole('link', { name: 'Procurement', exact: true }).click();
    await expect(page.getByText(`${tag} cable request`, { exact: true })).toBeVisible({ timeout: 25_000 });
    await page.goto(`/procurement/${procurementId}`);
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Record order' }).first().click();
    const supplierDialog = page.getByRole('dialog', { name: 'Set supplier' });
    await expect(supplierDialog).toBeVisible();
    await pickComboboxOption(supplierDialog, page, /^Supplier$/i, new RegExp(`${tag} Copper Supply`), `${tag} Copper Supply`);
    await supplierDialog.getByRole('button', { name: 'Save supplier' }).click();
    await expect(supplierDialog).toBeHidden();
    await expect.poll(async () => need('UXS-3571 saved supplier', await db.from('procurements').select('vendor_id').eq('id', procurementId).single()).vendor_id).toBe(supplierId);
    await expect(page.getByRole('button', { name: 'Record order' })).toBeVisible();
  } catch (error) {
    failure = error;
  } finally {
    if (procurementId) {
      await cleanup('purchase status events', () => db.from('procurement_status_events').delete().eq('procurement_id', procurementId));
      await cleanup('purchase items', () => db.from('procurement_items').delete().eq('procurement_id', procurementId));
      await cleanup('purchase requests', () => db.from('purchase_requests').delete().eq('procurement_id', procurementId));
      await cleanup('purchase', () => db.from('procurements').delete().eq('id', procurementId));
    }
    if (projectId) {
      await cleanup('approver assignment', () => db.from('spend_approvers').delete().eq('project_id', projectId));
      if (budgetId) await cleanup('budget versions', () => db.from('budget_versions').delete().eq('id', budgetId));
      await cleanup('project', () => db.from('projects').delete().eq('id', projectId));
    }
    if (supplierId) await cleanup('supplier', () => db.from('companies').delete().eq('id', supplierId));
    await viewer.cleanup();
    await buyer.cleanup();
    await approver.cleanup();
    await requester.cleanup();
    try { removeJobOrganization(orgId); }
    catch (error) { cleanupFailures.push(`organisation: ${(error as Error).message}`); }
  }
  if (cleanupFailures.length) {
    const cleanupError = new Error(`UXS-3571 purchase cleanup failed: ${cleanupFailures.join('; ')}`);
    if (failure) throw new AggregateError([failure, cleanupError], 'Purchase handover failed and cleanup reported errors');
    throw cleanupError;
  }
  if (failure) throw failure;
});
