// @e2e-isolation: read-only — navigates Indonesian list, crew and timesheet screens as seeded PM and Engineer roles and asserts wording; no DB writes.
import { test, expect, type Page } from '@playwright/test';
import { openAppPath, signIn } from './helpers';
import { localePatch, overrideProfile } from './support/profile-override';

/**
 * Story 12.3 (epic-ux-names-wording) — Indonesian screens show no English group, tab or menu
 * words (E12-REQ-10, E12-REQ-11, E12-REQ-12, INV-1).
 *
 * Role-job journey as the Project Manager (local seed `pm@acme.test`, the seeded equivalent of
 * `pm@mp-pmo.test` since `supabase/seed.sql` has no `mp-pmo.test` accounts) in Indonesian:
 * open the incidents, meetings, quantity-changes, subcontract-certificates, crews and timesheets
 * screens and verify the approved Indonesian first tabs, "Kelompokkan menurut" grouping controls,
 * "Impor" crew menu and "Persetujuan lembar waktu" link with no English leftovers.
 */

async function assertIndonesianGroupControl(page: Page) {
  const groupSelect = page.getByRole('combobox', { name: 'Kelompokkan menurut' });
  await expect(groupSelect).toBeVisible();
  const options = await groupSelect.locator('option').allTextContents();
  expect(options.filter((text) => text.includes(': ')).length).toBeGreaterThan(0);
  expect(options.filter((text) => !text.includes(': ')).length).toBeLessThanOrEqual(1);
  for (const text of options) {
    // The "no grouping" option is the bare label (approved list picture); every real group follows a colon.
    expect(text).toMatch(/^Kelompokkan menurut(: \S.*)?$/);
    expect(text).not.toMatch(/^(Group by|Group:|Kelompok:|Kelompokkan berdasarkan|Kelompokkan:)/);
  }
  await expect(page.getByRole('combobox', { name: 'Group by' })).toHaveCount(0);
}

/** These lists have more views than fit as buttons, so the views are the options of one select. */
async function assertFirstViewOption(page: Page, indonesian: RegExp, english: RegExp) {
  const select = page.getByRole('combobox').filter({ has: page.locator('option', { hasText: indonesian }) });
  await expect(select).toBeVisible();
  await expect(select.locator('option').first()).toHaveText(indonesian);
  await expect(page.locator('option', { hasText: english })).toHaveCount(0);
}

test.describe('story 12.3 — Indonesian group, tab and menu wording', () => {
  test('project manager opens Indonesian lists and finds approved first tabs and group controls with no English leftovers', async ({ page }) => {
    await overrideProfile(page, localePatch('id'));
    await signIn(page, 'pm@acme.test');

    // Incidents list (/incidents)
    await openAppPath(page, '/incidents');
    await expect(page.getByRole('heading', { name: 'Insiden', level: 1 })).toBeVisible();
    await assertFirstViewOption(page, /^Semua insiden( [\d.]+)?$/, /^All incidents( [\d.]+)?$/);
    await assertIndonesianGroupControl(page);

    // Meetings list (/meetings)
    await openAppPath(page, '/meetings');
    await expect(page.getByRole('heading', { name: 'Rapat', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Semua rapat( [\d.]+)?$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^All meetings( [\d.]+)?$/ })).toHaveCount(0);
    await assertIndonesianGroupControl(page);

    // Quantity changes list (/quantity-changes)
    await openAppPath(page, '/quantity-changes');
    await expect(page.getByRole('heading', { name: 'Permintaan perubahan kuantitas', level: 1 })).toBeVisible();
    await assertFirstViewOption(page, /^Semua permintaan( [\d.]+)?$/, /^All requests( [\d.]+)?$/);
    await assertIndonesianGroupControl(page);

    // Subcontract certificates list (/subcontract-certificates)
    await openAppPath(page, '/subcontract-certificates');
    await expect(page.getByRole('heading', { name: 'Sertifikat kemajuan pekerjaan', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Semua sertifikat( [\d.]+)?$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^All certificates( [\d.]+)?$/ })).toHaveCount(0);
    await assertIndonesianGroupControl(page);
  });

  test('project manager sees "Impor" on crews and "Persetujuan lembar waktu" on timesheets in Indonesian', async ({ page }) => {
    await overrideProfile(page, localePatch('id'));
    await signIn(page, 'pm@acme.test');

    // Crews (/crews)
    await openAppPath(page, '/crews');
    await expect(page.getByRole('heading', { name: 'Kru', level: 1 })).toBeVisible();
    const importButton = page.getByRole('button', { name: 'Impor', exact: true });
    await expect(importButton).toBeVisible();
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
    await importButton.click();
    await expect(page.getByRole('menuitem', { name: 'Impor kru', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Impor anggota kru', exact: true })).toBeVisible();

    // Timesheets (/timesheets)
    await openAppPath(page, '/timesheets');
    await expect(page.getByRole('heading', { name: 'Lembar waktu', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Persetujuan lembar waktu/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Persetujuan timesheet/i })).toHaveCount(0);
  });

  test('restricted role keeps existing crew import permission gate in Indonesian', async ({ page }) => {
    await overrideProfile(page, localePatch('id'));
    await signIn(page, 'engineer@acme.test');

    await openAppPath(page, '/crews');
    await expect(page.getByRole('heading', { name: 'Kru', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Impor', exact: true })).toHaveCount(0);
  });
});
