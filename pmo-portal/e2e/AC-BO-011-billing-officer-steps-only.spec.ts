// @e2e-isolation: self-isolated — creates its own client, project, work order, billing step and purchases; deletes them in afterEach.
/**
 * AC-BO-011 (2895, role rights): the Billing Officer runs billing steps; Finance pays and approves. Signed in as the billing_officer
 * job role, the officer marks its own work-order billing step done and opens the billing board. A purchase waiting for payment
 * offers it no payment action, a purchase request offers it no Approve or Return, and the Finance hub is closed to it. Goal: the step is done by the billing role, and no payment or
 * Finance desk is within reach.
 */
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { createJobRoleUser } from './support/jobRoleUser';
import { openRowUpdate, openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(180_000);

let admin: SupabaseClient | undefined;
let projectId = '';
let workOrderId = '';
let companyId = '';
let purchaseId = '';
let requestId = '';
let users: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];

test.beforeEach(async () => {
  admin = serviceClient('AC-BO-011');
  const db = admin;
  const run = runId('bo011');
  companyId = need('client', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} client`, type: 'Client' }).select('id').single()).id as string;
  projectId = need('project', await db.from('projects').insert({
    org_id: ORG_ID, name: run, status: 'Ongoing Project', currency: 'IDR', client_id: companyId, contract_value: 1_000_000,
    tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 0, tax_base_numerator: 1, tax_base_denominator: 1,
  }).select('id').single()).id as string;
  workOrderId = crypto.randomUUID();
  ok('work order', await db.from('work_orders').insert({
    id: workOrderId, org_id: ORG_ID, project_id: projectId, title: `${run} order`, status: 'Issued', issued_at: new Date().toISOString(),
    order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'IDR',
  }));
  ok('steps', await db.from('work_order_billing_steps').insert([
    { org_id: ORG_ID, work_order_id: workOrderId, project_id: projectId, position: 1, name: 'Measure', owner_role_key: 'billing_officer', started_on: orgToday() },
    { org_id: ORG_ID, work_order_id: workOrderId, project_id: projectId, position: 2, name: 'Invoice pack' },
  ]));
  const approver = need('approver', await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('email', 'admin@acme.test').single());
  purchaseId = need('purchase', await db.from('procurements').insert({
    org_id: ORG_ID, title: `${run} cement`, project_id: projectId, requested_by_id: approver.id, status: 'Vendor Invoiced',
    total_value: 100_000, approved_total_value: 100_000, approved_by_id: approver.id, budget_category: 'Materials', currency: 'IDR',
  }).select('id').single()).id as string;
  ok('item', await db.from('procurement_items').insert({ org_id: ORG_ID, procurement_id: purchaseId, name: 'Cement', quantity: 100, rate: 1000 }));
  requestId = need('request', await db.from('procurements').insert({
    org_id: ORG_ID, title: `${run} sand`, project_id: projectId, requested_by_id: approver.id, status: 'Requested',
    total_value: 1_000, budget_category: 'Materials', currency: 'IDR',
  }).select('id').single()).id as string;
  ok('request item', await db.from('procurement_items').insert({ org_id: ORG_ID, procurement_id: requestId, name: 'Sand', quantity: 1, rate: 1000 }));
});

test.afterEach(async () => {
  if (!admin) return;
  const fail = (step: string, e: { message: string } | null) => { if (e) throw new Error(`AC-BO-011 cleanup ${step}: ${e.message}`); };
  if (purchaseId) fail('purchase', (await admin.from('procurements').delete().eq('id', purchaseId)).error);
  if (requestId) fail('request', (await admin.from('procurements').delete().eq('id', requestId)).error);
  if (projectId) {
    fail('steps', (await admin.from('work_order_billing_steps').delete().eq('project_id', projectId)).error);
    fail('work order', (await admin.from('work_orders').delete().eq('id', workOrderId)).error);
    fail('project', (await admin.from('projects').delete().eq('id', projectId)).error);
  }
  if (companyId) fail('client', (await admin.from('companies').delete().eq('id', companyId)).error);
  const gone = users; users = [];
  for (const u of gone) {
    fail('notifications', (await admin.from('notifications').delete().eq('owner_id', u.id)).error);
    await u.remove();
  }
});

test('AC-BO-011 the billing officer marks its billing step done, and has no payment or Finance desk in reach', async ({ page }) => {
  const billing = await createJobRoleUser(admin as SupabaseClient, ORG_ID, 'billing_officer');
  users = [billing];
  await billing.signIn(page);

  // The job: finish its own billing step on the work order.
  await page.goto(`/work-orders/${workOrderId}`);
  await openWorkOrderArea(page, 'billing');
  await expect(page.getByTestId('wo-billing-steps-summary')).toContainText('2 steps not finished', { timeout: 15_000 });
  await openRowUpdate(page, 'Measure');
  await page.getByRole('button', { name: 'Mark Measure done' }).click();
  await expect(page.getByTestId('wo-billing-steps-summary')).toContainText('1 step not finished');

  // The billing board stays open to it.
  await page.goto(`/finance/billing-board?project=${projectId}`);
  await expect(page.getByTestId('billing-board-wo-steps')).toContainText('Invoice pack', { timeout: 15_000 });

  // Paying is Finance's: a purchase waiting for payment offers no payment action.
  await page.goto(`/procurement/${purchaseId}`);
  await expect(page.getByRole('heading', { name: /cement/ }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^(record payment|mark as paid)$/i })).toHaveCount(0);

  // Deciding a purchase request is Finance's too: no Approve or Return.
  await page.goto(`/procurement/${requestId}`);
  await expect(page.getByRole('heading', { name: /sand/ }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^(approve|return)$/i })).toHaveCount(0);

  // The Finance desk is closed to it.
  await page.goto('/finance');
  await expect(page.getByText('Finance is available to Finance, Executive and Admin roles.')).toBeVisible({ timeout: 15_000 });

  // The same purchase offers the payment to the Finance Officer.
  const officer = await createJobRoleUser(admin as SupabaseClient, ORG_ID, 'finance_officer');
  users.push(officer);
  await page.context().clearCookies();
  await page.evaluate(() => window.localStorage.clear());
  await officer.signIn(page);
  await page.goto(`/procurement/${purchaseId}`);
  await expect(page.getByRole('button', { name: /^(record payment|mark as paid)$/i }).first()).toBeVisible({ timeout: 15_000 });
  await page.goto(`/procurement/${requestId}`);
  await expect(page.getByRole('button', { name: /^approve$/i }).first()).toBeVisible({ timeout: 15_000 });
});
