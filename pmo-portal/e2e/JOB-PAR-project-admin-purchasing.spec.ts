// @e2e-isolation: self-isolated — owns its Project Administrator login, a project and the two purchases on it (one it raises, one a manager raised); removes them in finally.
// JOB-PAR (AC-PAR-013, #1409): the Project Administrator runs project purchasing without approving anything. They raise a request and
// ask for approval, and are offered no Approve on it or on a manager's request waiting for approval. Once the manager's request is
// approved they record its order and goods receipt; another person records the supplier invoice and the Project Administrator pays
// it. A Project Administrator who recorded a bill themselves is offered no payment for it.
import { test, expect, type Page } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { userClient } from './support/stockFixture';
import { SEED_SUPPLIER_ID } from './procurement-fixture';

test.setTimeout(240_000);

const PM_ID = '00000000-0000-0000-0000-0000000000a2';

async function confirmVia(page: Page, label: string) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('button', { name: label, exact: true }).click();
}

const badge = (page: Page) => page.getByTestId('procurement-status-badge');

test('AC-PAR-013 a Project Administrator raises a project purchase and asks for approval, then records an approved purchase\'s order, receipt, supplier invoice and payment', async ({ page }) => {
  const svc = serviceClient('JOB-PAR');
  const run = runId('JOBPAR');
  const pa = await roleJobUser(svc, 'project_administrator', `${run}-pa`);
  let projectId = '';
  const purchaseIds: string[] = [];
  try {
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', project_manager_id: PM_ID,
    }).select('id').single()).id as string;
    // A request the project manager raised, waiting for approval.
    const waiting = need('waiting request', await svc.from('procurements').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} waiting request`, status: 'Draft', currency: 'IDR',
      requested_by_id: PM_ID, vendor_id: SEED_SUPPLIER_ID, total_value: 450000,
    }).select('id').single()).id as string;
    purchaseIds.push(waiting);
    ok('request line', await svc.from('procurement_items').insert({ org_id: ORG_ID, procurement_id: waiting, name: 'Pipe', quantity: 3, rate: 150000 }));
    const pm = await userClient('pm@acme.test');
    ok('manager submits', await pm.rpc('transition_procurement', { p_id: waiting, p_to: 'Requested' }));

    await pa.signIn(page);

    // The waiting request: readable, and no Approve or Return is offered.
    await page.goto(`/procurement/${waiting}`);
    await expect(badge(page)).toHaveAttribute('data-status', 'Requested', { timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Return' })).toHaveCount(0);

    // 1. Raise the request on the project and ask for approval.
    await page.goto(`/procurement/new?have=need&project=${projectId}&title=${encodeURIComponent(`${run} pipe`)}&lineName=Pipe&lineQty=3&lineRate=150000`);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/procurement\/[0-9a-f-]{36}/, { timeout: 30_000 });
    const id = page.url().match(/\/procurement\/([0-9a-f-]{36})/)![1];
    purchaseIds.push(id);
    // The supplier is named on the request (as the requester does on the form).
    ok('supplier', await svc.from('procurements').update({ vendor_id: SEED_SUPPLIER_ID }).eq('id', id));
    await page.reload();
    await expect(badge(page)).toHaveAttribute('data-status', 'Draft', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(badge(page)).toHaveAttribute('data-status', 'Requested', { timeout: 15_000 });
    // Their own request: they cannot approve it either.
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);

    // The manager's request is approved (an Admin here, as any approver would on their own screen). The Project Administrator
    // runs it from order to receipt and, once another person has recorded the bill, pays it: it did not raise the purchase, choose its supplier or record the bill.
    const admin = await userClient('admin@acme.test');
    ok('manager approves', await admin.rpc('transition_procurement', { p_id: waiting, p_to: 'Approved' }));

    // 2. Record the order.
    await page.goto(`/procurement/${waiting}`);
    await expect(badge(page)).toHaveAttribute('data-status', 'Approved', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Record order' }).first().click();
    const orderDialog = page.getByRole('dialog').filter({ hasText: 'Record this order?' });
    await orderDialog.getByRole('button', { name: 'Record order' }).click();
    await expect(badge(page)).toHaveAttribute('data-status', 'Ordered', { timeout: 15_000 });

    // 3. Record the goods receipt.
    await page.getByRole('button', { name: 'Record receipt' }).first().click();
    await expect(page.getByTestId('form-create-gr')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('gr-status-select').selectOption('Complete');
    await page.getByTestId('btn-save-gr').click();
    await confirmVia(page, 'Save GR');
    await expect(badge(page)).toHaveAttribute('data-status', 'Received', { timeout: 15_000 });

    // 4. The supplier invoice is recorded by someone else (an Admin, as the finance side would): whoever records the bill does not pay it.
    ok('admin records the supplier bill', await admin.rpc('create_procurement_invoice', {
      p_procurement_id: waiting, p_status: 'Scheduled', p_invoice_date: '2026-11-20', p_reference_number: `${run}-INV`,
      p_amount: 450000, p_tax_treatment: 'exclusive', p_tax_amount: 0,
    }));
    ok('admin marks it invoiced', await admin.rpc('transition_procurement', { p_id: waiting, p_to: 'Vendor Invoiced' }));
    await page.reload();
    await expect(badge(page)).toHaveAttribute('data-status', 'Vendor Invoiced', { timeout: 30_000 });

    // 5. Record the payment.
    await page.getByRole('button', { name: 'Record payment' }).click();
    await confirmVia(page, 'Mark as Paid');
    await expect(badge(page)).toHaveAttribute('data-status', 'Paid', { timeout: 15_000 });
    // The goal: the purchase is paid and carries its order, receipt and invoice numbers.
    await expect(page.getByText(/^PO-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/^GR-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/^VI-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
    // A Project Administrator who recorded the supplier bill themselves is offered no payment for it.
    const own = need('own-bill purchase', await svc.from('procurements').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} bill by the administrator`, status: 'Received', currency: 'IDR',
      requested_by_id: PM_ID, approved_by_id: PM_ID, approved_total_value: 450000, vendor_id: SEED_SUPPLIER_ID, total_value: 450000,
    }).select('id').single()).id as string;
    purchaseIds.push(own);
    await page.goto(`/procurement/${own}`);
    await expect(badge(page)).toHaveAttribute('data-status', 'Received', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Record supplier invoice' }).click();
    await expect(page.getByTestId('vi-inline-capture')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('vi-status-select').selectOption('Scheduled');
    await page.getByTestId('vi-date-input').fill('2026-11-20');
    await page.getByTestId('vi-amount-input').fill('450000');
    await page.getByTestId('vi-tax-treatment-select').selectOption('exclusive');
    await page.getByTestId('vi-tax-amount-input').fill('0');
    await page.getByTestId('btn-submit-vi-capture').click();
    await expect(badge(page)).toHaveAttribute('data-status', 'Vendor Invoiced', { timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Record payment' })).toHaveCount(0);
  } finally {
    // Paid purchases and their trail are append-only by design: removed through the owner connection, scoped to this run's ids.
    const ids = purchaseIds.filter((x) => /^[0-9a-f-]{36}$/.test(x)).map((x) => `'${x}'`).join(',');
    if (ids) {
      sqlAsOwner(`delete from public.payments where procurement_id in (${ids}); delete from public.procurement_invoices where procurement_id in (${ids});
        delete from public.procurement_receipts where procurement_id in (${ids}); delete from public.purchase_orders where procurement_id in (${ids});
        delete from public.purchase_requests where procurement_id in (${ids}); delete from public.procurement_items where procurement_id in (${ids});
        delete from public.procurement_status_events where procurement_id in (${ids}); delete from public.procurements where id in (${ids});`);
    }
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await pa.cleanup();
  }
});
