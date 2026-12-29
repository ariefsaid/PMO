// @e2e-isolation: self-isolated — disposable organisation, HR officer and 120 people; the organisation is removed in finally.
/**
 * #3851 picture 6: the HR Officer finds one person by name on the site-entry list of 120 people (three pages of 50).
 * The person sits on page 3. The search runs on the server, the person shows alone, their checklist opens, and the
 * search is still in the box and the address after coming back.
 */
import { test, expect } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('JOB-3851 the HR officer finds one person by name on a later page, opens their checklist and returns to the search', async ({ page }) => {
  const db = serviceClient('JOB-3851-people');
  const org = need('org', await db.from('organizations').insert({ name: `Clearance search ${crypto.randomUUID()}`, built_in_roles_enabled: true, module_people_crews: true, clearance_checklist_enabled: true }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    officer = await createJobRoleUser(db, org.id, 'hr_officer');
    const people = need('people', await db.from('people').insert(Array.from({ length: 120 }, (_, i) => ({
      org_id: org.id, code: `P-${String(i).padStart(3, '0')}`, name: i === 110 ? 'Wanderer Findable' : `Journey person ${String(i).padStart(3, '0')}`,
    }))).select('id, code'));
    const target = people.find((person) => person.code === 'P-110');
    if (!target) throw new Error('The fixture person was not returned');

    await officer.signIn(page);
    await page.goto('/clearance');
    await expect(page.getByRole('link', { name: /Journey person 000/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: /Wanderer Findable/ })).toHaveCount(0);

    const box = page.getByRole('searchbox', { name: 'Search people' });
    await box.fill('wanderer');
    await expect(page.getByRole('link', { name: /Wanderer Findable/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: /P-\d{3}/ })).toHaveCount(1);
    await expect(page.getByText('1 of 120 people match')).toBeVisible();

    await page.getByRole('link', { name: /Wanderer Findable/ }).click();
    await expect(page).toHaveURL(new RegExp(`/clearance/${target.id}$`));
    await page.goBack();
    await expect(page).toHaveURL(/q=wanderer/);
    await expect(page.getByRole('searchbox', { name: 'Search people' })).toHaveValue('wanderer');
    await expect(page.getByRole('link', { name: /Wanderer Findable/ })).toBeVisible();
  } finally {
    try { removeJobOrganization(org.id); } finally { if (officer) await officer.remove(); }
  }
});
