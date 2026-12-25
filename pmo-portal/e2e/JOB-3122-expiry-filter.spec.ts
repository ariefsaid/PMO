// @e2e-isolation: self-isolated — creates and removes its own person and document, and a disposable HR officer.
import { test, expect } from '@playwright/test';
import { addBuilderFilter, builderChip } from './support/filter-builder';
import { inDays } from './support/jobJourney';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('an HR officer filters expiring documents by subject', async ({ page }) => {
  const db = serviceClient('JOB-3122');
  const run = runId('expiry-filter');
  const hr = await roleJobUser(db, 'hr_officer', runId('expiry-hr'));
  let personId = ''; let typeId = ''; let documentId = '';
  try {
    typeId = need('document type', await db.from('document_types').insert({ org_id: ORG_ID, name: `${run} permit`, applies_to: 'person' }).select('id').single()).id;
    personId = need('person', await db.from('people').insert({ org_id: ORG_ID, code: run, name: `${run} person` }).select('id').single()).id;
    documentId = need('document', await db.from('expiry_documents').insert({ org_id: ORG_ID, subject_kind: 'person', person_id: personId, type_id: typeId, expires_on: inDays(7) }).select('id').single()).id;
    await hr.signIn(page);
    await page.goto('/expiring-documents');
    const person = page.getByRole('row', { name: new RegExp(`${run} person`) });
    await expect(person).toBeVisible({ timeout: 20_000 });
    await addBuilderFilter(page, 'Subject', { option: 'Equipment' });
    await expect(person).toHaveCount(0);
    await expect(page.getByText('No documents match these filters.')).toBeVisible();
    await expect(page).toHaveURL(/kind=equipment/);
    await page.reload();
    await expect(page.getByText('No documents match these filters.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('list-page-count')).toContainText('0 of');
    await builderChip(page, 'Subject').click();
    await page.getByRole('menuitem', { name: 'Remove filter' }).click();
    await expect(person).toBeVisible();
    await person.getByRole('link', { name: `Open the record of ${run} person` }).click();
    await expect(page).toHaveURL(new RegExp(`/equipment/people/${personId}$`));
  } finally {
    if (documentId) ok('document cleanup', await db.from('expiry_documents').delete().eq('id', documentId));
    if (personId) ok('person cleanup', await db.from('people').delete().eq('id', personId));
    if (typeId) ok('type cleanup', await db.from('document_types').delete().eq('id', typeId));
    await hr.cleanup();
  }
});
