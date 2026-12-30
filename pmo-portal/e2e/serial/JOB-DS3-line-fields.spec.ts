// @e2e-isolation: serial — adds and archives run-scoped organisation-wide site report columns, and creates its own disposable logins, foremen, project, work order and reports; deletes all owned rows in finally
/**
 * JOB-DS3 — the standard line fields and the organisation's own columns (REQ-10, REQ-11, history, offline draft).
 * An Admin adds the number column "Weld diameter (inch)" on the settings screen. A site supervisor writes a line with a sub area, a scope of work,
 * a line note and a value in a number, a choice and a text column. A wrong number is named by its field. The values are still there after a reload.
 * The supervisor sends the report, a project control manager returns it, the supervisor changes the sub area and sees "Changed by author", and the
 * history holds both values. The project control manager reads every value in the report and validates it. The Admin archives the number column:
 * the validated report still shows its value, and a new report does not offer the column. A value typed on a new report and not saved is still there
 * after a reload, from the copy on the device. A comma works as a decimal point, and a value typed in a column archived meanwhile is named and dropped without blocking the save.
 * Written for the test box; not run on the machine that wrote it.
 */
import { test, expect } from '@playwright/test';
import { pickComboboxOption, exactly } from '../helpers';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(420_000);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('JOB-DS3 the supervisor records the new fields and the history keeps the change; an archived column stays readable and is not offered again', async ({ page }) => {
  const svc = serviceClient('JOB-DS3');
  const run = runId('ds3');
  const admin = await roleJobUser(svc, 'administrator', runId('ds3-adm'));
  const author = await roleJobUser(svc, 'site_supervisor', runId('ds3-author'));
  const validator = await roleJobUser(svc, 'project_control_manager', runId('ds3-pcm'));
  const numberLabel = `Weld diameter ${run} (inch)`;
  const choiceLabel = `Joint type ${run}`;
  const textLabel = `Heat number ${run}`;
  const commaLabel = `Pipe length ${run} (m)`;
  let projectId = '';
  let workOrderId = '';
  const foremen: string[] = [];
  try {
    // 1. The Admin adds a number column on the settings screen. The choice and text columns are added directly, to keep the journey short.
    await admin.signIn(page);
    await page.goto('/administration/projects#projects-site');
    const section = page.locator('#line-columns');
    await expect(section).toBeVisible({ timeout: 30_000 });
    await section.getByRole('button', { name: 'Add column' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Name/).fill(numberLabel);
    await dialog.getByLabel('Type').selectOption('number');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(section.getByText(numberLabel, { exact: true })).toBeVisible();
    ok('choice and text columns', await svc.from('dsr_line_columns').insert([
      { org_id: ORG_ID, label: choiceLabel, kind: 'choice', options: ['Butt', 'Socket'], sort_order: 9001 },
      { org_id: ORG_ID, label: textLabel, kind: 'text', sort_order: 9002 },
    ]));
    const columns = async () => {
      const r = await svc.from('dsr_line_columns').select('id, label, archived_at').eq('org_id', ORG_ID).in('label', [numberLabel, choiceLabel, textLabel, commaLabel]);
      if (r.error) throw new Error('columns: ' + r.error.message);
      return Object.fromEntries((r.data ?? []).map((c) => [c.label, c as { id: string; label: string; archived_at: string | null }]));
    };
    const cols = await columns();

    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: ORG_ID, project_id: projectId, item_code: 'F-1', description: 'Weld joints', unit: 'm', quantity: 1000, rate: 5,
    }).select('id').single());
    ok('allocation', await svc.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: workOrderId, boq_item_id: boq.id, quantity: 1000 }));
    for (const n of ['One', 'Two']) {
      foremen.push(need('foreman', await svc.from('people').insert({ org_id: ORG_ID, kind: 'own', name: `${run} Foreman ${n}` }).select('id').single()).id);
    }

    const startReport = async (foreman: string) => {
      await page.goto('/site-reports');
      await page.getByRole('button', { name: 'New report' }).first().click();
      await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`), `${run} project`);
      await pickComboboxOption(page, page, /^Work order/, exactly(`${run} pipe run`), `${run} pipe run`);
      await pickComboboxOption(page, page, /^Foreman/, exactly(foreman), foreman);
      await page.getByRole('button', { name: 'Start report' }).click();
      await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      return page.url().split('/').pop()!;
    };
    const saveDraft = async () => {
      await page.getByRole('button', { name: 'Report actions' }).click();
      await page.getByRole('menuitem', { name: 'Save draft' }).click();
    };
    const lineOf = async (reportId: string) => {
      const r = await svc.from('dsr_progress_lines').select('id, sub_area, scope_of_work, remark, extra').eq('report_id', reportId).order('position');
      if (r.error) throw new Error('lines: ' + r.error.message);
      return (r.data ?? []) as { id: string; sub_area: string | null; scope_of_work: string | null; remark: string | null; extra: Record<string, unknown> }[];
    };

    // 2. The supervisor writes a line with every new field. A wrong number is named by its own field.
    await author.signIn(page);
    const reportId = await startReport(`${run} Foreman One`);
    await page.getByRole('button', { name: 'Add progress' }).click();
    await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'F-1');
    await page.getByLabel(/^Quantity/).fill('36');
    await page.getByLabel(/^Sub area/).fill('Workshop B');
    await page.getByLabel(/^Scope of work/).fill('Fitting');
    await page.getByLabel(/^Line note/).fill('Rain at noon');
    await page.getByLabel(numberLabel).fill('abc');
    await page.getByLabel(choiceLabel).selectOption('Butt');
    await page.getByLabel(textLabel).fill('H-100');
    await saveDraft();
    await expect(page.getByText('Enter a number, for example 6 or 6.5')).toBeVisible({ timeout: 15_000 });
    expect(await lineOf(reportId)).toHaveLength(0);
    await page.getByLabel(numberLabel).fill('6');
    await saveDraft();
    await expect.poll(async () => (await lineOf(reportId))[0]?.extra?.[cols[numberLabel].id], { timeout: 20_000 }).toBe(6);
    const saved = (await lineOf(reportId))[0];
    expect(saved).toMatchObject({ sub_area: 'Workshop B', scope_of_work: 'Fitting', remark: 'Rain at noon' });
    expect(saved.extra[cols[choiceLabel].id]).toBe('Butt');
    expect(saved.extra[cols[textLabel].id]).toBe('H-100');

    // The values are still there after a reload.
    await page.reload();
    await expect(page.getByTestId('dsr-line-0')).toContainText(`Workshop B · Fitting · Weld diameter ${run} 6 inch`, { timeout: 20_000 });
    await page.getByTestId('dsr-line-0').getByRole('button', { name: 'Change' }).click();
    await expect(page.getByLabel(/^Scope of work/)).toHaveValue('Fitting');
    await expect(page.getByLabel(/^Line note/)).toHaveValue('Rain at noon');
    await expect(page.getByLabel(choiceLabel)).toHaveValue('Butt');
    await expect(page.getByLabel(textLabel)).toHaveValue('H-100');
    await page.getByRole('button', { name: 'Done' }).click();

    // 3. The supervisor sends the report, and the validator returns it.
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });

    await validator.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    // REQ-10 REQ-11: the validator reads every value.
    const table = page.getByTestId('dsr-progress');
    const summary = table.getByTestId('dsr-line-summary-0');
    await expect(summary).toContainText('Workshop B · Fitting', { timeout: 20_000 });
    for (const text of [`Weld diameter ${run} 6 inch`, `${choiceLabel} Butt`, `${textLabel} H-100`]) await expect(summary).toContainText(text);
    await expect(table.getByTestId('dsr-line-note-0')).toContainText('Rain at noon');
    // the quantity and the unit stay in view beside the fields
    await expect(table.getByRole('columnheader', { name: 'Quantity done' })).toBeInViewport();
    const returnButton = page.getByRole('button', { name: 'Return', exact: true });
    if (await returnButton.count() === 0) await page.getByRole('button', { name: 'Report actions' }).click();
    await page.getByRole('button', { name: 'Return', exact: true }).or(page.getByRole('menuitem', { name: 'Return', exact: true })).first().click();
    await page.getByRole('dialog').getByRole('textbox').fill('Check the sub area');
    await page.getByRole('dialog').getByRole('button', { name: 'Return', exact: true }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 15_000 });

    // 4. The supervisor changes the sub area. The line says so and the history holds both values.
    await author.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 15_000 });
    await page.getByTestId('dsr-line-0').getByRole('button', { name: 'Change' }).click();
    await page.getByLabel(/^Sub area/).fill('Workshop C');
    await page.getByRole('button', { name: 'Done' }).click();
    await saveDraft();
    await expect(page.getByTestId('dsr-line-label-0')).toContainText('Changed by author', { timeout: 15_000 });
    const history = await svc.from('dsr_line_changes').select('field, party, old_value, new_value').eq('report_id', reportId);
    if (history.error) throw new Error('history: ' + history.error.message);
    expect(history.data).toEqual([{ field: 'sub_area', party: 'author', old_value: 'Workshop B', new_value: 'Workshop C' }]);
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });

    // 5. The validator validates the report.
    await validator.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await page.getByRole('button', { name: 'Validate' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 15_000 });

    // 6. A second draft holds a number value. The Admin archives the number column.
    await author.signIn(page);
    const second = await startReport(`${run} Foreman Two`);
    await page.getByRole('button', { name: 'Add progress' }).click();
    await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'F-1');
    await page.getByLabel(/^Quantity/).fill('5');
    await page.getByLabel(numberLabel).fill('8');
    await saveDraft();
    await expect.poll(async () => (await lineOf(second))[0]?.extra?.[cols[numberLabel].id], { timeout: 20_000 }).toBe(8);
    await admin.signIn(page);
    await page.goto('/administration/projects#projects-site');
    await page.locator('#line-columns').getByRole('button', { name: `Archive ${numberLabel}` }).click();
    await expect.poll(async () => Boolean((await columns())[numberLabel]?.archived_at), { timeout: 20_000 }).toBe(true);

    // The validated report still shows the old value.
    await validator.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    const old = page.getByTestId('dsr-progress');
    await expect(old.getByTestId('dsr-line-summary-0')).toContainText(`Weld diameter ${run} 6 inch`, { timeout: 20_000 });

    // 7. The open draft no longer offers the column, still saves, and keeps its value. A value typed and not saved survives a reload from the device copy.
    await author.signIn(page);
    await page.goto(`/site-reports/${second}`);
    await expect(page.getByTestId('dsr-line-0')).toContainText(`Weld diameter ${run} 8 inch`, { timeout: 20_000 });
    await page.getByTestId('dsr-line-0').getByRole('button', { name: 'Change' }).click();
    await expect(page.getByLabel(choiceLabel)).toBeVisible();
    await expect(page.getByLabel(numberLabel)).toHaveCount(0);
    await page.getByLabel(/^Sub area/).fill('Typed offline');
    await page.getByLabel(textLabel).fill('H-200');
    await page.reload();
    await page.getByTestId('dsr-line-0').getByRole('button', { name: 'Change' }).click();
    await expect(page.getByLabel(/^Sub area/)).toHaveValue('Typed offline', { timeout: 20_000 });
    await expect(page.getByLabel(textLabel)).toHaveValue('H-200');
    // Sent from the restored copy, the values reach the database, and the archived column keeps its value.
    await saveDraft();
    await expect.poll(async () => (await lineOf(second))[0]?.sub_area, { timeout: 20_000 }).toBe('Typed offline');
    const kept = (await lineOf(second))[0];
    expect(kept.extra[cols[textLabel].id]).toBe('H-200');
    expect(kept.extra[cols[numberLabel].id]).toBe(8);

    // 8. A comma is a decimal point. A value typed in a column that an Admin archives meanwhile never blocks the save: the column is named, the value
    // is not saved, every other typed value stays, and the next save works without a reload.
    ok('comma column', await svc.from('dsr_line_columns').insert({ org_id: ORG_ID, label: commaLabel, kind: 'number', sort_order: 9003 }));
    const commaId = (await columns())[commaLabel].id;
    await page.reload();
    await page.getByTestId('dsr-line-0').getByRole('button', { name: 'Change' }).click();
    await page.getByLabel(commaLabel).fill('6,5');
    await page.getByLabel(textLabel).fill('H-300');
    await page.getByLabel(/^Sub area/).fill('Typed before archive');
    ok('archive text column', await svc.from('dsr_line_columns').update({ archived_at: new Date().toISOString() }).eq('id', cols[textLabel].id));
    await saveDraft();
    await expect(page.getByTestId('dsr-save-failed')).toContainText(`The column "${textLabel}" was archived`, { timeout: 20_000 });
    await expect(page.getByLabel(/^Sub area/)).toHaveValue('Typed before archive');
    await expect(page.getByLabel(commaLabel)).toHaveValue('6,5');
    await saveDraft();
    await expect.poll(async () => (await lineOf(second))[0]?.sub_area, { timeout: 20_000 }).toBe('Typed before archive');
    const after = (await lineOf(second))[0];
    expect(after.extra[commaId]).toBe(6.5);
    expect(after.extra[cols[textLabel].id]).toBe('H-200');
  } finally {
    if (projectId) {
      ok('reports cleanup', await svc.from('daily_site_reports').delete().eq('project_id', projectId));
      if (workOrderId) ok('allocations cleanup', await svc.from('work_order_lines').delete().eq('work_order_id', workOrderId));
      ok('boq cleanup', await svc.from('boq_items').delete().eq('project_id', projectId));
      ok('work orders cleanup', await svc.from('work_orders').delete().eq('project_id', projectId));
      ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    }
    for (const id of foremen) ok('foreman cleanup', await svc.from('people').delete().eq('id', id));
    ok('columns cleanup', await svc.from('dsr_line_columns').delete().eq('org_id', ORG_ID).in('label', [numberLabel, choiceLabel, textLabel, commaLabel]));
    for (const u of [admin, author, validator]) { try { await u.cleanup(); } catch (err) { console.error(err); } }
  }
});
