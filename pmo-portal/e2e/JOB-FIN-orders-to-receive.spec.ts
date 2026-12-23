// @e2e-isolation: self-isolated — owns its organisation (receiving switched on), Finance login, one order with goods left and one fully received; removes them in finally.
import { test, expect } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3358 — a Finance login opens the hub and finds the purchase order that still has goods to receive, so the supplier
 * invoice can be matched. A fully received order must not appear. A Finance login keeps no warehouse, so the row's
 * button reads Open (it opens the receiving page on that order).
 * NOT RUN on the author's Mac: browser suites run on the test box.
 */
test.setTimeout(120_000);

test('JOB-FIN a Finance login finds the order with goods left on the hub and opens it', async ({ page }) => {
  const db = serviceClient('#3358 orders to receive');
  const orgId = crypto.randomUUID();
  const tag = runId('f3358');
  let finance: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'IDR' }));
    ok('receiving on', await db.from('order_receiving_settings').upsert({ org_id: orgId, enabled: true }));
    finance = await createJobRoleUser(db, orgId, 'finance_manager');
    const orders: Record<'open' | 'done', { id: string; number: string }> = { open: { id: '', number: `PO-OPEN-${tag}` }, done: { id: '', number: `PO-DONE-${tag}` } };
    for (const kind of ['open', 'done'] as const) {
      const procurement = need('procurement', await db.from('procurements').insert({
        org_id: orgId, title: `${kind} goods ${tag}`, status: 'Ordered', requested_by_id: finance.id, currency: 'IDR',
      }).select('id').single());
      const item = need('item', await db.from('procurement_items').insert({
        org_id: orgId, procurement_id: procurement.id, name: `${kind} line`, quantity: 10, rate: 2,
      }).select('id').single());
      orders[kind].id = need('order', await db.from('purchase_orders').insert({
        org_id: orgId, procurement_id: procurement.id, amount: 20, status: 'Issued', po_number: orders[kind].number,
      }).select('id').single()).id;
      if (kind === 'done') {
        const receipt = need('receipt', await db.from('procurement_receipts').insert({ org_id: orgId, procurement_id: procurement.id, status: 'Complete' }).select('id').single());
        ok('receipt line', await db.from('procurement_receipt_lines').insert({ receipt_id: receipt.id, item_id: item.id, org_id: orgId, quantity: 10, recorded_by: finance.id }));
      }
    }

    await finance.signIn(page);
    await page.goto('/finance');
    const block = page.getByRole('region', { name: /Purchase orders to receive/ });
    await expect(block).toBeVisible({ timeout: 30_000 });
    await expect(block.getByText(orders.open.number, { exact: false })).toBeVisible();
    await expect(block.getByText(orders.done.number, { exact: false })).toHaveCount(0);
    await expect(block.getByText('Showing 1 of 1')).toBeVisible();

    await block.getByRole('link', { name: `Open ${orders.open.number}` }).click();
    await expect(page).toHaveURL(new RegExp(`/stock/new/receive\\?order=${orders.open.id}`));
    // The receiving page names the order that was opened.
    await expect(page.getByRole('combobox', { name: 'Purchase order' })).toContainText(orders.open.number, { timeout: 30_000 });
  } finally {
    await finance?.remove();
    removeJobOrganization(orgId);
  }
});
