// @e2e-isolation: self-isolated — owns a disposable organisation, its logins, projects, records, templates and copied tasks; removes them in finally.
import { expect, test } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { managedProject } from './support/managedProject';
import { seedSession } from './support/seedSession';

test.setTimeout(180_000);

test('AC-TTPL-004 a planner finds the valve handover template and creates the right work order’s tasks', async ({ page }) => {
  const db = serviceClient('JOB-TT2');
  const orgId = crypto.randomUUID();
  const run = runId('tt2');
  const logins: Awaited<ReturnType<typeof jobRoleUser>>[] = [];
  const login = async (jobRole: string, displayName: string) => {
    const actor = await jobRoleUser({ service: db, org: orgId, jobRole, run: `${run}-${jobRole}`, displayName });
    logins.push(actor);
    return actor;
  };

  const projectName = 'Harbour Pump Station';
  const templateName = 'Valve handover';
  const similarTemplate = 'Valve handover inspection';
  const purchaseTemplate = 'Valve purchase follow-up';
  const orderTitle = 'Valve bank, 50%_complete';
  const targetCode = 'WO-410';
  const targetLabel = `${targetCode} · ${orderTitle}`;
  const similarLabel = `WO-411 · ${orderTitle}`;
  const taskName = 'Check valve alignment';
  const subtaskName = 'Record gasket size';
  const followUpName = 'Release the valve bank';
  const older = '2026-01-01T09:00:00Z';
  const newer = '2026-02-01T09:00:00Z';

  try {
    ok('organisation', await db.from('organizations').insert({
      id: orgId, name: `Harbour Works ${run}`, default_currency: 'USD', built_in_roles_enabled: true,
    }));
    const admin = await login('administrator', 'Marina Hart');
    const planner = await login('planner', 'Ellis Reed');
    const responsible = await login('engineer', 'Sofia Chen');
    const manager = await login('project_manager', 'Morgan Lee');

    const project = (name: string) => managedProject(manager.id, {
      org_id: orgId, name, status: 'Ongoing Project', currency: 'USD',
    });
    const projectId = need('project', await db.from('projects').insert(project(projectName)).select('id').single()).id;
    const otherProjectId = need('other project', await db.from('projects').insert(project('Harbour Intake')).select('id').single()).id;
    const order = (wo_number: string, title: string, created_at: string, project_id = projectId) => ({
      org_id: orgId, project_id, wo_number, title, created_at, status: 'Draft', currency: 'USD',
      order_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
      responsible_person_id: responsible.id, start_date: '2026-12-01',
    });
    const orderId = need('valve work order', await db.from('work_orders')
      .insert(order(targetCode, orderTitle, older)).select('id').single()).id;
    ok('nearby and later work orders', await db.from('work_orders').insert([
      order('WO-411', orderTitle, older),
      order('WO-412', 'Valve bank, 50Xacomplete', older),
      order('WO-510', orderTitle, newer, otherProjectId),
      ...Array.from({ length: 25 }, (_, i) => order(`WO-${700 + i}`, `Service line inspection ${i + 1}`, newer)),
    ]));
    const purchase = need('valve purchase', await db.from('procurements').insert({
      org_id: orgId, project_id: projectId, code: 'PR-410', title: orderTitle,
      requested_by_id: planner.id, status: 'Draft', total_value: 0,
    }).select('code').single());
    const purchaseLabel = purchase.code ? `${purchase.code} · ${orderTitle}` : orderTitle;
    const catalogue = need('template catalogue', await db.from('task_templates').insert([
      ...Array.from({ length: 25 }, (_, i) => ({
        org_id: orgId, name: `Access handover ${String(i + 1).padStart(2, '0')}`, record_type: 'work_order',
      })),
      { org_id: orgId, name: similarTemplate, record_type: 'work_order' },
      { org_id: orgId, name: purchaseTemplate, record_type: 'purchase' },
      { org_id: orgId, name: 'Valve handover retired', record_type: 'work_order', archived_at: older },
    ]).select('id, name'));
    ok('catalogue template tasks', await db.from('task_template_items').insert(catalogue.map((entry) => ({
      org_id: orgId, template_id: entry.id, position: 1, name: entry.name, owner_kind: 'none',
    }))));

    // The Admin saves the actual template through the same action as Administration.
    const asAdmin = await seedSession(admin.email, admin.password);
    const templateId = need('saved template', await asAdmin.rpc('set_task_template', { p_id: null, p_payload: {
      name: templateName, record_type: 'work_order', auto_event: null, items: [
        { key: 'a', parent_key: null, name: taskName, description: null, owner: { kind: 'field', field: 'responsible_person' }, timing: { anchor: 'start', start_offset_days: 0, duration_days: 2 }, depends_on: [] },
        { key: 'b', parent_key: 'a', name: subtaskName, description: null, owner: { kind: 'none' }, timing: null, depends_on: [] },
        { key: 'c', parent_key: null, name: followUpName, description: null, owner: { kind: 'field', field: 'project_manager' }, timing: { anchor: 'start', start_offset_days: 3, duration_days: 1 }, depends_on: ['a'] },
      ],
    } }));

    await planner.signIn(page);
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await page.getByTestId('projects-table-container').getByRole('link', { name: projectName, exact: true }).click();
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click();
    await page.getByRole('button', { name: 'Create options' }).click();
    await page.getByRole('menuitem', { name: 'Create from template' }).click();

    const dialog = page.getByRole('dialog', { name: 'Create from template' });
    const templatePicker = dialog.getByRole('combobox', { name: 'Template', exact: true });
    const options = page.getByRole('option');
    const option = (name: string) => page.getByRole('option', { name, exact: true });
    const create = dialog.getByRole('button', { name: 'Create tasks' });

    await templatePicker.click();
    await expect(options).toHaveCount(25);
    await expect(option(`${templateName} · Work order`)).toHaveCount(0);
    await page.getByRole('button', { name: 'Show more templates' }).click();
    await expect(option(`${templateName} · Work order`)).toBeVisible();
    await option(`${purchaseTemplate} · Purchase`).click();

    const purchasePicker = dialog.getByRole('combobox', { name: 'Purchase', exact: true });
    await purchasePicker.click();
    await expect(options).toHaveText([purchaseLabel]);
    await option(purchaseLabel).click();
    await expect(purchasePicker).toHaveText(purchaseLabel);
    await expect(create).toBeEnabled();
    await expect(dialog.getByRole('region', { name: 'Will create' })).toContainText(purchaseTemplate);

    await templatePicker.click();
    await page.getByRole('combobox', { name: 'Search templates', exact: true }).fill(templateName);
    await expect(options).toHaveText([`${templateName} · Work order`, `${similarTemplate} · Work order`]);
    await option(`${templateName} · Work order`).click();
    await expect(templatePicker).toHaveText(`${templateName} · Work order`);
    await expect(purchasePicker).toHaveCount(0);
    await expect(create).toBeDisabled();

    const workOrderPicker = dialog.getByRole('combobox', { name: 'Work order', exact: true });
    await workOrderPicker.click();
    await expect(options).toHaveCount(25);
    await expect(option(targetLabel)).toHaveCount(0);
    await page.getByRole('button', { name: 'Show more records' }).click();
    await expect(option(targetLabel)).toBeVisible();

    const recordSearch = page.getByRole('combobox', { name: 'Search records', exact: true });
    // The comma belongs to the title, and the percent and underscore belong to its literal text.
    await recordSearch.fill(', 50%_complete');
    await expect(options).toHaveCount(2);
    await expect(option(targetLabel)).toBeVisible();
    await expect(option(similarLabel)).toBeVisible();
    await option(targetLabel).click();
    await expect(workOrderPicker).toHaveText(targetLabel);

    const preview = dialog.getByRole('region', { name: 'Will create' });
    const lines = preview.getByRole('listitem');
    await expect(lines).toHaveCount(3);
    await expect(lines.nth(0)).toContainText(taskName);
    await expect(lines.nth(0)).toContainText('Sofia Chen');
    await expect(lines.nth(0)).toContainText('3 Dec');
    await expect(lines.nth(1)).toContainText(subtaskName);
    await expect(lines.nth(1)).toContainText('Needs an owner');
    await expect(lines.nth(2)).toContainText('Morgan Lee');
    await expect(lines.nth(2)).toContainText('5 Dec');
    await expect(lines.nth(2)).toContainText('after 1');
    await create.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const groupName = `${targetCode}: ${templateName}`;
    await page.getByTestId('tasks-toolbar-row').getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.getByText(groupName, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    for (const name of [taskName, subtaskName, followUpName]) {
      await expect(page.getByRole('button', { name: `Open task ${name}`, exact: true })).toBeVisible();
    }
    const taskRow = (name: string) => page.getByRole('row').filter({
      has: page.getByRole('button', { name: `Open task ${name}`, exact: true }),
    });
    await expect(taskRow(taskName)).toContainText('Sofia Chen');
    await expect(taskRow(followUpName)).toContainText('Morgan Lee');
    await expect(taskRow(followUpName)).toContainText('5 Dec');

    const group = need('stored group', await db.from('task_groups')
      .select('id, name, source_template_id, source_record_id, work_order_id, procurement_id, progress_claim_id')
      .eq('project_id', projectId).single());
    expect(group).toMatchObject({
      name: groupName, source_template_id: templateId, source_record_id: orderId,
      work_order_id: orderId, procurement_id: null, progress_claim_id: null,
    });
    const tasks = need('stored tasks', await db.from('tasks')
      .select('id, name, parent_task_id, task_group_id, work_order_id, assignee_id, start_date, end_date').eq('project_id', projectId));
    expect(tasks).toHaveLength(3);
    const task = tasks.find((row) => row.name === taskName)!;
    const followUp = tasks.find((row) => row.name === followUpName)!;
    expect(task).toMatchObject({ assignee_id: responsible.id, start_date: '2026-12-01', end_date: '2026-12-03' });
    expect(tasks.find((row) => row.name === subtaskName)).toMatchObject({ parent_task_id: task.id });
    expect(followUp).toMatchObject({ assignee_id: manager.id, start_date: '2026-12-04', end_date: '2026-12-05' });
    expect(tasks.every((row) => row.work_order_id === orderId && row.task_group_id === group.id)).toBe(true);
    expect(need('stored prerequisite', await db.from('task_dependencies').select('depends_on_id').eq('task_id', followUp.id).single()).depends_on_id)
      .toBe(task.id);

    await page.getByRole('button', { name: `Open task ${followUpName}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]open=${followUp.id}(?:&|$)`));
    await page.reload();
    const savedTask = page.getByRole('dialog', { name: followUpName });
    await expect(savedTask.getByText('Depends on').locator('..')).toContainText(taskName);
    await expect(savedTask.getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', `/tasks/${followUp.id}`);
  } finally {
    try {
      removeJobOrganization(orgId);
    } finally {
      for (const actor of logins) await actor.cleanup();
    }
  }
});
