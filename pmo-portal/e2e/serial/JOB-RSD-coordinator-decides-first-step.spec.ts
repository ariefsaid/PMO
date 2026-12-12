// @e2e-isolation: serial — sets the organisation's material-request chain (an org-wide singleton every request snapshots at submit) to the material coordinator first and restores it in finally (#3417); its own coordinator login, issued work order and stock item are deleted in finally.
/**
 * JOB-RSD — a material coordinator decides the chain's first step (RR-3, FR-RSD-002).
 * Which steps a request takes is organisation content (the 28 Nov ruling: never seeded), so the journey sets the
 * chain AS AN ADMIN WOULD (mrq_set_chain, coordinator first) and restores the organisation's prior chain in finally.
 * An engineer raises and submits a request, and the material coordinator opens it and decides the first step.
 */
import { test, expect } from '@playwright/test';
import { inDays } from '../support/jobJourney';
import { ORG_ID, ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { makeItem, runSuffix, SEED_PROJECT_ID, userClient } from '../support/stockFixture';

test.setTimeout(180_000);

test('JOB-RSD the material coordinator decides the first chain step on a submitted request', async ({ page }) => {
  const svc = serviceClient('JOB-RSD');
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const engineer = await userClient('engineer@acme.test');
  const coordinator = await roleJobUser(svc, 'material_coordinator', runId('rsd-mc'));
  let itemId = '';
  let unitId = '';
  let workOrderId = '';
  let requestId = '';
  let priorChain: { role: string; job_role: string | null; label: string; only_over_plan: boolean }[] = [];
  try {
    // Fixture: the chain as an Admin would set it — the coordinator role decides first. Restored in finally.
    const prior = await admin.from('approval_chain_steps').select('role, job_role, label, only_over_plan').eq('org_id', ORG_ID).order('position');
    if (prior.error) throw new Error('chain read: ' + prior.error.message);
    priorChain = prior.data as typeof priorChain;
    const setChain = await admin.rpc('mrq_set_chain', { p_steps: [
      { job_role: 'material_coordinator', label: 'Material coordinator check', only_over_plan: false },
    ] });
    if (setChain.error) throw new Error('chain set: ' + setChain.error.message);

    const item = await makeItem(admin, sfx, 'RD');
    itemId = item.id;
    const itemRow = await svc.from('stock_items').select('unit_id').eq('id', itemId).single();
    unitId = (itemRow.data?.unit_id as string | undefined) ?? '';
    const draft = await admin.from('work_orders').insert({ org_id: ORG_ID, project_id: SEED_PROJECT_ID, title: `E2E RSD ${sfx}`, order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single();
    if (draft.error) throw new Error('work order draft: ' + draft.error.message);
    workOrderId = draft.data.id;
    let issue = await admin.rpc('transition_work_order', { p_id: workOrderId, p_to: 'Issued' });
    if (issue.error && /acknowledg/i.test(issue.error.message)) {
      issue = await admin.rpc('transition_work_order', { p_id: workOrderId, p_to: 'Issued', p_over_commit_ack: true });
    }
    if (issue.error) throw new Error('work order issue: ' + issue.error.message);

    const saved = await engineer.rpc('mrq_save_draft', {
      p_request_id: null,
      p_header: { work_order_id: workOrderId, needed_by: inDays(5) },
      p_lines: [{ item_id: itemId, quantity: 7, over_plan_reason: 'Extra pour' }],
    });
    if (saved.error) throw new Error('draft: ' + saved.error.message);
    requestId = saved.data as string;
    const sent = await engineer.rpc('mrq_submit', { p_request_id: requestId });
    if (sent.error) throw new Error('submit: ' + sent.error.message);
    const number = (await engineer.from('material_requests').select('number').eq('id', requestId).single()).data?.number as string;

    // 1. Goal: the material coordinator — the chain's first step — opens and decides it.
    await coordinator.signIn(page);
    await page.goto(`/material-requests/${requestId}`);
    await expect(page.getByTestId('mrq-chain')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('mrq-chain')).toContainText('Material coordinator check');
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // 2. The step reads back decided by the coordinator.
    const step = await svc.from('material_request_steps')
      .select('status, decided_by').eq('request_id', requestId).eq('position', 1).single();
    if (step.error) throw new Error('step read: ' + step.error.message);
    expect(step.data.status).toBe('approved');
    expect(step.data.decided_by).toBe(coordinator.id);
    // The list opens on "Waiting for me"; a request the coordinator has decided is no longer waiting for them, so
    // they find it under "All requests".
    await page.goto('/material-requests');
    await page.getByRole('tab', { name: /All requests/ }).click();
    await expect(page.getByText(number).first()).toBeVisible({ timeout: 15_000 });
  } finally {
    // The request history is append-only (MRQ_IMMUTABLE): the request rows go through the owner connection, the
    // org-wide chain switch is restored first, and nothing here may throw past the finally.
    if (priorChain.length > 0) {
      try { ok('restore approval chain', await admin.rpc('mrq_set_chain', { p_steps: priorChain })); }
      catch (err) { console.error('JOB-RSD chain restore failed:', err); }
    }
    try {
      if (requestId) {
        sqlAsOwner(`delete from material_request_events where request_id = '${requestId}'; delete from material_request_steps where request_id = '${requestId}'; delete from material_request_lines where request_id = '${requestId}'; delete from material_requests where id = '${requestId}';`);
      }
    } catch (err) { console.error('JOB-RSD request cleanup failed:', err); }
    try {
      if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
      if (itemId) ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
      if (unitId) ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    } catch (err) { console.error('JOB-RSD fixture cleanup failed:', err); }
    try { await coordinator.cleanup(); } catch (err) { console.error('JOB-RSD coordinator cleanup failed:', err); }
  }
});
