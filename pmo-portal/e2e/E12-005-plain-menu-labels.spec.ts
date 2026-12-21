// @e2e-isolation: self-isolated — creates its own disposable organisation, Project Manager, Engineer and org_terminology rows, then deletes them in finally.
import { expect, test, type Locator } from '@playwright/test';
import { need, ok, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

/**
 * Story 12.5 (epic-ux-names-wording) — plain Indonesian menu labels, active navigation, English
 * parity, restricted roles and org_terminology resolution (E12-REQ-15, E12-REQ-16, INV-1).
 *
 * Uses isolated disposable organisations and disposable Project Manager / Engineer users (the local
 * equivalent of `pm@mp-pmo.test` and the restricted role) so shipped defaults, real navigation,
 * active menu state and `org_terminology` precedence are verified end to end without touching any
 * shared seed row:
 * - Shipped Indonesian defaults: `/material-requests` reads "Permintaan material", `/imprest`
 *   preserves site-cash meaning as "Kas lapangan", and `/expenses` reads "Biaya" with distinct
 *   employee advance controls ("Uang muka karyawan" / "Ajukan uang muka karyawan") and its
 *   alternate advances view.
 * - English parity: the same approved destinations read "Material requests", "Site cash" and
 *   "Expenses" with "Advances" / "Request advance" still distinct on `/expenses`.
 * - Restricted Engineer role keeps `/imprest` hidden while its approved destinations remain open.
 * - Organisation overrides: inserting `org_terminology` rows for `materialRequest` and `imprest`
 *   in a disposable organisation rewrites their menu labels and keeps active navigation and hrefs
 *   on `/material-requests` and `/imprest` while leaving `/expenses` unchanged; clearing restores
 *   the plain defaults.
 * - Terminology editor remedy: a real Admin saves custom `materialRequest` and `imprest` terms in
 *   both languages plus an unrelated override through `/administration/terminology`, the Project
 *   Manager sees the chosen terms with their destinations and separate employee advances, and the
 *   Admin resets only those two terms through Reset and Save changes while the unrelated override
 *   stays and the Indonesian defaults return.
 */

type MenuLabels = { material: string; siteCash: string; expenses: string };

const APPROVED: Record<'id' | 'en', MenuLabels> = {
  id: { material: 'Permintaan material', siteCash: 'Kas lapangan', expenses: 'Biaya' },
  en: { material: 'Material requests', siteCash: 'Site cash', expenses: 'Expenses' },
};

async function expectApprovedMenuLinks(nav: Locator, labels: MenuLabels) {
  const material = nav.getByRole('link', { name: labels.material, exact: true });
  const siteCash = nav.getByRole('link', { name: labels.siteCash, exact: true });
  const expenses = nav.getByRole('link', { name: labels.expenses, exact: true });
  await expect(material).toHaveAttribute('href', '/material-requests');
  await expect(siteCash).toHaveAttribute('href', '/imprest');
  await expect(expenses).toHaveAttribute('href', '/expenses');
  await expect(nav.getByRole('link', { name: /^MRO$/ })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: /^CA \(cash advance\)$/ })).toHaveCount(0);
  return { material, siteCash, expenses };
}

test.describe('story 12.5 — plain menu labels, active navigation and terminology overrides', () => {
  test('project manager reads shipped Indonesian menu defaults, distinct employee advance destination, active navigation, and org_terminology override resolution', async ({ page }) => {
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
      const { material: materialLink, siteCash: siteCashLink, expenses: expensesLink } = await expectApprovedMenuLinks(nav, APPROVED.id);

      // Site cash route preserves site cash meaning and marks only its menu item active.
      await siteCashLink.click();
      await expect(page).toHaveURL(/\/imprest$/);
      await expect(siteCashLink).toHaveAttribute('aria-current', 'page');
      await expect(materialLink).not.toHaveAttribute('aria-current', 'page');
      await expect(expensesLink).not.toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Kas lapangan', level: 1 })).toBeVisible();

      // Expenses route holds the distinct employee cash advance destination and labels, including the alternate advances view.
      await expensesLink.click();
      await expect(page).toHaveURL(/\/expenses$/);
      await expect(expensesLink).toHaveAttribute('aria-current', 'page');
      await expect(siteCashLink).not.toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Biaya', level: 1 })).toBeVisible();
      const advancesTab = page.getByRole('tab', { name: 'Uang muka karyawan', exact: true });
      await expect(advancesTab).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ajukan uang muka karyawan', exact: true })).toBeVisible();
      await advancesTab.click();
      await expect(page).toHaveURL(/\/expenses\?kind=advance$/);
      await expect(expensesLink).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Biaya', level: 1 })).toBeVisible();

      // Material requests route opens to Permintaan material with its menu item active.
      await materialLink.click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(materialLink).toHaveAttribute('aria-current', 'page');
      await expect(siteCashLink).not.toHaveAttribute('aria-current', 'page');
      await expect(expensesLink).not.toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Permintaan material', level: 1 })).toBeVisible();

      // 2. Organisation overrides in org_terminology rewrite materialRequest and imprest only.
      ok('insert org terminology overrides', await db.from('org_terminology').insert([
        { org_id: org.id, term_key: 'materialRequest', locale: 'id', singular: 'MRO', plural: 'MRO' },
        { org_id: org.id, term_key: 'imprest', locale: 'id', singular: 'CA (cash advance)', plural: 'CA (cash advance)' },
      ]));
      await page.goto('/');
      const overriddenMaterial = nav.getByRole('link', { name: 'MRO', exact: true });
      const overriddenSiteCash = nav.getByRole('link', { name: 'CA (cash advance)', exact: true });
      await expect(overriddenMaterial).toHaveAttribute('href', '/material-requests');
      await expect(overriddenSiteCash).toHaveAttribute('href', '/imprest');
      await expect(nav.getByRole('link', { name: 'Biaya', exact: true })).toHaveAttribute('href', '/expenses');

      // Active override labels still navigate to their approved destinations without swapping links.
      await overriddenMaterial.click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(overriddenMaterial).toHaveAttribute('aria-current', 'page');
      await expect(overriddenSiteCash).not.toHaveAttribute('aria-current', 'page');
      await overriddenSiteCash.click();
      await expect(page).toHaveURL(/\/imprest$/);
      await expect(overriddenSiteCash).toHaveAttribute('aria-current', 'page');
      await expect(overriddenMaterial).not.toHaveAttribute('aria-current', 'page');

      // 3. Removing the org_terminology rows restores the plain Indonesian defaults.
      ok('clear org terminology overrides', await db.from('org_terminology').delete().eq('org_id', org.id));
      await page.goto('/');
      await expectApprovedMenuLinks(nav, APPROVED.id);
    } finally {
      try { removeJobOrganization(org.id); } finally { if (manager) await manager.remove(); }
    }
  });

  test('project manager reads English menu labels and navigates the approved destinations', async ({ page }) => {
    const db = serviceClient('story-12-5-menu-labels-en');
    const org = need(
      'organisation',
      await db.from('organizations').insert({ name: `Menu labels EN ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single(),
    );
    let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
    try {
      manager = await createJobRoleUser(db, org.id, 'project_manager');
      ok('pin English profile', await db.from('profiles').update({ locale: 'en', number_locale: 'en-US' }).eq('id', manager.id));

      await manager.signIn(page);
      await page.goto('/');

      const nav = page.getByRole('navigation', { name: 'Primary navigation' });
      const { material, siteCash, expenses } = await expectApprovedMenuLinks(nav, APPROVED.en);

      await siteCash.click();
      await expect(page).toHaveURL(/\/imprest$/);
      await expect(siteCash).toHaveAttribute('aria-current', 'page');
      await expect(material).not.toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Site cash', level: 1 })).toBeVisible();

      await expenses.click();
      await expect(page).toHaveURL(/\/expenses$/);
      await expect(expenses).toHaveAttribute('aria-current', 'page');
      await expect(siteCash).not.toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Expenses', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Advances', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Request advance', exact: true })).toBeVisible();

      await material.click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(material).toHaveAttribute('aria-current', 'page');
      await expect(expenses).not.toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: 'Material requests', level: 1 })).toBeVisible();
    } finally {
      try { removeJobOrganization(org.id); } finally { if (manager) await manager.remove(); }
    }
  });

  test('admin saves custom materialRequest and imprest terms in both languages through the terminology editor, PM sees them, and resetting restores plain Indonesian defaults while keeping another override', async ({ page }) => {
    // Five sign-ins and two page walks: measured on the test box at about 28 s before the last step with four workers.
    test.slow();
    const db = serviceClient('story-12-5-terminology-editor');
    const org = need(
      'organisation',
      await db.from('organizations').insert({ name: `Menu terminology ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single(),
    );
    const t0 = Date.now();
    const mark = (l: string) => process.stderr.write(`[MP125-timing] ${l} +${Date.now() - t0}ms\n`);
    let admin: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
    let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
    const fillTerm = async (key: string, en: [string, string], id?: [string, string]) => {
      const enRow = page.getByTestId(`term-row-${key}-en`);
      await enRow.getByLabel('Singular').fill(en[0]);
      await enRow.getByLabel('Plural').fill(en[1]);
      if (!id) return;
      const idRow = page.getByTestId(`term-row-${key}-id`);
      await idRow.getByLabel('Singular').fill(id[0]);
      await idRow.getByLabel('Plural').fill(id[1]);
    };
    const saveChanges = async () => {
      await page.getByRole('button', { name: 'Save changes', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0);
      await expect(page.getByText('Changes saved').first()).toBeVisible();
    };
    try {
      admin = await createJobRoleUser(db, org.id, 'administrator');
      manager = await createJobRoleUser(db, org.id, 'project_manager');
      ok('pin Indonesian manager profile', await db.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).eq('id', manager.id));

      mark('1');
      // 1. Real Admin saves materialRequest and imprest in English and Indonesian, plus an unrelated workOrder override.
      await admin.signIn(page);
      mark('1 signed in');
      await page.goto('/administration/terminology');
      await expect(page.getByTestId('term-card-materialRequest')).toBeVisible();
      mark('1 editor visible');
      await fillTerm('materialRequest', ['Material order', 'Material orders'], ['Pesanan material', 'Pesanan material']);
      await fillTerm('imprest', ['Field float', 'Field floats'], ['Dana lapangan', 'Dana lapangan']);
      await fillTerm('workOrder', ['Job card', 'Job cards']);
      mark('1 filled');
      await saveChanges();
      mark('1 saved');
      expect(need('saved terminology', await db.from('org_terminology').select('term_key, locale, singular, plural').eq('org_id', org.id))).toEqual(expect.arrayContaining([
        { term_key: 'materialRequest', locale: 'en', singular: 'Material order', plural: 'Material orders' },
        { term_key: 'materialRequest', locale: 'id', singular: 'Pesanan material', plural: 'Pesanan material' },
        { term_key: 'imprest', locale: 'en', singular: 'Field float', plural: 'Field floats' },
        { term_key: 'imprest', locale: 'id', singular: 'Dana lapangan', plural: 'Dana lapangan' },
        { term_key: 'workOrder', locale: 'en', singular: 'Job card', plural: 'Job cards' },
      ]));

      mark('2');
      // 2. The Project Manager sees the chosen Indonesian labels with their real destinations; employee advances stay separate from site cash.
      await manager.signIn(page);
      mark('2 pm signed in');
      await page.goto('/');
      const nav = page.getByRole('navigation', { name: 'Navigasi utama' });
      const customMaterial = nav.getByRole('link', { name: 'Pesanan material', exact: true });
      const customSiteCash = nav.getByRole('link', { name: 'Dana lapangan', exact: true });
      const expenses = nav.getByRole('link', { name: 'Biaya', exact: true });
      await expect(customMaterial).toHaveAttribute('href', '/material-requests');
      await expect(customSiteCash).toHaveAttribute('href', '/imprest');
      await expect(expenses).toHaveAttribute('href', '/expenses');
      await customMaterial.click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(page.getByRole('heading', { name: 'Pesanan material', level: 1 })).toBeVisible();
      await customSiteCash.click();
      await expect(page).toHaveURL(/\/imprest$/);
      await expect(page.getByRole('heading', { name: 'Dana lapangan', level: 1 })).toBeVisible();
      await expenses.click();
      await expect(page).toHaveURL(/\/expenses$/);
      await expect(page.getByRole('heading', { name: 'Biaya', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Uang muka karyawan', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ajukan uang muka karyawan', exact: true })).toBeVisible();

      mark('3');
      // 3. English overrides saved through the same editor also reach the menu with their destinations.
      // The shipped "Material requests" wording is plural, so the English link uses the plural override;
      // "Site cash" maps to the singular/same form and shows "Field float".
      ok('pin English manager profile', await db.from('profiles').update({ locale: 'en', number_locale: 'en-US' }).eq('id', manager.id));
      await page.goto('/');
      const enNav = page.getByRole('navigation', { name: 'Primary navigation' });
      await expect(enNav.getByRole('link', { name: 'Material orders', exact: true })).toHaveAttribute('href', '/material-requests');
      await expect(enNav.getByRole('link', { name: 'Material order', exact: true })).toHaveCount(0);
      await expect(enNav.getByRole('link', { name: 'Field float', exact: true })).toHaveAttribute('href', '/imprest');
      await expect(enNav.getByRole('link', { name: 'Expenses', exact: true })).toHaveAttribute('href', '/expenses');

      mark('4');
      // 4. Admin resets only materialRequest and imprest through the real Reset and Save changes controls.
      ok('pin Indonesian manager profile again', await db.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).eq('id', manager.id));
      await admin.signIn(page);
      await page.goto('/administration/terminology');
      const materialCard = page.getByTestId('term-card-materialRequest');
      await expect(materialCard).toBeVisible();
      await materialCard.getByRole('button', { name: 'Reset' }).click();
      await page.getByTestId('term-card-imprest').getByRole('button', { name: 'Reset' }).click();
      await saveChanges();
      expect(need('retained terminology', await db.from('org_terminology').select('term_key, locale, singular, plural').eq('org_id', org.id))).toEqual([
        { term_key: 'workOrder', locale: 'en', singular: 'Job card', plural: 'Job cards' },
      ]);
      await expect(page.getByTestId('term-row-workOrder-en').getByLabel('Singular')).toHaveValue('Job card');
      await expect(materialCard.getByRole('button', { name: 'Reset' })).toBeDisabled();

      mark('5');
      // 5. The Project Manager reads the original Indonesian defaults again, with employee advances still separate.
      await manager.signIn(page);
      await page.goto('/');
      const restoredNav = page.getByRole('navigation', { name: 'Navigasi utama' });
      const { material, siteCash, expenses: restoredExpenses } = await expectApprovedMenuLinks(restoredNav, APPROVED.id);
      await siteCash.click();
      await expect(page).toHaveURL(/\/imprest$/);
      await expect(page.getByRole('heading', { name: 'Kas lapangan', level: 1 })).toBeVisible();
      await restoredExpenses.click();
      await expect(page).toHaveURL(/\/expenses$/);
      await expect(page.getByRole('tab', { name: 'Uang muka karyawan', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ajukan uang muka karyawan', exact: true })).toBeVisible();
      await material.click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(page.getByRole('heading', { name: 'Permintaan material', level: 1 })).toBeVisible();
      mark('done');
    } finally {
      try { removeJobOrganization(org.id); } finally {
        if (manager) await manager.remove();
        if (admin) await admin.remove();
      }
    }
  });

  test('restricted engineer role keeps existing site-cash permission gate while its approved destinations stay usable in both locales', async ({ page }) => {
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
      await expect(nav.getByRole('link', { name: /^MRO$/ })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: /^CA \(cash advance\)$/ })).toHaveCount(0);

      // Approved employee-advance destination remains open with its existing create action.
      await nav.getByRole('link', { name: 'Biaya', exact: true }).click();
      await expect(page).toHaveURL(/\/expenses$/);
      await expect(page.getByRole('heading', { name: 'Biaya', level: 1 })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Uang muka karyawan', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ajukan uang muka karyawan', exact: true })).toBeVisible();

      await nav.getByRole('link', { name: 'Permintaan material', exact: true }).click();
      await expect(page).toHaveURL(/\/material-requests$/);
      await expect(page.getByRole('heading', { name: 'Permintaan material', level: 1 })).toBeVisible();

      // English parity keeps the same restricted menu gate.
      ok('pin English profile', await db.from('profiles').update({ locale: 'en', number_locale: 'en-US' }).eq('id', engineer.id));
      await page.reload();
      const enNav = page.getByRole('navigation', { name: 'Primary navigation' });
      await expect(page.getByRole('heading', { name: 'Material requests', level: 1 })).toBeVisible();
      await expect(enNav.getByRole('link', { name: 'Material requests', exact: true })).toHaveAttribute('href', '/material-requests');
      await expect(enNav.getByRole('link', { name: 'Expenses', exact: true })).toHaveAttribute('href', '/expenses');
      await expect(enNav.getByRole('link', { name: 'Site cash', exact: true })).toHaveCount(0);
    } finally {
      try { removeJobOrganization(org.id); } finally { if (engineer) await engineer.remove(); }
    }
  });
});
