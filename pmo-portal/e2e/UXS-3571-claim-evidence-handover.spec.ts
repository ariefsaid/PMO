// @e2e-isolation: self-isolated — creates unique quality, finance and viewer profiles, work order, step, approved document and open claim; deletes every row it owns.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { exactly, pickComboboxOption } from './helpers';
import { siteRole } from './support/siteRoleJourney';
import { createBillingFixture, cleanupBilling, type BillingFixture } from './support/billingFixture';
import { inDays, need, ORG_ID } from './support/jobJourney';
import { openRowUpdate, openListedWorkOrder, openWorkOrderArea } from './support/workOrderArea';
import { revealDeferredSlots } from './support/contractWork';

const fixtures = JSON.parse(readFileSync(new URL('./UXS-3571-role-handover-fixtures.json', import.meta.url), 'utf8')) as {
  journeys: { claimEvidence: { goal: string; sender: string; recipient: string; rejectedViewer: string } };
};
const scenario = fixtures.journeys.claimEvidence;

test.setTimeout(150_000);

test('UXS-3571 the quality inspector attaches evidence to the step and Finance sees it on the open claim', async ({ page }) => {
  const quality = await siteRole(scenario.sender);
  const finance = await siteRole(scenario.recipient, 'Finance');
  const viewer = await siteRole(scenario.rejectedViewer);
  const db = quality.db;
  const must = need('UXS-3571 claim evidence');
  let fixture: BillingFixture | undefined;
  let failure: unknown;

  try {
    const actors = must('UXS-3571 claim actors', await db.from('profiles').select('id,role,built_in_role').in('id', [quality.id, finance.id, viewer.id]));
    const roleById = new Map(actors.map(({ id, built_in_role }) => [id, built_in_role]));
    expect(roleById.get(quality.id)).toBe(scenario.sender);
    expect(roleById.get(finance.id)).toBe(scenario.recipient);
    expect(roleById.get(viewer.id)).toBe(scenario.rejectedViewer);
    fixture = await createBillingFixture(db, `UXS-3571-${crypto.randomUUID()}`);
    const stepId = must('UXS-3571 quality step', await db.from('work_order_billing_steps').insert({
      org_id: ORG_ID, work_order_id: fixture.workOrderId, project_id: fixture.projectId,
      position: 1, name: `${fixture.documentTitle} quality check`, owner_role_key: scenario.sender, started_on: inDays(0), claim_evidence_enabled: true,
    }).select('id').single()).id;
    const claim = must('UXS-3571 open claim', await db.from('progress_claims').insert({
      org_id: ORG_ID, project_id: fixture.projectId, work_order_id: fixture.workOrderId,
      kind: 'progress', currency: 'IDR', gross_amount: 875_321, created_by: finance.id,
    }).select('id').single());
    const claimId = claim.id;

    // The Quality Inspector opens the Work order menu and attaches the approved report to their owned step.
    await quality.login(page);
    await page.getByRole('link', { name: 'Work order', exact: true }).click();
    await openListedWorkOrder(page, fixture.workOrderNumber, new RegExp(`^Open ${fixture.workOrderNumber}`), fixture.workOrderId);
    await openWorkOrderArea(page, 'billing');
    const stepName = `${fixture.documentTitle} quality check`;
    await expect(page.getByTestId('wo-billing-step').filter({ hasText: stepName })).toBeVisible({ timeout: 25_000 });
    const update = await openRowUpdate(page, stepName);
    await pickComboboxOption(update, page, /^Additional document/, exactly(fixture.documentTitle));
    await update.getByRole('button', { name: 'Attach additional document' }).click();
    await expect(update.getByRole('link', { name: fixture.documentTitle })).toBeVisible();
    const stepDocument = must('UXS-3571 attached work-order document', await db.from('work_order_billing_step_documents').select('document_id,attached_by').eq('step_id', stepId).single());
    expect(stepDocument.document_id).toBe(fixture.documentId);
    expect(stepDocument.attached_by).toBe(quality.id);
    const claimEvidence = must('UXS-3571 claim evidence recipient row', await db.from('progress_claim_evidence').select('document_id,attached_by').eq('claim_id', claimId).single());
    expect(claimEvidence.document_id).toBe(fixture.documentId);
    expect(claimEvidence.attached_by).toBe(quality.id);

    // A base Engineer can read a billing step but cannot attach claim evidence to it.
    await viewer.login(page);
    await page.getByRole('link', { name: 'Work order', exact: true }).click();
    await openListedWorkOrder(page, fixture.workOrderNumber, new RegExp(`^Open ${fixture.workOrderNumber}`), fixture.workOrderId);
    await openWorkOrderArea(page, 'billing');
    await expect(page.getByTestId('wo-billing-step').filter({ hasText: stepName })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole('button', { name: `Update ${stepName}`, exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Attach additional document', exact: true })).toHaveCount(0);

    // Finance follows its own Projects menu to the project and first sees the shared evidence from the claim row.
    await finance.login(page);
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await page.getByTestId('projects-table-container').getByRole('link', { name: fixture.documentTitle.replace(' survey report', ''), exact: true }).click();
    await page.getByRole('tab', { name: 'Contract', exact: true }).click();
    // The Overview panel stays on screen until the Contract panel is ready, and it has deferred blocks of its own.
    await expect(page.getByRole('tabpanel', { name: 'Contract', exact: true })).toBeVisible();
    await revealDeferredSlots(page);
    const claimRow = page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: '875,321' });
    await claimRow.getByRole('button', { name: /^Open Progress claim/ }).click();
    const claimDrawer = page.getByRole('dialog');
    await expect(claimDrawer.getByRole('button', { name: `Preview ${fixture.documentTitle}` })).toBeVisible({ timeout: 20_000 });
    const visibleEvidence = must('UXS-3571 evidence after Finance view', await db.from('progress_claim_evidence').select('document_id,attached_by').eq('claim_id', claimId).single());
    expect(visibleEvidence.document_id).toBe(fixture.documentId);
    expect(visibleEvidence.attached_by).toBe(quality.id);
  } catch (error) {
    failure = error;
  } finally {
    if (fixture) {
      await db.from('work_order_billing_step_documents').delete().eq('work_order_id', fixture.workOrderId);
      await db.from('work_order_billing_steps').delete().eq('work_order_id', fixture.workOrderId);
      await cleanupBilling(db, fixture);
    }
    await viewer.cleanup();
    await finance.cleanup();
    await quality.cleanup();
  }
  if (failure) throw failure;
});
