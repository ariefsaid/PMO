// @e2e-isolation: self-isolated — creates unique company name (Date.now()), CRUD journey creates/edits/archives own data; no seed coupling.
import { test, expect, type Page } from '@playwright/test';
import { login } from './helpers';

/**
 * AC-CO-001  Companies CRUD — real user journey (binding BDD authoring principle).
 *
 * Covers in one sequential journey:
 *   AC-CO-001  list loads for write-role → "New company" CTA is visible
 *   AC-CO-003  create company → new row appears in the list
 *   AC-CO-004  edit company   → the change persists in the list
 *   AC-CO-005  archive company → it leaves the default list
 *
 * Isolation: the unique company name is generated inside the journey test so all
 * steps share the same name and there is zero seed-coupling.
 *
 * Role: admin@acme.test (full write).
 *
 * RBAC authority: docs/design/rbac-visibility.md §D — Admin ● create/edit/archive;
 *                 Engineer ○ (no Companies nav, no New company button).
 */

test.setTimeout(120_000);

/** Wait for the Companies page to finish its initial data fetch. */
async function waitReady(page: Page) {
  // The loading variant renders <ListState variant="loading"> → data-testid="liststate-loading"
  // (aria-busy). Wait until that marker is gone, mirroring AC-1011/AC-401's projects-loading wait.
  // The previous `[data-slot="skeleton"]` selector matched nothing → the wait was a silent no-op.
  await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });
}

/**
 * Locate the DataTable row whose first cell contains the record link for `name`.
 * CW-4b retired the drawer-as-record: the first cell's link now reads
 * "Open <name>" (it navigates to the routable `/companies/:id` page) — the locator filters
 * by that button so it stays stable + exact per row (e.g. "E2E-Co-123" vs "E2E-Co-123-EDITED").
 */
function companyRow(page: Page, name: string) {
  return page.locator('table tbody tr').filter({
    has: page.getByRole('link', { name: `Open ${name}`, exact: true }),
  });
}

/** Hover a row and click its "Row actions" trigger (DataTable RowMenu). */
async function openRowMenu(page: Page, row: ReturnType<typeof page.locator>) {
  await row.hover();
  // DataTable's RowMenu trigger carries aria-label="Row actions"
  await row.getByRole('button', { name: 'Row actions' }).click();
}

// ── AC-CO-001 / AC-CO-003 / AC-CO-004 / AC-CO-005 — full admin CRUD journey ──

test(
  'AC-CO-001 + AC-CO-003 + AC-CO-004 + AC-CO-005: admin creates, edits, then archives a company — goal oracle: row present after create, updated after edit, gone after archive',
  async ({ page }) => {
    // Unique sentinel: generated inside the test so all steps share the same name.
    const runId    = Date.now();
    const coName   = `E2E-Co-${runId}`;
    const coEdited = `${coName}-EDITED`;
    const coType   = 'Vendor';

    await login(page, 'admin@acme.test');
    await page.goto('/companies');
    await waitReady(page);

    // ── Step 1: AC-CO-001 — "New company" CTA is visible for Admin ────────────
    const newBtn = page.getByRole('button', { name: /new company/i });
    await expect(newBtn).toBeVisible({ timeout: 10_000 });

    // ── Step 2: AC-CO-003 — create the company ────────────────────────────────
    await newBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 8_000 });

    await dialog.getByLabel(/company name/i).fill(coName);
    // SelectField for Type renders as a native <select>
    await dialog.locator('select').first().selectOption(coType);
    await dialog.getByRole('button', { name: /create company/i }).click();

    // GOAL ORACLE: modal closes; new row IS in the list with correct type
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    const createRow = companyRow(page, coName);
    await expect(createRow).toBeVisible({ timeout: 15_000 });
    await expect(createRow.getByText('Supplier')).toBeVisible();

    // ── Step 3: AC-CO-004 — edit the company ──────────────────────────────────
    await openRowMenu(page, createRow);
    await page.getByRole('menuitem', { name: /^edit$/i }).click();

    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible({ timeout: 8_000 });

    const nameInput = editDialog.getByLabel(/company name/i);
    await nameInput.clear();
    await nameInput.fill(coEdited);
    await editDialog.getByRole('button', { name: /save company/i }).click();

    // GOAL ORACLE: modal closes; edited name IS in the list; original exact name IS gone
    await expect(editDialog).not.toBeVisible({ timeout: 15_000 });
    const editedRow = companyRow(page, coEdited);
    await expect(editedRow).toBeVisible({ timeout: 15_000 });
    // The UN-edited name cell must not appear (exact match so "-EDITED" row won't confuse)
    await expect(companyRow(page, coName)).not.toBeVisible({ timeout: 5_000 });

    // ── Step 4: AC-CO-005 — archive the company ───────────────────────────────
    await openRowMenu(page, editedRow);
    await page.getByRole('menuitem', { name: /^archive$/i }).click();

    // ConfirmDialog (default tone) — confirm the archive action
    const archiveDialog = page.getByRole('dialog');
    await expect(archiveDialog).toBeVisible({ timeout: 8_000 });
    await archiveDialog.getByRole('button', { name: /archive company/i }).click();

    // GOAL ORACLE: the row IS gone from the default (non-archived) list
    await expect(editedRow).not.toBeVisible({ timeout: 15_000 });
    // The page is still the companies index (no error / redirect)
    await expect(page).toHaveURL(/\/companies/);
  },
);

// ── CW-4b — list → open the routable /companies/:id record page → Back ─────────

test(
  'CW-4b: admin creates a company, opens its routable /companies/:id record page from the row, then Back returns to the directory — goal oracle: the URL is /companies/:id and the record header shows the company name',
  async ({ page }) => {
    const runId = Date.now();
    const coName = `E2E-CoPage-${runId}`;

    await login(page, 'admin@acme.test');
    await page.goto('/companies');
    await waitReady(page);

    // Seed a company to open.
    await page.getByRole('button', { name: /new company/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 8_000 });
    await dialog.getByLabel(/company name/i).fill(coName);
    await dialog.getByRole('button', { name: /create company/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });

    const row = companyRow(page, coName);
    await expect(row).toBeVisible({ timeout: 15_000 });

    // ── Open the record page (the drawer-as-record is retired — rows navigate) ──
    await row.getByRole('link', { name: `Open ${coName}`, exact: true }).click();

    // GOAL ORACLE: the URL is the routable record route and the RecordHeader shows the name.
    await expect(page).toHaveURL(/\/companies\/[0-9a-f-]+$/i, { timeout: 15_000 });
    const header = page.getByTestId('record-header');
    await expect(header).toBeVisible({ timeout: 10_000 });
    await expect(header.getByText(coName)).toBeVisible();
    // The Contacts collection has its own tab on the company record.
    await page.getByRole('tab', { name: /^Contacts(?:\s+\d+)?$/ }).click();
    await expect(page.getByTestId('company-tabpanel-contacts').getByText(/no contacts yet/i)).toBeVisible({ timeout: 10_000 });

    // ── Back returns to the directory — the breadcrumb "Companies" crumb is the desktop
    //    back affordance (the in-content BackBar is the mobile-only escape). ────────────
    await page
      .getByRole('navigation', { name: /breadcrumb/i })
      .getByRole('link', { name: /^companies$/i })
      .click();
    await expect(page).toHaveURL(/\/companies$/, { timeout: 10_000 });
    await waitReady(page);
    await expect(companyRow(page, coName)).toBeVisible({ timeout: 15_000 });
  },
);

test(
  'AC-2077: middle-clicking a company record opens its detail in a new tab and leaves the original directory in place',
  async ({ page, context }) => {
    await login(page, 'admin@acme.test');
    await page.goto('/companies');
    await waitReady(page);

    // A seeded company: the first row can be another journey's transient company, gone by the time the new tab loads.
    const link = page.getByRole('link', { name: 'Open Atlas Chemicals Plant' });
    await expect(link).toBeVisible();
    const href = await link.getAttribute('href');
    expect(href).toMatch(/^\/companies\/[0-9a-f-]+$/i);

    const openedPage = context.waitForEvent('page');
    await link.click({ button: 'middle' });
    const detailTab = await openedPage;
    await expect(detailTab).toHaveURL(new URL(href!, page.url()).toString(), { timeout: 15_000 });
    await expect(detailTab.getByTestId('record-header')).toBeVisible({ timeout: 10_000 });

    await expect(page).toHaveURL(/\/companies$/);
    await expect(link).toBeVisible();
    await detailTab.close();
  },
);
