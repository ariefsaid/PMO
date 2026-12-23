// @e2e-isolation: self-isolated — owns its organisation, HR officer and 51 people.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('an HR officer pages clearance and opens a person', async ({ page }) => {
  const db = serviceClient('clearance-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Clearance pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true, module_people_crews: true, clearance_checklist_enabled: true }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    officer = await createJobRoleUser(db, org.id, 'hr_officer');
    const people = need('people', await db.from('people').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, code: `P-${String(i).padStart(2, '0')}`, name: `Journey person ${String(i).padStart(2, '0')}`,
    }))).select('id,code'));
    const first = people.find((person) => person.code === 'P-00');
    if (!first) throw new Error('The first fixture person was not returned');
    await officer.signIn(page);
    await page.goto('/clearance');
    await expect(page.getByRole('link', { name: /Journey person 00/ })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('link', { name: /Journey person 50/ })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('link', { name: /Journey person 00/ }).click();
    await expect(page).toHaveURL(new RegExp(`/clearance/${first.id}$`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (officer) await officer.remove(); }
  }
});
