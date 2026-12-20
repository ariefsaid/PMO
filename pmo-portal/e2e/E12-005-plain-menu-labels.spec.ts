// @e2e-isolation: self-isolated — creates its own disposable organisation, Project Manager, Engineer and org_terminology rows, then deletes them in finally.
import { expect, test } from '@playwright/test';
import { need, ok, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

/**
 * Story 12.5 (epic-ux-names-wording) — Indonesian menu labels and org_terminology resolution
 * (E12-REQ-15, E12-REQ-16, INV-1).
 *
 * Uses an isolated disposable organisation and disposable Project Manager (`project_manager`, the
 * local equivalent of `pm@mp-pmo.test`) so both shipped Indonesian defaults and real
 * `org_terminology` overrides are verified end to end without touching any shared seed row:
 * - Shipped defaults: `/material-requests` reads "Permintaan material", `/imprest` preserves
 *   site-cash meaning as "Kas lapangan", and `/expenses` reads "Biaya" with distinct employee
 *   advance controls ("Uang muka karyawan" / "Ajukan uang muka karyawan").
 * - Organisation overrides: inserting `org_terminology` rows for `materialRequest` and `imprest`
 *   in the disposable organisation rewrites `/material-requests` and `/imprest` while leaving
 *   `/expenses` unchanged; clearing those rows restores the plain Indonesian defaults.
 */

test.describe('story 12.5 — Indonesian menu labels and terminology overrides', () => {
  test('project manager reads shipped Indonesian menu defaults, distinct employee advance destination, and org_terminology override resolution', async ({ page }) => {
    const db = serviceClient('story-12-5-menu-labels');
    const org = need(
      'organisation',
      await db.from('organizations').insert({ name: `Menu labels ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single(),
    );
    let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
    try {
      manager = await createJobRoleUser(db, org.id, 'project_manager');
      ok('pin Indonesian profile', await db.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).eq('id', manager.id));

      await manager.signIn(page);
      await page.goto('/');

      // 1. Shipped defaults (no org_terminology rows).
      const nav = page.getByRole('navigation', { name: 'Navigasi utama' });
      const materialLink = nav.getByRole('link', { name: 'Permintaan material', exact: true });
      const siteCashLink = nav.getByRole('link', { name: 'Kas lapangan', exact: true });
      const expensesLink = nav.getByRole('link', { name: 'Biaya', exact: true });

      await expect(materialLink).toHaveAttribute('href', '/material-requests');
      await expect(siteCashLink).toHaveAttribute('href', '/imprest');
      await expect(expensesLink).toHaveAttribute('href', '/expenses');
      await expect(nav.getByRole('link', { name: /^MRO$/ })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: /^CA \(cash advance\)$/ })).toHaveCount(0);

      // Site cash route preserves site cash meaning.
      await siteCashLink.click();
      await expect(page).toHaveURL(/\/imprest$/);
      await expect(page.getByRole('heading', { name: 'Kas lapangan', level: 1 })).toBeVisible();

      // Expenses route holds the distinct employee cash advance destination and labels.
      await expensesLink.click();
      await expect(page).toHaveURL(/\/expenses$/);
      await expect(page.getByRole('heading', { name: 'Biaya', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Uang muka karyawan', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ajukan uang muka karyawan', exact: true })).toBeVisible();

      // Material requests route opens to Permintaan material.
      await materialLink.click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(page.getByRole('heading', { name: 'Permintaan material', level: 1 })).toBeVisible();

      // 2. Organisation overrides in org_terminology rewrite materialRequest and imprest only.
      ok('insert org terminology overrides', await db.from('org_terminology').insert([
        { org_id: org.id, term_key: 'materialRequest', locale: 'id', singular: 'MRO', plural: 'MRO' },
        { org_id: org.id, term_key: 'imprest', locale: 'id', singular: 'CA (cash advance)', plural: 'CA (cash advance)' },
      ]));
      await page.goto('/');
      await expect(nav.getByRole('link', { name: 'MRO', exact: true })).toHaveAttribute('href', '/material-requests');
      await expect(nav.getByRole('link', { name: 'CA (cash advance)', exact: true })).toHaveAttribute('href', '/imprest');
      await expect(nav.getByRole('link', { name: 'Biaya', exact: true })).toHaveAttribute('href', '/expenses');

      // 3. Removing the org_terminology rows restores the plain Indonesian defaults.
      ok('clear org terminology overrides', await db.from('org_terminology').delete().eq('org_id', org.id));
      await page.goto('/');
      await expect(nav.getByRole('link', { name: 'Permintaan material', exact: true })).toHaveAttribute('href', '/material-requests');
      await expect(nav.getByRole('link', { name: 'Kas lapangan', exact: true })).toHaveAttribute('href', '/imprest');
      await expect(nav.getByRole('link', { name: 'Biaya', exact: true })).toHaveAttribute('href', '/expenses');
    } finally {
      try { removeJobOrganization(org.id); } finally { if (manager) await manager.remove(); }
    }
  });

  test('restricted engineer role keeps existing site-cash permission gate in Indonesian', async ({ page }) => {
    const db = serviceClient('story-12-5-engineer-gate');
    const org = need(
      'organisation',
      await db.from('organizations').insert({ name: `Menu labels gate ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single(),
    );
    let engineer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
    try {
      engineer = await createJobRoleUser(db, org.id, 'engineer');
      ok('pin Indonesian profile', await db.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).eq('id', engineer.id));

      await engineer.signIn(page);
      await page.goto('/');

      const nav = page.getByRole('navigation', { name: 'Navigasi utama' });
      await expect(nav.getByRole('link', { name: 'Permintaan material', exact: true })).toHaveAttribute('href', '/material-requests');
      await expect(nav.getByRole('link', { name: 'Biaya', exact: true })).toHaveAttribute('href', '/expenses');
      await expect(nav.getByRole('link', { name: 'Kas lapangan', exact: true })).toHaveCount(0);
    } finally {
      try { removeJobOrganization(org.id); } finally { if (engineer) await engineer.remove(); }
    }
  });
});
