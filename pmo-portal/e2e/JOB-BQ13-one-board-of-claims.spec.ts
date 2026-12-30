// @e2e-isolation: self-isolated — owns its client, project, three work orders and three claims with their steps; deletes them in afterEach.
/**
 * JOB-BQ13 (billing lane): one board of all claims. Three claims sit at three different steps: each card is in its step's column
 * with its age, and the step owner's role finds all three waiting in their needs-you list.
 */
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser } from './support/jobRoleUser';
import { inDays } from './support/jobJourney';
import { cleanupBilling, createBillingFixture, type BillingFixture } from './support/billingFixture';
import { showFollowUp } from './support/waitsOnYou';

test.setTimeout(180_000);

let admin: SupabaseClient | undefined;
let fx: BillingFixture | undefined;
let run = '';
let extraWorkOrders: string[] = [];

test.afterEach(async () => {
  if (!admin) return;
  const fail = (step: string, e: { message: string } | null) => { if (e) throw new Error(`JOB-BQ13 cleanup ${step}: ${e.message}`); };
  // The project's other work orders must go before the fixture project; their claims cascade their steps.
  for (const id of extraWorkOrders) {
    fail('claim', (await admin.from('progress_claims').delete().eq('work_order_id', id)).error);
    fail('work order', (await admin.from('work_orders').delete().eq('id', id)).error);
  }
  extraWorkOrders = [];
  await cleanupBilling(admin, fx);
  fx = undefined;
});

test('JOB-BQ13 each claim sits in its step column with its age, and the step owner sees them in the needs-you list', async ({ page }) => {
  admin = serviceClient('JOB-BQ13');
  const db = admin;
  run = runId('bq13');
  const board = await createBillingFixture(db, run);
  fx = board;
  const billing = await createJobRoleUser(db, ORG_ID, 'billing_officer');
  const financeManager = await createJobRoleUser(db, ORG_ID, 'finance_manager');
  try {
    const finance = need('finance profile', await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('email', 'finance@acme.test').single());
    // Three work orders on the one project, so the board's cards are told apart by their order number.
    const orderIds = [fx.workOrderId];
    for (const n of [2, 3]) {
      const id = crypto.randomUUID();
      ok(`order ${n}`, await db.from('work_orders').insert({
        id, org_id: ORG_ID, project_id: fx.projectId, title: `${run} order ${n}`, wo_number: `${run}-${n}`, status: 'Issued',
        issued_at: new Date().toISOString(), order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'IDR',
      }));
      orderIds.push(id);
    }
    extraWorkOrders = orderIds.slice(1);
    // Claim n waits at step n; the ages count from when each step started.
    const plan = [
      { order: orderIds[0], ageDays: 2, steps: [{ name: `${run} step one`, done: false }] },
      { order: orderIds[1], ageDays: 4, steps: [{ name: `${run} step one`, done: true }, { name: `${run} step two`, done: false }] },
      { order: orderIds[2], ageDays: 5, steps: [{ name: `${run} step one`, done: true }, { name: `${run} step three`, done: false }] },
    ];
    for (const [i, p] of plan.entries()) {
      const claimId = need(`claim ${i + 1}`, await db.from('progress_claims').insert({
        org_id: ORG_ID, project_id: fx.projectId, work_order_id: p.order, kind: 'progress', currency: 'IDR', gross_amount: 1000, created_by: finance.id,
      }).select('id').single()).id as string;
      const started = inDays(-p.ageDays);
      const { projectId } = fx;
      const rows = p.steps.map((s, j) => ({
        org_id: ORG_ID, claim_id: claimId, project_id: projectId, position: j + 1, name: s.name, client_side: false,
        owner_role: 'Finance', started_on: started,
        ...(s.done ? { completed_on: started, completed_by: finance.id } : {}),
      }));
      ok(`steps ${i + 1}`, await db.from('claim_billing_stages').insert(rows));
    }

    // 1–3. The billing officer opens the board: every card is in its step's column, with its age. The finance manager reads the same board.
    const firstOrderNumber = fx.workOrderNumber;
    const readBoard = async () => {
      await page.goto('/finance/billing-board');
      await expect(page).toHaveURL(/\/finance\/billing-board/);
      const expectation: Array<[string, string, string]> = [
        [`${run} step one`, firstOrderNumber, `${plan[0].ageDays} days on this step`],
        [`${run} step two`, `${run}-2`, `${plan[1].ageDays} days on this step`],
        [`${run} step three`, `${run}-3`, `${plan[2].ageDays} days on this step`],
      ];
      for (const [column, order, age] of expectation) {
        const col = page.getByTestId('billing-board-column').filter({ has: page.getByRole('heading', { name: column }) });
        await expect(col).toBeVisible({ timeout: 15_000 });
        const card = col.getByTestId('billing-board-card').filter({ hasText: order });
        await expect(card).toContainText(age);
        await expect(card).toContainText('Waiting on Finance');
      }
    };
    await billing.signIn(page);
    await readBoard();

    // 4. Each step's owner role finds them waiting at home (the org-wide count is other work's, so only the pointer is asserted).
    const needsYou = async () => {
      await page.goto('/');
      const pointer = page.getByRole('link', { name: /\d+ billing steps waiting on your role/i });
      // Decisions and follow-up work are two tabs: the billing steps sit in "Follow-up work".
      await showFollowUp(page, pointer);
      // The list counts the whole organisation's waiting steps, so it holds at least these three claims' steps.
      const count = Number(((await pointer.textContent()) ?? '').match(/(\d+) billing steps/)?.[1]);
      expect(count).toBeGreaterThanOrEqual(3);
      return pointer;
    };
    // The pointer opens the project's Contract tab when all waiting steps are of one project, and the project list when they are of more.
    // Another journey may hold a waiting Finance step at the same time, so both are right here.
    const openClaims = async () => {
      const { projectId } = board;
      await (await needsYou()).click();
      await expect(page).toHaveURL(new RegExp(`/projects(/${projectId}/billing.*)?$`));
      if (!page.url().includes(projectId)) await page.goto(`/projects/${projectId}/billing`);
      // The three claims draw when somebody scrolls near them, so scroll as a person does.
      const claims = page.getByRole('heading', { name: 'Claims & down payment' });
      await expect(async () => {
        await page.mouse.wheel(0, 600);
        await expect(claims).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: /Open Progress claim from/ })).toHaveCount(3);
    };
    await openClaims();

    // The finance manager, also Finance, finds every claim in the same columns.
    await page.context().clearCookies();
    await financeManager.signIn(page);
    await readBoard();
    await openClaims();
  } finally {
    await billing.remove();
    await financeManager.remove();
  }
});
