// @e2e-isolation: self-isolated — creates its own uniquely-named project, budget, float, plan and claims each run and deletes them afterwards; the org procurement limit is inserted when absent (removed afterwards) or raised to the journey's 5,000,000 when lower (restored afterwards). Shared-row dependency: the org-wide imprest settings row and the org senior approver set are read, not owned; the journey assumes the seed's senior set excludes the Executive.
/**
 * AC-IMP-090 — site imprest (#1515): the cross-stack journey. A float is funded, planned and charged; its custodian asks for
 * a replenishment, a second person approves it and a third pays it. Goal oracle: after payment the float page shows the cash
 * restored to the float amount, no receipts waiting, no gap, and the receipt marked replenished. Then an Engineer files a float
 * claim above the month's plan: the project approver cannot decide it, the senior approver (an Admin: no senior set exists) can.
 *
 * Actors, from the seed: Finance establishes the float and the Admin decides its amount; the project's PM is the custodian (the Finance seed user would leave only one more Finance-or-Admin for
 * the approve and pay steps, and DD-IMP-7 needs three distinct people); Finance approves, Admin pays; the Executive is the
 * project approver; the Engineer claims. No receipt upload: CI runs with Storage disabled, so a receipt row is written directly
 * (a float claim cannot be submitted without one, OQ-IMP-4).
 */
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { signIn, pickComboboxOption, requireServiceRoleKey, SEED_PASSWORD } from './helpers';
import { prepareImprestTopUp, prepareOutOfPlanClaim } from './support/imprestJourneySetup';
import { orgToday } from './support/jobJourney';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const PM_ID = '00000000-0000-0000-0000-0000000000a2'; // project manager and float custodian
const EXEC_ID = '00000000-0000-0000-0000-0000000000a1'; // the project's named approver
const ADMIN_ID = '00000000-0000-0000-0000-0000000000a5';
const ENGINEER_ID = '00000000-0000-0000-0000-0000000000a4';
const VITE_ENV = loadEnv('development', process.cwd(), 'VITE_');
const SUPABASE_URL = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_URL ?? VITE_ENV.VITE_SUPABASE_URL,
);
const ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ??
  process.env.SUPABASE_ANON_KEY ??
  VITE_ENV.VITE_SUPABASE_ANON_KEY ??
  '';

test.setTimeout(240_000);
// Each goal owns its fixture; the org-wide limit is restored before the next goal.
test.describe.configure({ mode: 'default' });

let admin: SupabaseClient | undefined;
let projectId = '';
let floatId = '';
let limitInserted = false;
let limitRestore: number | null = null;
let tag = '';

/** A client signed in as a seed user, so setup goes through the same RPCs and RLS the app does. */
async function asUser(email: string): Promise<SupabaseClient> {
  if (!ANON_KEY)
    throw new Error('AC-IMP-090 needs VITE_SUPABASE_ANON_KEY — run it via scripts/e2e-local.sh');
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw new Error(`AC-IMP-090 sign in ${email}: ${error.message}`);
  return client;
}
const ok = <T>(step: string, r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(`AC-IMP-090 ${step}: ${r.error.message}`);
  return r.data;
};
/** `ok` for a read or write that must return a row. */
const need = <D>(
  step: string,
  r: { data: D; error: { message: string } | null },
): NonNullable<D> => {
  const data = ok(step, r);
  if (data === null || data === undefined) throw new Error(`AC-IMP-090 ${step}: no row returned`);
  return data as NonNullable<D>;
};
const rpc = async (c: SupabaseClient, step: string, fn: string, args: Record<string, unknown>) =>
  ok(step, await c.rpc(fn, args));

test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key)
    throw new Error(
      'AC-IMP-090 needs SUPABASE_SERVICE_ROLE_KEY — run it via scripts/e2e-local.sh, which exports it',
    );
  admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
  tag = `IMP-090 ${Date.now()}`;

  const project = need(
    'project',
    await admin
      .from('projects')
      .insert({ org_id: ORG_ID, name: tag, status: 'Ongoing Project', project_manager_id: PM_ID })
      .select('id')
      .single(),
  );
  projectId = project.id;
  const version = need(
    'budget version',
    await admin
      .from('budget_versions')
      .insert({ org_id: ORG_ID, project_id: projectId, name: tag, version: 1, status: 'Draft' })
      .select('id')
      .single(),
  );
  ok(
    'budget line',
    await admin
      .from('budget_line_items')
      .insert({
        org_id: ORG_ID,
        budget_version_id: version.id,
        category: 'Vehicle',
        budgeted_amount: 20_000_000,
      }),
  );
  ok(
    'budget activate',
    await admin.from('budget_versions').update({ status: 'Active' }).eq('id', version.id),
  );
  ok(
    'approver',
    await admin
      .from('spend_approvers')
      .insert({ org_id: ORG_ID, project_id: projectId, profile_id: EXEC_ID }),
  );
  // The seed's record fixtures set a 25,000 org limit (USD float); the claims here are rupiah-scale, so the journey owns the limit for its run.
  const existing = ok(
    'limit read',
    await admin
      .from('org_imprest_settings')
      .select('procurement_limit')
      .eq('org_id', ORG_ID)
      .maybeSingle(),
  );
  if (!existing) {
    ok(
      'limit',
      await admin
        .from('org_imprest_settings')
        .insert({ org_id: ORG_ID, procurement_limit: 5_000_000, updated_by: ADMIN_ID }),
    );
    limitInserted = true;
  } else if (Number(existing.procurement_limit) < 5_000_000) {
    ok(
      'limit raise',
      await admin
        .from('org_imprest_settings')
        .update({ procurement_limit: 5_000_000 })
        .eq('org_id', ORG_ID),
    );
    limitRestore = Number(existing.procurement_limit);
  }

  // Float: Finance establishes it, the Admin (senior route: no set is configured) decides the amount, the custodian asks for
  // funding, Finance approves, Admin pays.
  const adminUser = await asUser('admin@acme.test');
  const finance = await asUser('finance@acme.test');
  const pm = await asUser('pm@acme.test');
  floatId = (await rpc(finance, 'establish float', 'establish_imprest_float', {
    p_project: projectId,
    p_custodian: PM_ID,
    p_amount: 5_000_000,
  })) as string;
  const change = need(
    'float change',
    await admin.from('imprest_float_changes').select('id').eq('float_id', floatId).single(),
  );
  await rpc(adminUser, 'decide float amount', 'decide_imprest_float_change', {
    p_change: change.id,
    p_approve: true,
    p_notes: null,
  });
  const funding = (await rpc(pm, 'request funding', 'request_imprest_replenishment', {
    p_float: floatId,
    p_kind: 'funding',
  })) as string;
  await rpc(finance, 'approve funding', 'transition_imprest_replenishment', {
    p_id: funding,
    p_to: 'Approved',
    p_notes: null,
    p_payment_reference: null,
  });
  await rpc(adminUser, 'pay funding', 'transition_imprest_replenishment', {
    p_id: funding,
    p_to: 'Paid',
    p_notes: null,
    p_payment_reference: `FUND-${tag}`,
  });

  // Plan for the org's current month (read from the position, never recomputed here): the custodian drafts and submits, the Executive approves.
  const position = need(
    'position',
    await pm.rpc('get_imprest_position', { p_float: floatId }),
  ) as Array<{ month: string }>;
  const month = position[0].month;
  const planId = need(
    'plan',
    await pm.from('imprest_plans').insert({ float_id: floatId, month }).select('id').single(),
  ).id;
  ok(
    'plan line',
    await pm
      .from('imprest_plan_lines')
      .insert({ plan_id: planId, budget_category: 'Vehicle', planned_amount: 2_000_000 }),
  );
  await rpc(pm, 'submit plan', 'transition_imprest_plan', {
    p_id: planId,
    p_to: 'Submitted',
    p_notes: null,
  });
  const exec = await asUser('exec@acme.test');
  await rpc(exec, 'approve plan', 'transition_imprest_plan', {
    p_id: planId,
    p_to: 'Approved',
    p_notes: null,
  });

  // One Paid float claim: the Engineer files it, the Executive approves, the custodian pays.
  const engineer = await asUser('engineer@acme.test');
  const claim = need(
    'claim',
    await engineer
      .from('expense_claims')
      .insert({
        kind: 'claim',
        title: `${tag} diesel`,
        project_id: projectId,
        budget_category: 'Vehicle',
        imprest_float_id: floatId,
      })
      .select('id')
      .single(),
  );
  ok(
    'claim line',
    await engineer
      .from('expense_claim_lines')
      .insert({
        claim_id: claim.id,
        expense_date: orgToday(),
        expense_type: 'Travel',
        description: 'Diesel',
        amount: 500_000,
      }),
  );
  ok(
    'claim receipt',
    await engineer
      .from('expense_claim_files')
      .insert({
        claim_id: claim.id,
        title: 'receipt',
        file_path: `${ORG_ID}/${claim.id}/${crypto.randomUUID()}/receipt.png`,
      }),
  );
  await rpc(engineer, 'submit claim', 'transition_expense_claim', {
    p_id: claim.id,
    p_to: 'Submitted',
    p_notes: null,
    p_payment_reference: null,
  });
  await rpc(exec, 'approve claim', 'transition_expense_claim', {
    p_id: claim.id,
    p_to: 'Approved',
    p_notes: null,
    p_payment_reference: null,
  });
  await rpc(pm, 'pay claim', 'transition_expense_claim', {
    p_id: claim.id,
    p_to: 'Paid',
    p_notes: null,
    p_payment_reference: `PAY-${tag}`,
  });
});

test.afterEach(async () => {
  if (!admin || !projectId) return;
  const fail = (step: string, e: { message: string } | null) => {
    if (e) throw new Error(`AC-IMP-090 cleanup ${step}: ${e.message}`);
  };
  fail('claims', (await admin.from('expense_claims').delete().eq('project_id', projectId)).error);
  if (floatId) {
    fail(
      'replenishments',
      (await admin.from('imprest_replenishments').delete().eq('float_id', floatId)).error,
    );
    fail('plans', (await admin.from('imprest_plans').delete().eq('float_id', floatId)).error);
    fail(
      'changes',
      (await admin.from('imprest_float_changes').delete().eq('float_id', floatId)).error,
    );
    fail('float', (await admin.from('imprest_floats').delete().eq('id', floatId)).error);
  }
  fail(
    'approvers',
    (await admin.from('spend_approvers').delete().eq('project_id', projectId)).error,
  );
  fail(
    'versions',
    (await admin.from('budget_versions').delete().eq('project_id', projectId)).error,
  );
  fail('project', (await admin.from('projects').delete().eq('id', projectId)).error);
  if (limitInserted)
    fail('limit', (await admin.from('org_imprest_settings').delete().eq('org_id', ORG_ID)).error);
  if (limitRestore !== null)
    fail(
      'limit restore',
      (
        await admin
          .from('org_imprest_settings')
          .update({ procurement_limit: limitRestore })
          .eq('org_id', ORG_ID)
      ).error,
    );
  projectId = '';
  floatId = '';
  limitInserted = false;
  limitRestore = null;
});

test('AC-IMP-090 the custodian requests replenishment of settled receipts', async ({ page }) => {
  const floatUrl = `/imprest/${floatId}`;
  // 1. The custodian asks for the receipts to be replenished.
  await signIn(page, 'pm@acme.test');
  await page.goto(floatUrl);
  await expect(page.getByTestId('figure-receipts')).toContainText(/500[.,]000/, {
    timeout: 20_000,
  });
  const header = page.getByTestId('record-header');
  await expect(header.getByText('Cash in hand')).toBeVisible();
  await header.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Record count' })).toBeVisible();
  await page.keyboard.press('Escape');
  await header.getByRole('button', { name: 'Request top-up' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Request top-up' }).click();
  await expect(page.getByRole('button', { name: 'Request top-up' })).toHaveCount(0, {
    timeout: 15_000,
  });
});

test('AC-IMP-090 Finance approves another person top-up request', async ({ page }) => {
  const floatUrl = `/imprest/${floatId}`;
  await prepareImprestTopUp(floatId, 'requested');
  // 2. A second person approves it on the same page. The custodian never sees Approve.
  await signIn(page, 'finance@acme.test');
  await page.goto(floatUrl);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0, {
    timeout: 15_000,
  });
});

test('AC-IMP-090 Finance pays a top-up another person approved', async ({ page }) => {
  await prepareImprestTopUp(floatId, 'requested');
  const topUp = need(
    'top-up',
    await admin!.from('imprest_replenishments').select('id').eq('float_id', floatId).eq('kind', 'replenishment').single(),
  );
  // The custodian asked and the Admin approves, so Finance is the third person and may pay.
  await rpc(await asUser('admin@acme.test'), 'approve top-up', 'transition_imprest_replenishment', {
    p_id: topUp.id,
    p_to: 'Approved',
  });
  const reference = `E2E-${Date.now()}`;
  await installJobTap(page);
  await signIn(page, 'finance@acme.test');
  await page.goto(`/imprest/${floatId}`);
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  const pay = page.getByRole('dialog');
  await pay.getByLabel('Payment reference (optional)').fill(reference);
  for (const job of ['AP-5', 'CF-FIN-5']) await expectJobEvents(page, job, ['user_job_started']);
  await pay.getByRole('button', { name: 'Pay', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pay', exact: true })).toHaveCount(0, {
    timeout: 15_000,
  });
  for (const job of ['AP-5', 'CF-FIN-5']) await expectJobEvents(page, job, ['user_job_started', 'user_job_done']);
  // No event of the payment carries its reference, an amount of the float, the project's name or the person.
  expect(await page.evaluate(() => JSON.stringify((window as unknown as { __pmoAnalyticsTap: unknown[] }).__pmoAnalyticsTap))).not.toMatch(new RegExp(`${reference}|${tag}|\\b(?:500000|5000000)\\b|Priya|finance@`));
  const paid = need('paid top-up', await admin!.from('imprest_replenishments').select('status').eq('id', topUp.id).single());
  expect(paid.status).toBe('Paid');
});

test('AC-IMP-090 Admin pays the approved top-up and sees restored cash with reconciled receipts', async ({
  page,
}) => {
  const floatUrl = `/imprest/${floatId}`;
  await prepareImprestTopUp(floatId, 'approved');
  // 3. A third person pays it with a reference.
  await signIn(page, 'admin@acme.test');
  await page.goto(floatUrl);
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  const pay = page.getByRole('dialog');
  await pay.getByLabel('Payment reference (optional)').fill(`E2E-${Date.now()}`);
  await pay.getByRole('button', { name: 'Pay', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pay', exact: true })).toHaveCount(0, {
    timeout: 15_000,
  });

  // 4. Goal oracle: cash back to the float amount, nothing waiting, books balance, the receipt marked replenished.
  await page.goto(floatUrl);
  await expect(page.getByTestId('figure-cash')).toContainText(/5[.,]000[.,]000/, {
    timeout: 20_000,
  });
  await expect(page.getByTestId('figure-receipts')).toContainText(/(^|\D)0(\D|$)/);
  await expect(page.getByTestId('figure-gap')).toContainText(/(^|\D)0(\D|$)/);
  await expect(page.getByText('Books do not balance')).toHaveCount(0);
  const receiptRow = page.getByRole('row').filter({ hasText: `${tag} diesel` });
  await expect(receiptRow).toContainText('Paid, topped up');
});

test('AC-IMP-090 open purchase requests can seed an unsaved plan', async ({ page }) => {
  const floatUrl = `/imprest/${floatId}`;
  await signIn(page, 'admin@acme.test');
  await page.goto(floatUrl);
  // 4b. AC-CAE-001/003: beside the plan, the project's open purchase requests are listed (or the empty state says who raises one);
  // when there are some, "Start the plan from these" opens the plan editor pre-filled, and nothing is saved until Create draft plan.
  const openRequests = page.getByTestId('open-requests');
  await expect(openRequests).toBeVisible({ timeout: 20_000 });
  const startPlan = page.getByRole('button', { name: 'Start the plan from these' });
  if ((await startPlan.count()) > 0 && (await startPlan.isEnabled())) {
    await startPlan.click();
    await expect(page.getByTestId('plan-seed-editor')).toBeVisible();
    await page.getByRole('button', { name: 'Discard' }).click();
    await expect(page.getByTestId('plan-seed-editor')).toHaveCount(0);
  } else {
    await expect(openRequests).toContainText(
      /No open purchase requests|can't see prices|nothing to fill in/,
    );
  }
});

test('AC-IMP-090 the Engineer submits a claim above the remaining plan', async ({ page }) => {
  // 5. Out of plan: the Engineer files a float claim above the month's remaining (2,000,000 planned, 500,000 drawn).
  await signIn(page, 'engineer@acme.test');
  await page.goto('/expenses/new');
  await page.getByRole('textbox', { name: /Title/ }).fill(`${tag} out of plan`);
  await pickComboboxOption(page, page, /^Project$/, new RegExp(tag), tag);
  await page.getByLabel('Budget category').selectOption({ label: 'Vehicle' });
  await pickComboboxOption(page, page, /^Charge to site cash$/, new RegExp(tag));
  await page.getByLabel(/^Date/).fill(orgToday());
  await page.getByLabel(/^Type/).selectOption('Travel');
  await page.getByLabel(/^Description/).fill('Truck hire');
  await page.getByRole('textbox', { name: 'Amount' }).fill('1700000');
  await expect(page.getByText(/above this month's plan/i)).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page).toHaveURL(/\/expenses\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  const claimUrl = page.url();
  // A float claim needs a receipt to be submitted (OQ-IMP-4); Storage is off in CI, so the row is written directly.
  const uiClaimId = claimUrl.split('/').pop() as string;
  ok(
    'ui claim receipt',
    await (admin as SupabaseClient)
      .from('expense_claim_files')
      .insert({
        org_id: ORG_ID,
        claim_id: uiClaimId,
        title: 'receipt',
        file_path: `${ORG_ID}/${uiClaimId}/${crypto.randomUUID()}/receipt.png`,
        uploaded_by_id: ENGINEER_ID,
      }),
  );
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByTestId('expense-status')).toHaveAttribute('data-status', 'Submitted', {
    timeout: 15_000,
  });
});

test('AC-IMP-090 the project approver cannot decide an out-of-plan claim', async ({ page }) => {
  const claimUrl = await prepareOutOfPlanClaim({ projectId, floatId, tag });
  // The project approver is not in the senior route: no Approve. The senior approver (Admin) decides it.
  await signIn(page, 'exec@acme.test');
  await page.goto(`/approvals?q=${encodeURIComponent(`${tag} out of plan`)}`);
  await expect(page).toHaveURL(/\/approvals/);
  await expect(
    page.getByTestId('approvals-caught-up').or(page.getByTestId('approvals-queue-region')),
  ).toBeVisible({ timeout: 15_000 });
  const waitingCount = page.getByTestId('approvals-waiting-count');
  if (await waitingCount.isVisible()) {
    await expect(waitingCount).not.toHaveText('—', { timeout: 15_000 });
  }
  await expect(page.getByTestId('approvals-queue-region').getByRole('button').filter({ hasText: `${tag} out of plan` })).toHaveCount(0); // the project approver's inbox does not list it
  await page.goto(claimUrl);
  await expect(page.getByTestId('imprest-exception-note')).toContainText('Out of plan', {
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: /^(Approve|Setujui)$/ })).toHaveCount(0);
});

test('AC-IMP-090 the senior approver discovers and decides the out-of-plan claim', async ({
  page,
}) => {
  const claimUrl = await prepareOutOfPlanClaim({ projectId, floatId, tag });
  await signIn(page, 'admin@acme.test');
  await page.goto(`/approvals?scope=expense&q=${encodeURIComponent(`${tag} out of plan`)}`);
  const queueRow = page.getByTestId('approvals-queue-region').getByRole('button').filter({ hasText: `${tag} out of plan` });
  await expect(queueRow).toBeVisible({ timeout: 15_000 });
  await queueRow.click();
  const inboxRow = page.getByTestId('approvals-preview-region');
  await expect(inboxRow.getByRole('heading', { name: `${tag} out of plan`, exact: true })).toBeVisible();
  await expect(inboxRow).toContainText('Out of plan', { timeout: 15_000 }); // the deciding inbox lists it, tagged
  await page.goto(claimUrl);
  await page.getByRole('button', { name: /^(Approve|Setujui)$/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Approve|Setujui)$/ })
    .click();
  await expect(page.getByTestId('expense-status')).toHaveAttribute('data-status', 'Approved', {
    timeout: 15_000,
  });
});


test('AC-IMP-090 the senior approver rejects a claim from the decision queue with a reason', async ({ page }) => {
  const claimUrl = await prepareOutOfPlanClaim({ projectId, floatId, tag });
  const claimId = claimUrl.split('/').pop()!;
  await signIn(page, 'admin@acme.test');
  await page.goto(`/approvals?scope=expense&q=${encodeURIComponent(`${tag} out of plan`)}`);
  const row = page.getByTestId('approvals-queue-region').getByRole('button').filter({ hasText: `${tag} out of plan` });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  const reject = page.getByTestId('decision-bar').getByRole('button', { name: /^(Reject|Tolak)$/ });
  await expect(reject).toBeEnabled({ timeout: 15_000 });
  await reject.click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('textbox').fill('Please clarify the receipt');
  await dialog.getByRole('button', { name: /^(Reject|Tolak)$/ }).click();
  // The modal hides the queue from role queries while the mutation is pending.
  await expect(dialog).not.toBeVisible({ timeout: 15_000 });
  await expect(row).not.toBeVisible({ timeout: 15_000 });
  const result = need('rejected claim', await admin!.from('expense_claims').select('status, rejection_notes').eq('id', claimId).single());
  expect(result.status).toBe('Rejected');
  expect(result.rejection_notes).toBe('Please clarify the receipt');
});
