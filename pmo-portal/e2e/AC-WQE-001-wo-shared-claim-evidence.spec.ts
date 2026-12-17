// @e2e-isolation: self-isolated — owns an inspector, client, work order, documents and claims.
import { expect, test, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { signIn, pickComboboxOption, exactly } from './helpers';
import { pickClaimScope } from './support/billingClaimPicker';
import { siteRole } from './support/siteRoleJourney';
import { createBillingFixture, cleanupBilling, type BillingFixture } from './support/billingFixture';
import { ORG_ID, inDays, need } from './support/jobJourney';
import { openRowUpdate, openWorkOrderArea } from './support/workOrderArea';
import { openContractWork } from './support/contractWork';

test.setTimeout(90_000); // the four journeys share a box with other runs; each step has its own wait, so the test budget must hold them
// The journey is four tests so each stays well inside its time budget: the admin marks the step, the inspector files
// the document once, then the billing officer's first and later claims reuse it. Each test starts from the rows the
// one before it leaves, set up directly.
const must = need('AC-WQE-001');

async function qualityStep(db: SupabaseClient, fixture: BillingFixture, marked: boolean): Promise<string> {
  return must('quality step', await db.from('work_order_billing_steps').insert({
    org_id: ORG_ID, work_order_id: fixture.workOrderId, project_id: fixture.projectId,
    position: 1, name: 'Quality evidence', owner_role_key: 'quality_inspector', started_on: inDays(0), claim_evidence_enabled: marked,
  }).select('id').single()).id;
}

async function fileDocument(db: SupabaseClient, fixture: BillingFixture, step: string, inspectorId: string): Promise<void> {
  must('filed document', await db.from('work_order_billing_step_documents').insert({
    org_id: ORG_ID, step_id: step, work_order_id: fixture.workOrderId, position: 1, name: fixture.documentTitle, required: false,
    document_id: fixture.documentId, attached_by: inspectorId, attached_at: new Date().toISOString(),
  }).select('id').single());
}

async function cleanup(db: SupabaseClient, fixture: BillingFixture): Promise<void> {
  await db.from('work_order_billing_step_documents').delete().eq('work_order_id', fixture.workOrderId);
  await db.from('work_order_billing_steps').delete().eq('work_order_id', fixture.workOrderId);
  await cleanupBilling(db, fixture);
}

// The billing officer makes a claim without attaching the document again, and the claim can raise its invoice.
async function claimReusesTheDocument(page: Page, fixture: BillingFixture, quantity: string, amount: string): Promise<void> {
  await page.getByRole('button', { name: 'New claim' }).click();
  const form = page.getByRole('dialog');
  await pickClaimScope(form, page, fixture);
  await form.getByLabel(/SURVEY/).fill(quantity);
  await form.getByRole('button', { name: 'Create claim' }).click();
  const evidence = page.getByRole('dialog', { name: 'Attach billing evidence' });
  await expect(evidence).toBeVisible();
  await evidence.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(evidence).toBeHidden();
  const row = page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: amount });
  await row.getByRole('button', { name: /^Open Progress claim/ }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('button', { name: `Preview ${fixture.documentTitle}` })).toBeVisible();
  const raise = drawer.getByRole('button', { name: 'Raise invoice' });
  await expect(raise).toBeEnabled();
  await raise.click();
  const confirm = page.getByRole('dialog', { name: "Create this claim's invoice?" });
  await expect(confirm.getByRole('button', { name: 'Create invoice' })).toBeEnabled();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
}

test('AC-WQE-001 an admin marks a work-order step whose documents count as claim evidence', async ({ page }) => {
  const inspector = await siteRole('quality_inspector');
  const db = inspector.db;
  const fixture = await createBillingFixture(db, `WQE-${crypto.randomUUID()}`);
  try {
    const step = await qualityStep(db, fixture, false);
    await signIn(page, 'admin@acme.test');
    await page.goto(`/work-orders/${fixture.workOrderId}`);
    await openWorkOrderArea(page, 'billing');
    const stepRow = page.getByTestId('wo-billing-step').filter({ hasText: 'Quality evidence' });
    await expect(stepRow).toBeVisible({ timeout: 30_000 });
    const evidenceMark = (await openRowUpdate(page, 'Quality evidence')).getByRole('checkbox', { name: 'Documents here count as claim evidence' });
    await evidenceMark.click();
    await expect(evidenceMark).toBeChecked();
    await expect.poll(async () => must('marked step', await db.from('work_order_billing_steps').select('claim_evidence_enabled').eq('id', step).single()).claim_evidence_enabled).toBe(true);
  } finally {
    await cleanup(db, fixture);
    await inspector.cleanup();
  }
});

test('AC-WQE-001 the inspector files a quality document once on the step marked as claim evidence', async ({ page }) => {
  const inspector = await siteRole('quality_inspector');
  const db = inspector.db;
  const fixture = await createBillingFixture(db, `WQE-${crypto.randomUUID()}`);
  try {
    // What the admin's test leaves behind: the step marked as claim evidence.
    const step = await qualityStep(db, fixture, true);
    await inspector.login(page);
    await page.goto(`/work-orders/${fixture.workOrderId}`);
    await openWorkOrderArea(page, 'billing');
    const quality = page.getByTestId('wo-billing-step').filter({ hasText: 'Quality evidence' });
    await expect(quality).toBeVisible({ timeout: 30_000 });
    const qualityUpdate = await openRowUpdate(page, 'Quality evidence');
    await pickComboboxOption(qualityUpdate, page, /^Additional document$/, exactly(fixture.documentTitle));
    await qualityUpdate.getByRole('button', { name: 'Attach additional document' }).click();
    await expect(qualityUpdate.getByRole('link', { name: fixture.documentTitle })).toBeVisible();

    const filed = must('work-order evidence', await db.from('work_order_billing_step_documents').select('document_id').eq('step_id', step).single());
    expect(filed.document_id).toBe(fixture.documentId);
  } finally {
    await cleanup(db, fixture);
    await inspector.cleanup();
  }
});

test('AC-WQE-001 a quality document filed once makes a new claim invoice-eligible', async ({ page }) => {
  const inspector = await siteRole('quality_inspector');
  const billingOfficer = await siteRole('billing_officer', 'Finance');
  const db = inspector.db;
  const fixture = await createBillingFixture(db, `WQE-${crypto.randomUUID()}`);
  try {
    // What the inspector's test leaves behind: a marked step with the document already filed on it.
    const step = await qualityStep(db, fixture, true);
    await fileDocument(db, fixture, step, inspector.id);
    await billingOfficer.login(page);
    await openContractWork(page, `/projects/${fixture.projectId}/contract`);
    await claimReusesTheDocument(page, fixture, '2', '100,000');

    const claims = must('claims', await db.from('progress_claims').select('id').eq('work_order_id', fixture.workOrderId));
    expect(claims).toHaveLength(1);
    const evidence = must('claim evidence', await db.from('progress_claim_evidence').select('document_id').eq('claim_id', claims[0].id));
    expect(evidence.map((row) => row.document_id)).toEqual([fixture.documentId]);
  } finally {
    await cleanup(db, fixture);
    await inspector.cleanup();
    await billingOfficer.cleanup();
  }
});

test('AC-WQE-001 a later claim reuses the same filed document without filing it again', async ({ page }) => {
  const inspector = await siteRole('quality_inspector');
  const billingOfficer = await siteRole('billing_officer', 'Finance');
  const db = inspector.db;
  const fixture = await createBillingFixture(db, `WQE-${crypto.randomUUID()}`);
  try {
    // What the first claim leaves behind: the filed document, and an earlier claim that already carries it as evidence.
    const step = await qualityStep(db, fixture, true);
    await fileDocument(db, fixture, step, inspector.id);
    const earlier = must('earlier claim', await db.from('progress_claims').insert({
      org_id: ORG_ID, project_id: fixture.projectId, work_order_id: fixture.workOrderId, kind: 'progress', currency: 'IDR',
      gross_amount: 100_000, created_by: billingOfficer.id,
    }).select('id').single()).id;
    must('earlier evidence', await db.from('progress_claim_evidence').insert({
      org_id: ORG_ID, claim_id: earlier, document_id: fixture.documentId, document_status: 'Approved', document_revision: 'A', attached_by: inspector.id,
    }).select('claim_id'));

    await billingOfficer.login(page);
    await openContractWork(page, `/projects/${fixture.projectId}/contract`);
    await claimReusesTheDocument(page, fixture, '3', '150,000');

    const claimRows = must('claims', await db.from('progress_claims').select('id').eq('work_order_id', fixture.workOrderId));
    expect(claimRows).toHaveLength(2);
    const evidence = must('claim evidence', await db.from('progress_claim_evidence').select('claim_id,document_id').in('claim_id', claimRows.map((row) => row.id)));
    expect(evidence).toHaveLength(2);
    expect(evidence.every((row) => row.document_id === fixture.documentId)).toBe(true);
    const filed = must('work-order evidence', await db.from('work_order_billing_step_documents').select('document_id').eq('step_id', step).single());
    expect(filed.document_id).toBe(fixture.documentId);
  } finally {
    await cleanup(db, fixture);
    await inspector.cleanup();
    await billingOfficer.cleanup();
  }
});
