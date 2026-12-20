// @e2e-isolation: serial — sets the organisation's material-request chain (an org-wide singleton every request snapshots at submit) to the material coordinator first and restores it in finally; its own coordinator login, issued work order and stock item are deleted in finally.
/**
 * JOB-E13 CF-AP-1 — an approver opens a material request and approves it: `user_job_started`, then `user_job_done` (story 13.3).
 * The chain setup follows JOB-RSD: the journey sets the chain as an Admin would and restores the prior chain in finally.
 */
import { test, expect, type Page } from '@playwright/test';
import { inDays } from '../support/jobJourney';
import { ORG_ID, ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { makeItem, runSuffix, SEED_PROJECT_ID, userClient } from '../support/stockFixture';

test.setTimeout(180_000);

type Tapped = { event: string; properties: Record<string, unknown> };

async function jobEvents(page: Page): Promise<Tapped[]> {
  const all = await page.evaluate(() => (window as unknown as { __pmoAnalyticsTap?: Tapped[] }).__pmoAnalyticsTap ?? []);
  return all.filter((e) => e.event.startsWith('user_job_'));
}

test('JOB-E13 CF-AP-1 the approver opens a material request and approves it: start, then done', async ({ page }) => {
  const svc = serviceClient('JOB-E13');
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const engineer = await userClient('engineer@acme.test');
  const coordinator = await roleJobUser(svc, 'material_coordinator', runId('e13-mc'));
  let itemId = '';
  let unitId = '';
  let workOrderId = '';
  let requestId = '';
  let priorChain: { role: string; job_role: string | null; label: string; only_over_plan: boolean }[] = [];
  try {
    const prior = await admin.from('approval_chain_steps').select('role, job_role, label, only_over_plan').eq('org_id', ORG_ID).order('position');
    if (prior.error) throw new Error('chain read: ' + prior.error.message);
    priorChain = prior.data as typeof priorChain;
    const setChain = await admin.rpc('mrq_set_chain', { p_steps: [
      { job_role: 'material_coordinator', label: 'Material coordinator check', only_over_plan: false },
    ] });
    if (setChain.error) throw new Error('chain set: ' + setChain.error.message);

    const item = await makeItem(admin, sfx, 'E13');
    itemId = item.id;
    const itemRow = await svc.from('stock_items').select('unit_id').eq('id', itemId).single();
    unitId = (itemRow.data?.unit_id as string | undefined) ?? '';
    const draft = await admin.from('work_orders').insert({ org_id: ORG_ID, project_id: SEED_PROJECT_ID, title: `E2E E13 ${sfx}`, order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single();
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

    await page.addInitScript(() => {
      (window as unknown as { __pmoAnalyticsTap: Tapped[] }).__pmoAnalyticsTap = [];
    });
    await coordinator.signIn(page);
    await page.goto(`/material-requests/${requestId}`);
    await expect(page.getByTestId('mrq-chain')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await jobEvents(page)).map((e) => `${e.event}:${e.properties.job_id}`), { timeout: 20_000 }).toEqual(['user_job_started:CF-AP-1']);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await expect.poll(async () => (await jobEvents(page)).map((e) => `${e.event}:${e.properties.job_id}`), { timeout: 20_000 })
      .toEqual(['user_job_started:CF-AP-1', 'user_job_done:CF-AP-1']);
    const [, done] = await jobEvents(page);
    expect(Object.keys(done.properties).sort()).toEqual(['duration_ms', 'job_id']);
  } finally {
    if (priorChain.length > 0) {
      try { ok('restore approval chain', await admin.rpc('mrq_set_chain', { p_steps: priorChain })); }
      catch (err) { console.error('JOB-E13 chain restore failed:', err); }
    }
    try {
      if (requestId) {
        sqlAsOwner(`delete from material_request_events where request_id = '${requestId}'; delete from material_request_steps where request_id = '${requestId}'; delete from material_request_lines where request_id = '${requestId}'; delete from material_requests where id = '${requestId}';`);
      }
    } catch (err) { console.error('JOB-E13 request cleanup failed:', err); }
    try {
      if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
      if (itemId) ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
      if (unitId) ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    } catch (err) { console.error('JOB-E13 fixture cleanup failed:', err); }
    try { await coordinator.cleanup(); } catch (err) { console.error('JOB-E13 coordinator cleanup failed:', err); }
  }
});
