// @e2e-isolation: self-isolated — owns its organisation, HR officer, people and documents.
import { expect, test } from '@playwright/test';
import { addBuilderFilter } from './support/filter-builder';
import { inDays } from './support/jobJourney';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('an HR officer filters, pages and opens an expiring document subject', async ({ page }) => {
  const db = serviceClient('expiry-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Expiry pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    officer = await createJobRoleUser(db, org.id, 'hr_officer');
    const type = need('document type', await db.from('document_types').insert({ org_id: org.id, name: 'Journey permit', applies_to: 'person' }).select('id').single());
    const people = need('people', await db.from('people').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, code: `P-${String(i).padStart(2, '0')}`, name: `Journey person ${String(i).padStart(2, '0')}`,
    }))).select('id,code'));
    const byCode = new Map(people.map((person) => [person.code, person.id]));
    const first = byCode.get('P-00');
    if (!first || byCode.size !== 51) throw new Error('The fixture people were not returned');
    need('documents', await db.from('expiry_documents').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, subject_kind: 'person', person_id: byCode.get(`P-${String(i).padStart(2, '0')}`), type_id: type.id, expires_on: inDays(i - 51),
    }))).select('id'));
    await officer.signIn(page);
    await page.goto('/expiring-documents');
    await addBuilderFilter(page, 'Subject', { option: 'Person' });
    await expect(page.getByRole('link', { name: 'Open the record of Journey person 00' })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('link', { name: 'Open the record of Journey person 50' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('link', { name: 'Open the record of Journey person 00' }).click();
    await expect(page).toHaveURL(new RegExp(`/equipment/people/${first}$`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (officer) await officer.remove(); }
  }
});
