import { installJobTap, expectJobEvents } from '../support/jobAnalytics';
// @e2e-isolation: serial — required clearance items affect every person in the organisation; removes its items and owned fixtures in finally.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { userClient } from '../support/stockFixture';

test('AC-HRM-001 HR Officer records a person’s medical clearance and expiry on their record', async ({ page }) => {
  const svc = serviceClient('AC-HRM-001');
  const run = runId('medical');
  const actor = await roleJobUser(svc, 'hr_officer', run);
  const admin = await userClient('admin@acme.test');
  let personId = ''; let typeId = ''; const itemIds: string[] = [];
  try {
    // Admin creates the medical type; HR does not need document-type administration rights.
    typeId = need('medical type', await admin.from('document_types').insert({ name: run, applies_to: 'person', is_medical: true }).select('id').single()).id;
    personId = need('person', await admin.from('people').insert({ code: run, name: run, kind: 'own' }).select('id').single()).id;
    for (const [name, documentType] of [[`${run} papers`, null], [`${run} medical`, typeId], [`${run} induction`, null]] as const) {
      itemIds.push(need('checklist item', await admin.from('clearance_items').insert({ name, is_required: true, document_type_id: documentType }).select('id').single()).id);
    }
    await actor.signIn(page);
    await installJobTap(page);
    await page.goto(`/people/${personId}`);
    await page.getByRole('button', { name: 'Add document', exact: true }).click();
    await expectJobEvents(page, 'CF-HR-2', ['user_job_started']);
    const dialog = page.getByRole('dialog', { name: 'Add document' });
    await dialog.getByLabel('Document type').selectOption(typeId);
    await dialog.getByLabel('Medical status').selectOption('fit');
    await dialog.getByLabel('Expiry date').fill('2028-12-31');
    await dialog.getByRole('button', { name: 'Save document', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectJobEvents(page, 'CF-HR-2', ['user_job_started', 'user_job_done']);
    await expect(page.getByText('Fit', { exact: true })).toBeVisible();
    const stored = need('saved medical record', await svc.from('expiry_documents').select('is_medical,medical_status,expires_on').eq('person_id', personId).single());
    expect(stored).toEqual({ is_medical: true, medical_status: 'fit', expires_on: '2028-12-31' });
    await page.getByRole('link', { name: 'Open checklist', exact: true }).click();
    await page.getByRole('button', { name: `Record ${run} papers`, exact: true }).click();
    const papers = page.getByRole('dialog', { name: `${run} papers` });
    await papers.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(papers).toBeHidden();
    for (const name of ['papers', 'medical']) {
      await expect(page.getByRole('listitem').filter({ hasText: `${run} ${name}` }).getByText('Done', { exact: true })).toBeVisible();
    }
    await expect(page.getByRole('listitem').filter({ hasText: `${run} induction` }).getByText('Not done', { exact: true })).toBeVisible();
  } finally {
    if (personId) { ok('checklist state cleanup', await svc.from('person_clearances').delete().eq('person_id', personId)); ok('documents cleanup', await svc.from('expiry_documents').delete().eq('person_id', personId)); ok('person cleanup', await svc.from('people').delete().eq('id', personId)); }
    if (itemIds.length) ok('checklist items cleanup', await svc.from('clearance_items').delete().in('id', itemIds));
    if (typeId) ok('type cleanup', await svc.from('document_types').delete().eq('id', typeId).eq('org_id', ORG_ID));
    await actor.cleanup();
  }
});

test('#3856 an Admin links the medical document type, then the HR Officer clears one person and enters the medical date once, on the checklist', async ({ page, browser }) => {
  const svc = serviceClient('3856-clear-once');
  const run = runId('clearonce');
  const actor = await roleJobUser(svc, 'hr_officer', run);
  const admin = await userClient('admin@acme.test');
  let personId = ''; let typeId = '';
  try {
    typeId = need('medical type', await admin.from('document_types').insert({ name: `${run} check`, applies_to: 'person', is_medical: true }).select('id').single()).id;
    personId = need('person', await admin.from('people').insert({ code: run, name: `${run} person`, kind: 'own' }).select('id').single()).id;
    for (const name of [`${run} induction`, `${run} toolbox`]) {
      need('checklist item', await admin.from('clearance_items').insert({ name, is_required: true }).select('id').single());
    }
    // The Admin adds the medical item in the checklist setup and links it to the medical type there.
    const adminContext = await browser.newContext();
    try {
      const setup = await adminContext.newPage();
      await pinEnglishLocale(setup);
      await signIn(setup, 'admin@acme.test', { goto: '/administration/site-clearance' });
      await setup.getByLabel('Item name').last().fill(`${run} medical`);
      await setup.getByRole('button', { name: 'Add item' }).click();
      await setup.getByLabel('Takes its dates from this document').last().selectOption({ label: `${run} check` });
      await setup.getByRole('button', { name: 'Save changes' }).click();
      await expect(setup.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    } finally {
      await adminContext.close();
    }
    const linked = need('linked item', await svc.from('clearance_items').select('document_type_id,is_required').eq('org_id', ORG_ID).eq('name', `${run} medical`).single());
    expect(linked).toEqual({ document_type_id: typeId, is_required: true });

    await actor.signIn(page);
    // An old saved link still lands on the person, now under People.
    await page.goto(`/equipment/people/${personId}`);
    await page.waitForURL((url) => url.pathname === `/people/${personId}`);
    await page.getByRole('link', { name: 'Open checklist', exact: true }).click();
    await expect(page.getByText('Not cleared', { exact: true })).toBeVisible();

    // The open items in one go, from the box that shows its words.
    await page.getByText('Select all open items', { exact: true }).click();
    await page.getByRole('button', { name: 'Record 2 selected' }).click();
    const bulk = page.getByRole('dialog');
    await bulk.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(bulk).toHaveCount(0);

    // The medical date once, without leaving the checklist.
    await page.getByRole('button', { name: `Add the document ${run} check` }).click();
    const dialog = page.getByRole('dialog', { name: 'Add document' });
    await dialog.getByLabel('Medical status').selectOption('fit');
    await dialog.getByLabel('Expiry date').fill('2028-12-31');
    await dialog.getByRole('button', { name: 'Save document', exact: true }).click();
    await expect(dialog).toBeHidden();
    const medical = page.getByRole('listitem').filter({ hasText: `${run} medical` });
    await expect(medical.getByText('Done', { exact: true })).toBeVisible();
    await expect(medical.getByText(/Expires 31 Dec 2028/)).toBeVisible();
    await expect(page.getByText('Cleared', { exact: true })).toBeVisible();
    await expect(page.getByText('Fit', { exact: true })).toHaveCount(0);

    // The same date shows on the person's own documents.
    await medical.getByRole('link', { name: `Open the document ${run} check` }).click();
    await expect(page.getByRole('row').filter({ hasText: `${run} check` }).getByText('31 Dec 2028')).toBeVisible();
    const stored = need('one medical record', await svc.from('expiry_documents').select('expires_on').eq('person_id', personId));
    expect(stored).toEqual([{ expires_on: '2028-12-31' }]);
  } finally {
    if (personId) { ok('checklist state cleanup', await svc.from('person_clearances').delete().eq('person_id', personId)); ok('documents cleanup', await svc.from('expiry_documents').delete().eq('person_id', personId)); ok('person cleanup', await svc.from('people').delete().eq('id', personId)); }
    ok('checklist items cleanup', await svc.from('clearance_items').delete().eq('org_id', ORG_ID).like('name', `${run}%`));
    if (typeId) ok('type cleanup', await svc.from('document_types').delete().eq('id', typeId).eq('org_id', ORG_ID));
    await actor.cleanup();
  }
});
