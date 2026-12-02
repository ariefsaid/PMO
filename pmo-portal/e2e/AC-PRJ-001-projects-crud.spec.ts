// @e2e-isolation: self-isolated — creates unique project names (Date.now()), full CRUD journey creates/edits/archives own data; no seed coupling.
import { test, expect, type Page } from '@playwright/test';
import { throwawayLike } from './support/throwawaySession';
import { login, pickComboboxOption, visibleToast, stubErpProjectSync } from './helpers';

/**
 * AC-PRJ-001  Projects CRUD — real user journeys (binding BDD authoring principle).
 *
 * Covers:
 *   AC-PRJ-003  PM creates a new project (Leads) → the new row appears in the Pipeline
 *   AC-PRJ-004  PM edits the project header (name) on the detail page → the change persists
 *   AC-PRJ-005  Executive archives a project → it leaves the default index
 *
 * Roles (seed.sql): pm@acme.test, exec@acme.test, finance@acme.test.
 * RBAC authority: docs/design/rbac-visibility.md §B/§B2 + docs/adr/0019.
 */

test.setTimeout(120_000);

let pm: Awaited<ReturnType<typeof throwawayLike>> | undefined;
test.afterEach(async () => { await pm?.cleanup(); pm = undefined; });

async function waitProjectsReady(page: Page) {
  await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 20_000 });
}

// Desktop cards open a record panel; wait for its full-page link before following it.
async function openProjectPage(page: Page, name: string) {
  await page.getByText(name, { exact: true }).first().click();
  await page.getByRole('link', { name: 'Open full page', exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u);
}

// ── AC-PRJ-003 / AC-PRJ-004 / AC-PRJ-005 — full delivery CRUD journey ──────────

// Model B (ADR-0020): a created project originates as Leads → it lives in the
// Pipeline, NOT the active Projects list. The PM creates it (from the Projects "New project" CTA),
// finds it in the Pipeline, opens it at the canonical /projects/:id route (pipeline lens), edits
// its header there, then an Exec archives it; goal-oracle: created → in the Pipeline, updated
// after edit, gone from the Pipeline after archive.
test(
  'AC-PRJ-003 + AC-PRJ-004 + AC-PRJ-005: PM creates a project (Leads → in the Pipeline), edits its header on the canonical detail page, then Exec archives it',
  async ({ page }) => {
    const runId = Date.now();
    const dealName = `E2E-Deal-${runId}`;
    const editedName = `${dealName}-EDITED`;
    await stubErpProjectSync(page);

    // ── Step 1: AC-PRJ-003 — PM creates a new project ─────────────────────────────
    // Own PM login: the sign-out in step 3 is global and would kill the shared pm fixture session (#3186).
    pm = await throwawayLike('pm@acme.test');
    await pm.signIn(page);
    await page.goto('/projects');
    await waitProjectsReady(page);

    const newBtn = page.getByRole('button', { name: /new project/i });
    await expect(newBtn).toBeVisible({ timeout: 10_000 });
    await newBtn.click();

    await page.getByLabel(/project name/i).fill(dealName);
    // Client company FK picker (Combobox): wait for the async option list to settle, then pick the
    // seed client, never the first option (the bare listbox.option.first().click() races the lazy load→ready re-render →
    // a lost selection that blocks the Create-project submit; see helpers.pickComboboxOption).
    await pickComboboxOption(page, page, /client company/i, /^Meridian Steelworks/);
    await page.getByRole('button', { name: /^Create project$/i }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u, { timeout: 15_000 });

    // GOAL ORACLE: the new Leads project is in the Pipeline (not the active Projects list).
    await page.goto('/sales');
    await expect(page.getByText(dealName).first()).toBeVisible({ timeout: 15_000 });

    // ── Step 2: AC-PRJ-004 — PM edits the header on the canonical detail page ───
    // Follow the record panel’s full-page link to edit the canonical project page.
    await openProjectPage(page, dealName);
    await page.getByRole('button', { name: /^Edit$/i }).click();

    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible({ timeout: 8_000 });
    const nameInput = editDialog.getByLabel(/project name/i);
    await nameInput.clear();
    await nameInput.fill(editedName);
    await editDialog.getByRole('button', { name: /save project/i }).click();

    // GOAL ORACLE: the edited name shows in the detail header.
    await expect(editDialog).not.toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: editedName })).toBeVisible({ timeout: 15_000 });

    // ── Step 3: AC-PRJ-005 — Executive archives the deal ───────────────────────
    // Sign out through the account menu, asserting the login page explicitly BEFORE
    // changing persona (no swallowed click, no weaker proxy).
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
    await login(page, 'exec@acme.test');
    await page.goto('/sales');
    await openProjectPage(page, editedName);

    await page.getByRole('button', { name: 'Project actions' }).click();
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
    const archiveDialog = page.getByRole('alertdialog');
    await expect(archiveDialog).toBeVisible({ timeout: 8_000 });
    await archiveDialog.getByRole('button', { name: /archive project/i }).click();
    await expect(visibleToast(page, 'Project archived')).toBeVisible({ timeout: 15_000 });

    // GOAL ORACLE: back in the Pipeline, the archived deal is gone from the default list.
    await page.goto('/sales');
    await expect(page.getByText('Northwind ERP Rollout').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(editedName)).toHaveCount(0, { timeout: 15_000 });
  },
);
