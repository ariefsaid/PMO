// @e2e-isolation: serial — names the Buyer as an ordering role (an org-wide purchase rule read by every ordering journey) and restores it; fixtures are otherwise isolated.
/** JOB-PU1 — no order without a request: from an approved request the buyer records the order and it carries a PO number on that request; a draft that was never requested offers no "Record order" button.
 *  The Buyer orders because the Admin named the Buyer as a role that may order (purchase rules) — the setup the case assumes.
 *  Note: a draft's Files tab also offers "Record the first document" with Order as a choice (a deliberate start-at-order capture, AC-PFE-001); this journey asserts the header action only. */
import { expect } from '@playwright/test';
import { buyerTest as test } from '../support/buyerOrdering';
import { recordOrderWithConfirm } from '../helpers';
import { createProcurementFixture, SEED_SUPPLIER_ID, SEED_SUPPLIER_NAME, type ProcurementFixture } from '../procurement-fixture';
import { roleJobUser } from '../support/roleJobUser';
import { runId, serviceClient } from '../support/jobFixtures';

test.setTimeout(120_000);

let buyer: Awaited<ReturnType<typeof roleJobUser>>;
let approved: ProcurementFixture;
let draft: ProcurementFixture;
let unsupplied: ProcurementFixture;
test.beforeAll(async () => {
  buyer = await roleJobUser(serviceClient('JOB-PU1'), 'buyer', runId('pu1-buyer'));
  approved = await createProcurementFixture({ status: 'Approved', title: 'JOB-PU1 approved', withSupplier: true });
  unsupplied = await createProcurementFixture({ status: 'Approved', title: 'JOB-PU1 no supplier' });
  draft = await createProcurementFixture({ status: 'Draft', title: 'JOB-PU1 draft' });
});
test.afterAll(async () => { await approved?.cleanup(); await draft?.cleanup(); await unsupplied?.cleanup(); await buyer?.cleanup(); });

test('JOB-PU1 AC-WAIT-075 an order is raised from the approved request and carries its number; a draft offers no order action', async ({ page }) => {
  await buyer.signIn(page);

  await page.goto(draft.url);
  await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Draft');
  await expect(page.getByRole('button', { name: 'Record order' })).toHaveCount(0);

  await page.goto(approved.url);
  await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 15_000 });
  // Not by accident: the order is recorded only after a confirmation that names the supplier and the amount.
  await page.getByRole('button', { name: 'Record order' }).first().click();
  const confirm = page.getByRole('dialog', { name: 'Record order' });
  await expect(confirm).toContainText(SEED_SUPPLIER_NAME);
  await expect(confirm).toContainText(/12[.,]000/);
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved');
  await recordOrderWithConfirm(page, SEED_SUPPLIER_NAME);
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Ordered', { timeout: 15_000 });
  await expect(page.getByText(/^PO-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });

  // AC-WAIT-075: the viewer recording the order is told the exact person the receipt is assigned to, with their role.
  await expect(page.getByTestId('procurement-holder')).toContainText('Diego Salvatierra', { timeout: 20_000 });
  await expect(page.getByTestId('procurement-holder')).toContainText('Project Manager');
  expect(await page.getByTestId('procurement-holder').textContent()).toMatch(/Held by /);
});

test('JOB-PU1 #3859 the buyer chooses the missing supplier and records the order in one dialog', async ({ page }) => {
  await buyer.signIn(page);
  await page.goto(unsupplied.url);
  await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Record order' }).first().click();
  const step = page.getByRole('dialog', { name: 'Record order' });
  // Nothing is ordered without a supplier, and Cancel changes nothing.
  await expect(step.getByRole('button', { name: 'Record order' })).toBeDisabled();
  await step.getByRole('button', { name: 'Cancel' }).click();
  await expect(step).toBeHidden();
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved');
  await expect(page.getByText(/^PO-\d{10}$/)).toHaveCount(0);

  await recordOrderWithConfirm(page, SEED_SUPPLIER_NAME, /SunVolt Modules Co\./);
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Ordered', { timeout: 15_000 });
  const { data: saved, error } = await serviceClient('JOB-PU1').from('procurements').select('vendor_id').eq('id', unsupplied.id).single();
  expect(error).toBeNull();
  expect(saved?.vendor_id).toBe(SEED_SUPPLIER_ID);
});
