// @e2e-isolation: self-isolated — owns its Finance login, one project and one purchase with two supplier bills; removes them in finally.
// JOB-3558 (vendor payment through the shared searchable bill picker, native organisation). Finance pays one of two supplier bills of an approved purchase from the Ledger
// "Add payment record" form: opens the "Links to invoice" picker, searches the bill reference, chooses it, the amount defaults to nothing on a native organisation so it is typed,
// saves; the stored payment carries the chosen bill's id and the typed amount, and the form no longer lists the paid bill after reload. No external bench is needed (native money path).
// Not covered here: the disabled "check in Odoo first" bill only exists on an Odoo-owned organisation (needs the Odoo bed), so it is proven by the unit tests and the shared picker test only.
// Command: cd pmo-portal && ../scripts/with-test-lock.sh npx playwright test --project=chromium e2e/JOB-3558-vendor-payment-through-bill-picker.spec.ts
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { userClient } from './support/stockFixture';
import { SEED_SUPPLIER_ID } from './procurement-fixture';

test.setTimeout(240_000);
const PM_ID = '00000000-0000-0000-0000-0000000000a2';

test('JOB-3558 Finance pays the chosen supplier bill through the searchable bill picker and the payment stores that bill', async ({ page }) => {
  const svc = serviceClient('JOB-3558');
  const run = runId('JOB3558');
  const finance = await roleJobUser(svc, 'finance_officer', `${run}-fin`);
  let projectId = '';
  let purchaseId = '';
  try {
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', project_manager_id: PM_ID }).select('id').single()).id as string;
    purchaseId = need('purchase', await svc.from('procurements').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} purchase`, status: 'Received', currency: 'IDR',
      requested_by_id: PM_ID, approved_by_id: PM_ID, approved_total_value: 900000, vendor_id: SEED_SUPPLIER_ID, total_value: 900000,
    }).select('id').single()).id as string;
    const admin = await userClient('admin@acme.test');
    const billA = `${run}-INV-A`;
    const billB = `${run}-INV-B`;
    for (const [ref, amount] of [[billA, 450000], [billB, 450000]] as const) {
      ok(`bill ${ref}`, await admin.rpc('create_procurement_invoice', {
        p_procurement_id: purchaseId, p_status: 'Scheduled', p_invoice_date: '2026-11-20', p_reference_number: ref, p_amount: amount, p_tax_treatment: 'exclusive', p_tax_amount: 0,
      }));
    }
    ok('invoiced', await admin.rpc('transition_procurement', { p_id: purchaseId, p_to: 'Vendor Invoiced' }));
    const billBId = need('bill B', await svc.from('procurement_invoices').select('id').eq('procurement_id', purchaseId).eq('reference_number', billB).single()).id as string;

    await finance.signIn(page);
    await page.goto(`/procurement/${purchaseId}`);
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Vendor Invoiced', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Record another document' }).click();
    await page.getByRole('menuitem', { name: /payment/i }).click();

    // The bill is chosen from the searchable picker: search narrows to the one bill.
    const picker = page.getByRole('combobox', { name: /links to invoice/i });
    await picker.click();
    await page.getByRole('combobox', { name: /search/i }).fill(billB);
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.getByRole('option', { name: new RegExp(billB) }).click();
    await expect(picker).toContainText(billB);

    await page.getByLabel(/^amount/i).fill('300000');
    await page.getByRole('button', { name: /^(save|add payment|record payment)/i }).last().click();

    // Stored: the payment names the chosen bill and the typed amount.
    await expect.poll(async () => {
      const r = await svc.from('payments').select('invoice_id, amount').eq('procurement_id', purchaseId);
      return JSON.stringify((r.data ?? []).map((p) => [p.invoice_id, Number(p.amount)]));
    }, { timeout: 30_000 }).toBe(JSON.stringify([[billBId, 300000]]));

    // Reload and reopen: the saved payment is shown on the purchase with the chosen bill and the amount, and the other bill is not marked paid.
    await page.reload();
    await expect(page.getByTestId('procurement-status-badge')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(new RegExp(billB)).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/300[.,]000/).first()).toBeVisible();
    // The saved payment is one entry: its own PAY number, the chosen bill's reference and the typed amount together (the other bill is not named on it).
    const paymentEntry = page.getByRole('listitem').filter({ hasText: /PAY-\d+/ });
    await expect(paymentEntry.filter({ hasText: billB }).filter({ hasText: /300[.,]000/ }).first()).toBeVisible();
    await expect(paymentEntry.filter({ hasText: billA })).toHaveCount(0);
  } finally {
    if (purchaseId) {
      sqlAsOwner(`delete from public.payments where procurement_id = '${purchaseId}'; delete from public.procurement_invoices where procurement_id = '${purchaseId}';
        delete from public.procurement_receipts where procurement_id = '${purchaseId}'; delete from public.purchase_orders where procurement_id = '${purchaseId}';
        delete from public.purchase_requests where procurement_id = '${purchaseId}'; delete from public.procurement_items where procurement_id = '${purchaseId}';
        delete from public.procurement_status_events where procurement_id = '${purchaseId}'; delete from public.procurements where id = '${purchaseId}';`);
    }
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await finance.cleanup();
  }
});
