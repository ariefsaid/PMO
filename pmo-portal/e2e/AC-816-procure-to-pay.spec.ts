// @e2e-isolation: dedicated-row — owns PROC-2026-009 (60000000-0000-0000-0000-000000000009); full Draft→Paid journey, no other spec reads it.
import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { login, pickComboboxOption, recordOrderWithConfirm, requireServiceRoleKey } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';
// NOTE (IA-3 re-skin): the visible status pill now shows the human stage label
// (e.g. "Purchase Request"); the raw lifecycle enum is asserted via the badge's
// stable `data-status` attribute so this oracle survives the presentation change.
//
// NOTE (OD-UX-1 write policy, supersedes the old confirm-every-write gate): a
// ConfirmDialog is shown IFF the write is consequential/financial — the set
// {Approve, Reject, Cancel, Mark-as-Paid}. The ROUTINE reversible forward steps
// (Submit for approval, Request quotations, Record order) are SINGLE-CLICK + a toast
// (no modal); Record receipt and Record supplier invoice capture their evidence inline.
// GR/payment record-creation forms keep their confirm. The goal-oracle is unchanged:
// the full PR/PO/GR/VI trail
// is minted as the deal walks Draft→Paid; only the per-step interaction changed.

// AC-816 — full procure-to-pay happy path: Draft→Requested→Approved→Ordered→Received→
// Vendor Invoiced→Paid with minted PR#/PO#/GR#/VI# trail.
//
// Uses PROC-2026-009 (60000000-0000-0000-0000-000000000009) — seeded as Draft,
// requested_by = pm@acme.test (a2).  SoD strategy:
//   • pm@acme.test submits (Draft→Requested)
//   • admin@acme.test approves (Admin break-glass, exempt from SoD-a), records the order and receipt
//   • finance@acme.test records the supplier invoice and payment (finance ≠ admin/approver → SoD-b passes)
//
// (FR-PROC-002/005/006/008/009/010/011, NFR-PROC-UI-001)

const PROC_ID = '60000000-0000-0000-0000-000000000009';
const PROC_CODE = 'PROC-2026-009';
const EXPECTED_ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const PROC_URL = `/procurement/${PROC_ID}`;
const VITE_ENV = loadEnv('development', process.cwd(), 'VITE_');
const SUPABASE_URL = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_URL ?? VITE_ENV.VITE_SUPABASE_URL,
);

// This is an eight-step journey across three roles with four visible record writes. The first
// promotion-gate attempt exceeded Playwright's 30s default after reaching Paid, so keep the
// goal-oracle budget explicit while the per-attempt reset below makes retries independent.
test.setTimeout(120_000);

// Retry-idempotency: the journey mutates one dedicated seed procurement all the way to Paid.
// Playwright retries the same test without resetting the shared database, so every attempt must
// remove the generated children and restore the parent before asserting the Draft start state.
// This mirrors AC-DEL-022's service-role reset pattern; local runs without a service key rely on
// the normal `supabase db reset` fixture setup and remain runnable.
test.beforeEach(async () => {
  const serviceKey = requireServiceRoleKey();
  if (!serviceKey) return;

  const admin = createClient(SUPABASE_URL, serviceKey, { auth: { persistSession: false } });
  const { data: target, error: targetError } = await admin
    .from('procurements')
    .select('id, org_id, code')
    .eq('id', PROC_ID)
    .eq('org_id', EXPECTED_ORG_ID)
    .eq('code', PROC_CODE)
    .maybeSingle();
  if (targetError || !target) {
    throw new Error('AC-816 fixture cleanup target is not the expected E2E procurement');
  }

  const childTables = [
    'payments',
    'procurement_invoices',
    'procurement_receipts',
    'purchase_orders',
    'purchase_requests',
    'procurement_status_events',
  ] as const;

  for (const table of childTables) {
    const { error } = await admin
      .from(table)
      .delete()
      .eq('procurement_id', target.id)
      .eq('org_id', target.org_id);
    if (error) throw new Error(`AC-816 reset failed for ${table}: ${error.message}`);
  }

  const { error } = await admin
    .from('procurements')
    .update({
      status: 'Draft',
      pr_number: null,
      po_number: null,
      approval_notes: null,
      rejection_notes: null,
      approved_by_id: null,
      vendor_id: null, // journey precondition: no supplier (a prior run leaves one)
      vendor_invoiced_at: null,
    })
    .eq('id', target.id)
    .eq('org_id', target.org_id)
    .eq('code', PROC_CODE);
  if (error) throw new Error(`AC-816 reset failed for procurement: ${error.message}`);
});

/** Click the named button inside the open ConfirmDialog (role="dialog"). */
async function confirmVia(page: Page, confirmLabel: string) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  const confirmBtn = dialog.getByRole('button', { name: confirmLabel, exact: true });
  await expect(confirmBtn).toBeVisible();
  await confirmBtn.click();
}

test('AC-816 full procure-to-pay happy path: Draft→Requested→Approved→Ordered→Received→Vendor Invoiced→Paid with PR/PO/GR/VI trail', async ({ page }) => {

  // ── Step 1: pm@acme.test submits (Draft → Requested) ─────────────────────
  await login(page, 'pm@acme.test');
  await page.goto(PROC_URL);

  // Wait for page to fully load (not in loading skeleton)
  await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Draft', { timeout: 10_000 });

  // Submit for approval is a ROUTINE forward step (OD-UX-1) → single click, no dialog.
  await page.getByRole('button', { name: 'Submit for approval' }).click();

  // Wait for status to advance to Requested and PR# to appear
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested', { timeout: 15_000 });
  await expect(page.getByText(/^PR-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });

  // ── Step 2: admin approves (Requested → Approved) ────────────────────────
  await login(page, 'admin@acme.test');
  await page.goto(PROC_URL);
  await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested', { timeout: 10_000 });

  await page.getByRole('button', { name: 'Approve' }).click();
  await confirmVia(page, 'Approve');
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 15_000 });

  // ── Step 3: admin records the PO (Approved → Ordered) — routine, single click ─
  // An order needs its supplier: the first tap opens the supplier picker; then it is confirmed, naming supplier and amount.
  await page.getByRole('button', { name: 'Record order' }).first().click();
  const supplierDialog = page.getByRole('dialog', { name: 'Set supplier' });
  await expect(supplierDialog).toBeVisible({ timeout: 10_000 });
  await pickComboboxOption(supplierDialog, page, /Supplier/, /SunVolt Modules Co\./);
  await supplierDialog.getByRole('button', { name: 'Save supplier' }).click();
  await expect(supplierDialog).toBeHidden({ timeout: 10_000 });
  await recordOrderWithConfirm(page, 'SunVolt Modules Co.');
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Ordered', { timeout: 15_000 });
  await expect(page.getByText(/^PO-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });

  // ── Step 4: admin records receipt (Ordered → Received) with its evidence ──
  await page.getByRole('button', { name: 'Record receipt' }).click();
  await expect(page.getByTestId('form-create-gr')).toBeVisible({ timeout: 5_000 });

  // Select Complete status
  await page.getByTestId('gr-status-select').selectOption('Complete');
  // Click Save GR in the form — this stages the GR for confirmation (no single-click write)
  await page.getByTestId('btn-save-gr').click();
  // Confirm inside the dialog that appears (confirmLabel = "Save GR" per confirmCopy.createGR)
  await confirmVia(page, 'Save GR');
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Received', { timeout: 15_000 });

  // GR# should appear in the document trail (rendered in both trail panel and receipts section)
  await expect(page.getByText(/^GR-\d{10}$/).first()).toBeVisible({ timeout: 15_000 });

  // ── Step 6+7: finance records the supplier invoice — O3/OD-W3-3: clicking "Record supplier invoice"
  //    opens an INLINE capture that records the invoice (status + date) AS PART OF the transition
  //    (evidence-with-state), rather than transitioning first and capturing the VI in a later form. ──
  await login(page, 'finance@acme.test');
  await page.goto(PROC_URL);
  await expect(page.getByTestId('procurement-loading')).not.toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Received', { timeout: 10_000 });

  await page.getByRole('button', { name: 'Record supplier invoice' }).click();
  // The inline capture replaces the action button (not a bare transition).
  await expect(page.getByTestId('vi-inline-capture')).toBeVisible({ timeout: 5_000 });
  // The invoice's receipt status — N1: "Paid" is NOT offered here ("Record payment" is the sole
  // PR→Paid authority); record the invoice as Scheduled-for-payment + its date.
  await page.getByTestId('vi-status-select').selectOption('Scheduled');
  await page.getByTestId('vi-date-input').fill('2026-06-09');
  // #505 (0196): a supplier invoice must state whether its amount already includes tax, and how much
  // tax that is — neither is recoverable from the total afterwards, so the submit is blocked until
  // both are answered. A deliberate added step in the journey, not a workaround.
  await page.getByTestId('vi-tax-treatment-select').selectOption('exclusive');
  await page.getByTestId('vi-tax-amount-input').fill('0');
  await page.getByTestId('btn-submit-vi-capture').click();

  // The transition + VI-create fire together → status Vendor Invoiced + VI# in the document trail.
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Vendor Invoiced', { timeout: 15_000 });
  await expect(page.getByText(/^VI-\d{10}$/).first()).toBeVisible({ timeout: 15_000 });

  // ── Step 8: finance marks Paid (Vendor Invoiced → Paid) ──────────────────
  // SoD-b: admin approved (step 2), finance pays — distinct users → allowed.
  await page.getByRole('button', { name: 'Record payment' }).click();
  await confirmVia(page, 'Mark as Paid');
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Paid', { timeout: 15_000 });

  // ── Final assertions: full document trail PR/PO/GR/VI all visible ─────────
  // Numbers may appear in both the doc-trail panel and the detail sections — use .first()
  await expect(page.getByText(/^PR-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^PO-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^GR-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^VI-\d{10}$/).first()).toBeVisible({ timeout: 10_000 });
});
