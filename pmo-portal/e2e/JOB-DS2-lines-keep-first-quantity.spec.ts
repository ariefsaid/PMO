// @e2e-isolation: self-isolated — creates its own disposable site supervisor and project control manager logins, foreman person, project, work order and two contract lines per run, and deletes all owned rows in finally
/**
 * JOB-DS2 — lines keep their first reported quantity (REQ-07, REQ-12, REQ-13 author side, REQ-17 author side, REQ-20).
 * A site supervisor writes two lines (a contract item with 36 m, and "Help unload material" with no quantity), adds the paper-form photo
 * and sends the report. A project control manager returns it. The supervisor changes the quantity to 34, removes and restores the
 * contract line, sees "Changed by author" and what was reported, and sends it again. The reported quantity stays 36. The validator validates:
 * the activity line earns 0 and the report earns 34 m at the contract rate.
 * Written for the test box; not run on the machine that wrote it.
 */
import { test, expect } from '@playwright/test';
import { pickComboboxOption, exactly } from './helpers';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(300_000);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('JOB-DS2 the author changes, removes and restores a line after a return and the first reported quantity stays', async ({ page }) => {
  const svc = serviceClient('JOB-DS2');
  const run = runId('ds2');
  const author = await roleJobUser(svc, 'site_supervisor', runId('ds2-author'));
  const validator = await roleJobUser(svc, 'project_control_manager', runId('ds2-pcm'));
  let projectId = '';
  let workOrderId = '';
  let foremanId = '';
  try {
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: ORG_ID, project_id: projectId, item_code: 'D-1', description: 'Weld joints', unit: 'm', quantity: 1000, rate: 5,
    }).select('id').single());
    ok('allocation', await svc.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: workOrderId, boq_item_id: boq.id, quantity: 1000 }));
    foremanId = need('foreman', await svc.from('people').insert({ org_id: ORG_ID, kind: 'own', name: `${run} Foreman` }).select('id').single()).id;

    // 1. The author writes a contract line and a line without an item, adds the photo and sends the report.
    await author.signIn(page);
    await page.goto('/site-reports');
    await page.getByRole('button', { name: 'New report' }).first().click();
    await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`), `${run} project`);
    await pickComboboxOption(page, page, /^Work order/, exactly(`${run} pipe run`), `${run} pipe run`);
    await pickComboboxOption(page, page, /^Foreman/, exactly(`${run} Foreman`), `${run} Foreman`);
    await page.getByRole('button', { name: 'Start report' }).click();
    await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    const reportId = page.url().split('/').pop()!;
    // The paper form sits beside the lines and says that a photo is needed.
    await expect(page.getByTestId('dsr-paper-form')).toBeVisible();
    await page.getByRole('button', { name: 'Add progress' }).click();
    await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'D-1');
    await page.getByLabel(/^Quantity/).fill('36');
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Write work without an item' }).click();
    await page.getByRole('textbox', { name: /^Work/ }).fill('Help unload material');
    await expect(page.getByText('Without a quantity, this line is recorded as an activity and earns no revenue.')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });

    const saveDraft = async () => {
      await page.getByRole('button', { name: 'Report actions' }).click();
      await page.getByRole('menuitem', { name: 'Save draft' }).click();
    };
    const linesOf = async () => {
      const r = await svc.from('dsr_progress_lines')
        .select('id, position, work_order_line_id, quantity, reported_quantity, reported_at, removed, description, frozen_amount')
        .eq('report_id', reportId).order('position');
      if (r.error) throw new Error('lines: ' + r.error.message);
      return r.data as { id: string; position: number; work_order_line_id: string | null; quantity: number | null; reported_quantity: number | null; reported_at: string | null; removed: boolean; description: string | null; frozen_amount: number | null }[];
    };
    const sent = await linesOf();
    expect(sent).toHaveLength(2);
    expect(Number(sent[0].reported_quantity)).toBe(36);
    expect(sent[1]).toMatchObject({ work_order_line_id: null, quantity: null, reported_quantity: null, description: 'Help unload material' });
    expect(sent[1].reported_at).not.toBeNull();

    // 2. The validator returns the report with a reason.
    await validator.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    const returnButton = page.getByRole('button', { name: 'Return', exact: true });
    if (await returnButton.count() === 0) await page.getByRole('button', { name: 'Report actions' }).click();
    await page.getByRole('button', { name: 'Return', exact: true }).or(page.getByRole('menuitem', { name: 'Return', exact: true })).first().click();
    await page.getByRole('dialog').getByRole('textbox').fill('Please check the pipe quantity');
    await page.getByRole('dialog').getByRole('button', { name: 'Return', exact: true }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 15_000 });

    // 3. The author changes the quantity, removes the contract line and restores it, and sees the labels.
    await author.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Change' }).first().click();
    await page.getByLabel(/^Quantity/).fill('34');
    await page.getByRole('button', { name: 'Done' }).click();
    await saveDraft();
    await expect(page.getByTestId('dsr-line-label-0')).toContainText('Changed by author', { timeout: 15_000 });
    await expect(page.getByTestId('dsr-line-reported-0')).toContainText('36');
    await page.getByRole('button', { name: 'Change' }).first().click();
    await page.getByRole('button', { name: 'Delete line' }).click();
    await saveDraft();
    await expect(page.getByTestId('dsr-line-label-0')).toContainText('Removed by you', { timeout: 15_000 });
    expect((await linesOf())[0]).toMatchObject({ removed: true, quantity: 0 });
    expect(Number((await linesOf())[0].reported_quantity)).toBe(36);
    await page.getByRole('button', { name: 'Restore' }).click();
    await page.getByLabel(/^Quantity/).fill('34');
    await page.getByRole('button', { name: 'Done' }).click();
    await saveDraft();
    await expect.poll(async () => (await linesOf())[0].quantity, { timeout: 15_000 }).toBe(34);
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    const again = await linesOf();
    expect(again.map((l) => l.id)).toEqual(sent.map((l) => l.id));
    expect(Number(again[0].reported_quantity)).toBe(36);
    expect(again[0].removed).toBe(false);

    // 4. The validator validates: the activity line earns 0 and the report earns 34 m at 5.
    await validator.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await page.getByRole('button', { name: 'Validate' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 15_000 });
    const done = await linesOf();
    expect(Number(done[0].frozen_amount)).toBe(170);
    expect(Number(done[1].frozen_amount)).toBe(0);
    expect(Number(done[0].reported_quantity)).toBe(36);
  } finally {
    if (projectId) {
      ok('reports cleanup', await svc.from('daily_site_reports').delete().eq('project_id', projectId));
      if (workOrderId) ok('allocations cleanup', await svc.from('work_order_lines').delete().eq('work_order_id', workOrderId));
      ok('boq cleanup', await svc.from('boq_items').delete().eq('project_id', projectId));
      ok('work orders cleanup', await svc.from('work_orders').delete().eq('project_id', projectId));
      ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    }
    if (foremanId) ok('foreman cleanup', await svc.from('people').delete().eq('id', foremanId));
    try { await author.cleanup(); } catch (err) { console.error(err); }
    try { await validator.cleanup(); } catch (err) { console.error(err); }
  }
});
