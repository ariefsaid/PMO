// @e2e-isolation: self-isolated — owns an organisation, its four logins (inspector, manager, Buyer, Admin), project, work order, inspection and the purchase raised from it.
/**
 * JOB-BQ9 (#3095): a purchase raised from an inspection arrives with the test as its line, so the Buyer — who cannot edit a Draft —
 * finds what to order. The Quality Inspector raises it on the tracker, opens it, finds the test line and the supplier, and submits
 * it; a manager approves it, and the Buyer opens it, sees the test line and records the order on the screen.
 */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { orgToday } from './support/jobJourney';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(240_000);
const db = serviceClient('inspection purchase fixture');
const logins: { id: string; cleanup: () => Promise<void> }[] = [];
let orgId = '';

test.afterEach(async () => {
  if (orgId) removeJobOrganization(orgId);
  for (const l of logins.splice(0)) await l.cleanup();
});

test('JOB-BQ9 the Buyer finds the inspection’s test as the line of the raised purchase and records the order', async ({ page }) => {
  const tag = runId('bq9b');
  orgId = crypto.randomUUID();
  ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
  const mk = async (jobRole: string, role: string) => {
    const u = await jobRoleUser({ jobRole, role, org: orgId, service: db, run: `${tag}-${jobRole}`, displayName: `Journey ${jobRole}` });
    logins.push(u);
    return u;
  };
  const admin = await mk('administrator', 'Admin');
  const quality = await mk('quality_inspector', 'Engineer');
  const manager = await mk('project_manager', 'Project Manager');
  const buyer = await mk('buyer', 'Engineer');
  const adminClient = serviceClient('inspection purchase Admin');
  ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
  ok('ordering roles', await adminClient.rpc('po_set_order_job_roles', { p_keys: ['buyer'] }));

  const project = need('project', await db.from('projects').insert({ org_id: orgId, name: tag, status: 'Ongoing Project', project_manager_id: manager.id }).select('id').single());
  const vendor = need('vendor', await db.from('companies').insert({ org_id: orgId, name: `${tag} Lab`, type: 'Vendor' }).select('id').single());
  const workOrderId = crypto.randomUUID();
  ok('work order', await db.from('work_orders').insert({
    id: workOrderId, org_id: orgId, project_id: project.id, title: `${tag} order`, wo_number: `WO-${tag}`, status: 'Issued',
    issued_at: new Date().toISOString(), order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
  }));
  const title = `${tag} hydrotest`;
  const inspection = need('inspection', await db.from('third_party_inspections').insert({
    org_id: orgId, project_id: project.id, work_order_id: workOrderId, title, test_kind: 'Hydrotest', vendor_id: vendor.id,
    planned_date: orgToday(), required_for: ['billing'], status: 'requested', created_by: manager.id,
  }).select('id').single());

  // 1. The Quality Inspector raises the purchase from the tracker.
  await quality.signIn(page);
  await page.goto(`/work-orders/${workOrderId}`);
  await openWorkOrderArea(page, 'checks');
  const card = page.getByTestId(`inspection-${inspection.id}`);
  await card.getByRole('button', { name: 'Raise purchase' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Raise purchase' }).click();
  await expect(card.getByTestId('inspection-status')).toHaveText('Purchase raised', { timeout: 20_000 });
  const raised = need('raised inspection', await db.from('third_party_inspections').select('procurement_id').eq('id', inspection.id).single());
  const purchaseId = raised.procurement_id as string;

  // The inspector opens the purchase from the tracker: it names the known supplier, and the test itself is its one line.
  // The line is read inside the lines table, because the purchase title also holds the name of the test.
  await card.getByTestId('inspection-cost').getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/procurement/${purchaseId}`));
  await expect(page.getByRole('link', { name: `Open ${tag} Lab` }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: /^Line items/ }).click();
  await expect(page.getByTestId('line-items-section').getByRole('row').filter({ hasText: title })).toHaveCount(1);

  // The inspector (its requester) submits it and a manager approves it: the steps before the Buyer's.
  const asUser = async (u: { email: string; password: string }) => {
    const c = serviceClient('inspection purchase actor');
    ok('sign-in', await c.auth.signInWithPassword({ email: u.email, password: u.password }));
    return c;
  };
  ok('submit', await (await asUser(quality)).rpc('transition_procurement', { p_id: purchaseId, p_to: 'Requested' }));
  ok('approve', await (await asUser(manager)).rpc('transition_procurement', { p_id: purchaseId, p_to: 'Approved' }));

  // 2. The Buyer opens the purchase and finds the test to order, then records the order.
  await buyer.signIn(page);
  await page.goto(`/procurement/${purchaseId}`);
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Record order', exact: true }).first().click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Record order', exact: true });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect.poll(async () => need('purchase', await db.from('procurements').select('status').eq('id', purchaseId).single()).status, { timeout: 20_000 }).toBe('Ordered');
});
