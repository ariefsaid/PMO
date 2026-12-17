// @e2e-isolation: serial — configures and restores the org ordering roles; fixtures are otherwise isolated;  — owns its project, inspection, purchase and role logins; cleans up only those rows.
import { expect } from '@playwright/test';
import { buyerTest as test } from '../support/buyerOrdering';
import { moneyJobRole } from '../support/moneyJobRole';
import { serviceClient, projectWithWorkOrders, runId, need, ok, ORG_ID } from '../support/jobFixtures';
import { createProcurementFixture } from '../procurement-fixture';
import { recordOrderWithConfirm, signIn } from '../helpers';
import { openWorkOrderArea } from '../support/workOrderArea';
import { orgDay } from '../support/orgDay';

// Split in two so each half fits the 30 s limit: the Buyer's own steps (A), then the steps after the order exists (B), which starts
// from a purchase the Buyer already ordered, seeded by service role the way the order transition leaves it.
type Setup = { admin: ReturnType<typeof serviceClient>; run: string; project: Awaited<ReturnType<typeof projectWithWorkOrders>>; purchase: Awaited<ReturnType<typeof createProcurementFixture>>; inspectionId: string };

async function setUp(label: string, quality: { id: string }, status: 'Approved' | 'Ordered'): Promise<Setup> {
  const admin = serviceClient('inspection handoff');
  const run = runId(label);
  const project = await projectWithWorkOrders(admin, run, ['Quality check']);
  const purchase = await createProcurementFixture({ status, title: run, projectId: project.projectId, workOrderId: project.workOrders[0].id, requestedBy: quality.id, withSupplier: true });
  if (status === 'Ordered') {
    // What transition_procurement(..., 'Ordered') writes: the minted PO number on the purchase and one Issued order stub carrying it.
    const poNumber = `PO-${purchase.code}`;
    ok('po number', await admin.from('procurements').update({ po_number: poNumber }).eq('id', purchase.id));
    ok('order stub', await admin.from('purchase_orders').insert({
      org_id: ORG_ID, procurement_id: purchase.id, po_number: poNumber, status: 'Issued', date: await orgDay(), work_order_id: project.workOrders[0].id,
    }));
  }
  const inspectionId = need('inspection', await admin.from('third_party_inspections').insert({
    org_id: ORG_ID, project_id: project.projectId, work_order_id: project.workOrders[0].id,
    title: run, planned_date: '2026-11-24', required_for: ['billing'], status: 'purchase_raised',
    created_by: quality.id, procurement_id: purchase.id,
  }).select('id').single()).id as string;
  return { admin, run, project, purchase, inspectionId };
}

async function tearDown(x: Setup | undefined) {
  if (!x) return;
  ok('inspection', await x.admin.from('third_party_inspections').delete().eq('id', x.inspectionId));
  await x.purchase.cleanup();
  ok('work orders', await x.admin.from('work_orders').delete().eq('project_id', x.project.projectId));
  ok('project', await x.admin.from('projects').delete().eq('id', x.project.projectId));
}

test('JOB-BQ9 part A: the Buyer finds the quality managers purchase, orders it, and the inspection links to it', async ({ page }) => {
  const buyer = await moneyJobRole('buyer');
  const quality = await moneyJobRole('quality_manager', 'Project Manager');
  let x: Setup | undefined;
  try {
    x = await setUp('inspection-handoff', quality, 'Approved');
    await buyer.login(page);
    await page.goto('/procurement');
    await page.getByRole('combobox', { name: 'Procurement lists' }).selectOption('all');
    await page.getByText(`${x.run} ${x.purchase.code}`, { exact: true }).click();
    await recordOrderWithConfirm(page);
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Ordered');
    await page.goto(`/work-orders/${x.project.workOrders[0].id}`);
    await openWorkOrderArea(page, 'checks');
    const card = page.getByTestId('inspection-' + x.inspectionId);
    await expect(card.getByRole('link')).toHaveAttribute('href', `/procurement/${x.purchase.id}`);
  } finally {
    await tearDown(x);
    await buyer.cleanup(); await quality.cleanup();
  }
});

test('JOB-BQ9 part B: Admin records the supplier order amount and the quality manager sees the inspection commitment', async ({ page }) => {
  const quality = await moneyJobRole('quality_manager', 'Project Manager');
  let x: Setup | undefined;
  try {
    x = await setUp('inspection-handoff-b', quality, 'Ordered');
    // Admin records the supplier order amount on screen after the buyer places the order.
    // The native capture completes the numbered order stub with its explicit document price.
    await signIn(page, 'admin@acme.test', { goto: x.purchase.url });
    await page.getByRole('button', { name: 'Record another document' }).click();
    await page.getByRole('menuitem', { name: /^Purchase order$/i }).click();
    const orderForm = page.getByTestId('form-capture-purchase_order');
    await orderForm.getByTestId('purchase_order-status-select').selectOption('Issued');
    await orderForm.getByTestId('purchase_order-amount-input').fill('12000');
    await orderForm.getByRole('button', { name: 'Save Purchase Order', exact: true }).click();
    await expect(orderForm).toBeHidden();
    // Quality manager reads the cost after purchasing finishes its dependency.
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await quality.login(page);
    await page.goto(`/work-orders/${x.project.workOrders[0].id}`);
    await openWorkOrderArea(page, 'checks');
    await expect(page.getByTestId('inspection-' + x.inspectionId).getByTestId('inspection-cost')).toContainText(/12[,.]000.*committed/);
  } finally {
    await tearDown(x);
    await quality.cleanup();
  }
});
