// @e2e-isolation: self-isolated — creates its own client, project, contract line, work order and confirmed BAST; deletes them in afterEach, then its login.
// JOB-3130 (billing lane, #3130): the Billing Officer opens a work order's billing area to see what can be claimed. The client accepted 8 km
// (a confirmed BAST); nothing is claimed yet. Goal: the area lists the line as done, not yet claimed, with its quantity and value
// (8 km x 50,000 = 400,000) and the total left to claim, with no comparing of acceptances against invoices by hand.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ORG_ID, need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { createJobRoleUser } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';
import { cleanupBilling, createBillingFixture, type BillingFixture } from './support/billingFixture';

test.setTimeout(180_000);

let admin: SupabaseClient | undefined;
let fx: BillingFixture | undefined;
let acceptanceId = '';
let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;

test.afterEach(async () => {
  try {
    if (!admin) return;
    if (acceptanceId) {
      // Acceptances are managed by their RPC (a delete is refused for every client): this run's rows go as the database owner.
      sqlAsOwner(`delete from public.work_order_acceptance_lines where acceptance_id = '${acceptanceId}'; delete from public.work_order_acceptances where id = '${acceptanceId}';`);
      acceptanceId = '';
    }
    await cleanupBilling(admin, fx);
    fx = undefined;
  } finally {
    await officer?.remove();
    officer = undefined;
  }
});

test('JOB-3130 the billing officer sees the work order\'s accepted work not yet claimed, with its value and the total left to claim', async ({ page }) => {
  const db = serviceClient('JOB-3130');
  admin = db;
  fx = await createBillingFixture(db, runId('JOB3130'), { workOrderValue: 5_000_000, lineQuantity: 10 });
  officer = await createJobRoleUser(db, ORG_ID, 'billing_officer');
  const finance = need('finance profile', await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('email', 'finance@acme.test').single());
  acceptanceId = need('acceptance', await db.from('work_order_acceptances').insert({
    org_id: ORG_ID, project_id: fx.projectId, work_order_id: fx.workOrderId, acceptance_date: orgToday(),
    is_final: false, status: 'Confirmed', prepared_by: finance.id, confirmed_by: finance.id, confirmed_at: new Date().toISOString(), confirm_basis: 'standard',
  }).select('id').single()).id as string;
  ok('acceptance line', await db.from('work_order_acceptance_lines').insert({ acceptance_id: acceptanceId, boq_item_id: fx.boqId, quantity: 8 }));

  await officer.signIn(page);
  await page.goto(`/work-orders/${fx.workOrderId}`);
  await openWorkOrderArea(page, 'billing');
  const list = page.getByRole('list', { name: /done, not yet claimed|selesai, belum diklaim/i });
  const line = list.getByRole('listitem').filter({ hasText: 'SURVEY Route survey' });
  await expect(line).toContainText(/8 km (accepted, not claimed|diterima, belum diklaim)/, { timeout: 30_000 });
  await expect(line).toContainText(/400[.,]000/);
  await expect(page.getByTestId('wo-done-not-claimed-total')).toContainText(/400[.,]000/);
});
