// @e2e-isolation: self-isolated — unique invite email (Date.now()), admin invites Engineer, edge fn called + profiles row created; skips unless SUPABASE_FUNCTIONS_URL is set (edge runtime is disabled in config.toml).
import { test, expect, type Page } from '@playwright/test';
import { pickComboboxOption, signIn } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';

/**
 * AC-INV-001  Administration › Users › Invite — real cross-stack journey (ops-admin-surface S7
 * capstone, ADR-0010). Covers FR-INV-004/005/006.
 *
 * Given an org-Admin signed in on /administration, when they click "Invite user", fill a FRESH email +
 * role "Engineer" and submit, then:
 *   1. the `admin-invite-user` edge fn is invoked with that email (asserted by OBSERVING the live
 *      network response — the call is let through to the real stack, never stubbed), AND
 *   2. the directory shows the new user row within ~2s.
 *
 * Goal oracle: a `profiles` row exists (visible in the directory) with the new email, status active,
 * the caller's org, role "Engineer".
 *
 * SCOPE BOUNDARY: the invite-EMAIL/accept flow (Supabase GoTrue delivering the invite email + the
 * recipient setting a password) belongs to `auth-production-floor` and is explicitly OUT OF SCOPE —
 * this spec asserts ONLY "the edge fn was called with the email" + "the directory shows the new
 * profiles row". The email uses Date.now() for uniqueness so re-runs never collide with a prior
 * DUPLICATE_EMAIL.
 */

test.setTimeout(120_000);

/** Wait for the Users directory to finish its initial fetch (ListState loading marker gone). */
async function waitReady(page: Page) {
  await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });
}

/**
 * Click "Invite user" (submit) and return the admin-invite-user edge-fn response. Arms the response
 * waiter BEFORE the click so the response is never missed. Returns the live Response — the caller
 * asserts on its status (and retries on a transient gateway 503, see the spec body).
 */
async function submitInvite(page: Page, dialog: ReturnType<Page['getByRole']>) {
  const edgeFnResponse = page.waitForResponse(
    (res) => res.url().includes('/functions/v1/admin-invite-user') && res.request().method() === 'POST',
    { timeout: 30_000 },
  );
  await dialog.getByRole('button', { name: /invite user/i }).click();
  return edgeFnResponse;
}

// This spec is the ONLY e2e that invokes a REAL edge function (admin-invite-user) rather than
// mocking the functions/v1 route — its goal oracle #2 (the invited user appears as a live row)
// needs the invite to actually create the auth user + profile. But this repo disables the local
// edge runtime (`config.toml [edge_runtime] enabled = false`), so the call returns 503 wherever
// nothing else serves the functions.
//
// ⚑ The guard used to be `!process.env.CI`, which had the polarity BACKWARDS: it assumed local
// serves edge functions and CI does not. `[edge_runtime] enabled = false` applies to BOTH, so the
// spec skipped in CI (green by absence) and RAN locally, where it 503'd on every single run — the
// exact guard-inversion class fixed for the bench specs in #371/#372. Gate on the real signal
// instead: `SUPABASE_FUNCTIONS_URL`, which `scripts/serve-functions.sh` exports when it has
// actually started an edge-runtime container (same predicate the bench specs use).
//
// Follow-up (ops-admin): serve admin-invite-user in the ordinary lane (enable edge_runtime +
// SITE_URL) or mock the response + seed the row — then remove this gate. Never a green-washing
// skip: the goal oracle is intact, the dependency is simply absent unless the served lane is up.
const EDGE_RUNTIME_SERVED = Boolean(process.env.SUPABASE_FUNCTIONS_URL);
(EDGE_RUNTIME_SERVED ? test : test.skip)(
  'AC-INV-001: an Admin invites a new user — the admin-invite-user edge fn is called with the email AND the directory shows the new active Engineer row (goal oracle)',
  async ({ page }) => {
    // Date.now() guarantees a fresh email each run (no DUPLICATE_EMAIL collision with prior runs).
    const email = `ac-inv-001-${Date.now()}@invite.test`;

    await installJobTap(page);
    await signIn(page, 'admin@acme.test');
    await page.goto('/administration');
    await waitReady(page);

    // The "Invite user" affordance (FR-INV-004/006) is visible to an Admin.
    await expect(page.getByRole('button', { name: /invite user/i })).toBeVisible({ timeout: 10_000 });

    // Open the InviteFormModal.
    await page.getByRole('button', { name: /invite user/i }).click();
    const inviteDialog = page.getByRole('dialog');
    await expect(inviteDialog).toBeVisible({ timeout: 8_000 });
    await expect(inviteDialog.getByRole('heading', { name: 'Invite user' })).toBeVisible();

    // Fill the fresh email + pick the Engineer role, then arm the network oracle BEFORE submit.
    await inviteDialog.getByLabel(/full name/i).fill('E2E Invited Engineer');
    await inviteDialog.getByLabel(/email/i).fill(email);
    // The seed org has the built-in role set on, so the invite asks the job role; the access level follows from it.
    const jobRole = inviteDialog.getByRole('combobox', { name: /job role/i });
    if (await jobRole.count()) await pickComboboxOption(inviteDialog, page, /job role/i, /^Engineer/, 'Engineer');
    else await inviteDialog.getByLabel(/access level/i).selectOption('Engineer');

    // GOAL ORACLE 1 — the admin-invite-user edge fn is invoked with the email (OBSERVED, not stubbed:
    // the route handler lets the real call continue so the profiles row is actually created). We
    // capture the request body to assert the email was sent, and let the response through.
    let observedEmail: string | undefined;
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('/functions/v1/admin-invite-user') && req.method() === 'POST') {
        try {
          const body = JSON.parse(req.postData() ?? '{}');
          observedEmail = body.email;
        } catch {
          /* ignore — the response oracle still carries the assertion */
        }
      }
    });

    // Submit, capturing the edge-fn response. A transient gateway 503 (edge runtime cold-start) is
    // retried — it is a pure infrastructure signal, never the function's own contract (401/400/200/
    // 403/502). The FE keeps the modal open on error and resets its loading state, so re-clicking
    // "Invite user" re-submits the same filled form. We retry on 503 ONLY; any other non-2xx fails
    // the test honestly with the real status code. (The primary fix for the 503 churn — Playwright
    // writing artifacts into the edge-runtime's watched tree — is the out-of-worktree `outputDir` in
    // playwright.config.ts; this retry is defence-in-depth for an occasional first-call cold-start.)
    for (const job of ['ADM-1', 'CF-HR-6']) await expectJobEvents(page, job, ['user_job_started']);
    let response = await submitInvite(page, inviteDialog);
    for (let attempt = 0; attempt < 4 && response.status() === 503; attempt++) {
      await page.waitForTimeout(2500);
      await expect(inviteDialog).toBeVisible({ timeout: 8_000 });
      response = await submitInvite(page, inviteDialog);
    }

    // The edge fn ran (2xx is success — issuance of the profiles row). Any other status is a REAL
    // failure surfaced honestly with the status code.
    expect(response.ok(), `admin-invite-user returned ${response.status()}`).toBeTruthy();
    // The request carried the email we entered (defensive — also observable via the response path).
    expect(observedEmail).toBe(email);

    // GOAL ORACLE 2 — the directory now shows the new user row with role "Engineer", status Active.
    // The react-query `useUsers` cache invalidates on the invite mutation's success; wait for the
    // row whose User cell carries the email (unique per user).
    const newRow = page.locator('table tbody tr').filter({ hasText: email });
    await expect(newRow).toBeVisible({ timeout: 15_000 });
    // The cell states the job role and, with the built-in role set on, the access level under it.
    await expect(newRow.getByRole('cell', { name: /^Engineer( Engineer)?$/ })).toBeVisible();
    await expect(newRow.getByText('Active')).toBeVisible();
    for (const job of ['ADM-1', 'CF-HR-6']) await expectJobEvents(page, job, ['user_job_started', 'user_job_done']);
  },
);
