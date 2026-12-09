// @e2e-isolation: self-isolated — owns its project-control-manager login, project, issued work order, its three close-out
// items and one approved project document; deletes only rows linked to this run in finally.
// JOB-PC13c (project control): the close-out owner completes items in the order the work allows (#3143). The item that
// records no dependency is done while an earlier item is still open; the item that records a dependency waits, names the
// item it waits for, and can be done once that item is done.
import { test, expect } from '@playwright/test';
import { ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { openRowUpdate, openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('JOB-PC13c a close-out owner completes items out of order, and a recorded dependency still holds one back', async ({ page }) => {
  const svc = serviceClient('JOB-PC13c');
  const run = runId('JOBPC13C');
  const pcm = await roleJobUser(svc, 'project_control_manager', run);

  let projectId = '';
  let woId = '';

  try {
    const fx = await projectWithWorkOrders(svc, run, ['Piling']);
    projectId = fx.projectId;
    woId = fx.workOrders[0].id;
    const today = orgToday();
    const goodsReceived = crypto.randomUUID();
    const finalQuantity = crypto.randomUUID();
    const finalAccount = crypto.randomUUID();

    // As an Admin would record the list: the final account waits for the goods-received certificate; the other two wait
    // for nothing, whatever their position.
    ok('close-out items', await svc.from('work_order_closeout_items').insert([
      { id: goodsReceived, org_id: ORG_ID, work_order_id: woId, project_id: projectId, position: 1, name: `${run} goods received`, required: true, started_on: today, owner_job_role: 'project_control_manager' },
      { id: finalQuantity, org_id: ORG_ID, work_order_id: woId, project_id: projectId, position: 2, name: `${run} final quantity certificate`, required: true, started_on: today, owner_job_role: 'project_control_manager' },
      { id: finalAccount, org_id: ORG_ID, work_order_id: woId, project_id: projectId, position: 3, name: `${run} final account`, required: true, started_on: today, owner_job_role: 'project_control_manager', depends_on_id: goodsReceived },
    ]));
    const documentId = crypto.randomUUID();
    ok('approved document', await svc.from('project_documents').insert({
      id: documentId, org_id: ORG_ID, project_id: projectId, category: 'Acceptance', title: `${run} certificates`, status: 'Approved',
      author_id: pcm.id, file_path: `${ORG_ID}/${projectId}/${documentId}/certificates.pdf`,
    }));

    await pcm.signIn(page);
    await page.route('**/api/resource/**', (route) => route.abort());
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'checks');
    await expect(page.getByTestId('closeout-summary')).toContainText('Required items not done: 3', { timeout: 30_000 });

    // The dependent item names what it waits for and offers no way to record it while that item is open.
    await openRowUpdate(page, `${run} final account`);
    await expect(page.getByText(`Waits for ${run} goods received · required`, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: `Mark ${run} final account done` })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The item with no dependency is done while the earlier goods-received item is still open.
    await openRowUpdate(page, `${run} final quantity certificate`);
    await page.getByRole('combobox', { name: 'Project documents' }).selectOption({ label: `${run} certificates` });
    await page.getByRole('button', { name: `Attach to ${run} final quantity certificate` }).click();
    await page.getByRole('button', { name: `Mark ${run} final quantity certificate done` }).click();
    await expect(page.getByTestId('closeout-summary')).toContainText('Required items not done: 2', { timeout: 20_000 });

    // Its dependency now done, the earlier item is completed and the dependent item becomes current.
    await openRowUpdate(page, `${run} goods received`);
    await page.getByRole('combobox', { name: 'Project documents' }).selectOption({ label: `${run} certificates` });
    await page.getByRole('button', { name: `Attach to ${run} goods received` }).click();
    await page.getByRole('button', { name: `Mark ${run} goods received done` }).click();
    await expect(page.getByTestId('closeout-summary')).toContainText('Required items not done: 1', { timeout: 20_000 });

    await openRowUpdate(page, `${run} final account`);
    await expect(page.getByText(`Current · required`, { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('combobox', { name: 'Project documents' }).selectOption({ label: `${run} certificates` });
    await page.getByRole('button', { name: `Attach to ${run} final account` }).click();
    await page.getByRole('button', { name: `Mark ${run} final account done` }).click();
    await expect(page.getByTestId('closeout-summary')).toContainText('Every required item is done', { timeout: 20_000 });
  } finally {
    await svc.from('work_order_closeout_items').delete().eq('work_order_id', woId || '00000000-0000-0000-0000-000000000000');
    await svc.from('project_documents').delete().eq('project_id', projectId || '00000000-0000-0000-0000-000000000000');
    await svc.from('work_orders').delete().eq('id', woId || '00000000-0000-0000-0000-000000000000');
    await svc.from('projects').delete().eq('id', projectId || '00000000-0000-0000-0000-000000000000');
    await pcm.cleanup();
  }
});
