// @e2e-isolation: self-isolated — each journey creates its own disposable actor, project, rows and storage objects (the material-request journey creates a disposable organisation for its approval chain) and cleans them all up in finally.
/**
 * JOB-E07 (Story 7.5 — first pair of capture forms on the shared FormBar):
 * 1. An Engineer files an expense claim with a receipt from the bar (`E07-REQ-17`, `E07-REQ-18`, `E07-REQ-19`).
 *    Goal oracle: the claim reaches Submitted with its line total and its receipt row stored in `expense_claim_files`.
 * 2. A Project Manager (the `pm@mp-pmo.test` role; local seed uses a disposable `project_manager`) creates and sends
 *    a material request from the bar (`E07-REQ-17`, `E07-REQ-19`).
 *    Goal oracle: the request reaches pending (`Waiting for approval`) with the requested item and quantity stored.
 */
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { ORG_ID, PM_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { managedProject } from './support/managedProject';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { orgDay } from './support/orgDay';
import { roleJobUser } from './support/roleJobUser';

test('JOB-E07-EXP an engineer files an expense claim with a receipt from the shared form bar', async ({ page }) => {
  const svc = serviceClient('JOB-E07-EXP');
  const run = runId('e07-exp');
  const projectName = `${run} project`;
  const engineer = await roleJobUser(svc, 'engineer', runId('e07-eng'));
  let projectId = '';
  let claimId = '';

  try {
    projectId = need('project', await svc.from('projects').insert(managedProject(PM_ID, {
      org_id: ORG_ID, name: projectName, status: 'Ongoing Project',
    })).select('id').single()).id;
    const version = need('budget version', await svc.from('budget_versions').insert({
      org_id: ORG_ID, project_id: projectId, name: run, version: 1, status: 'Draft',
    }).select('id').single());
    ok('budget line', await svc.from('budget_line_items').insert({
      org_id: ORG_ID, budget_version_id: version.id, category: 'Special expenses', budgeted_amount: 5_000_000,
    }));
    ok('budget activate', await svc.from('budget_versions').update({ status: 'Active' }).eq('id', version.id));
    ok('spend approver', await svc.from('spend_approvers').insert({
      org_id: ORG_ID, project_id: projectId, profile_id: PM_ID,
    }));

    await engineer.signIn(page);
    await page.goto('/expenses/new');

    const bar = page.getByTestId('form-bar');
    const submit = bar.getByRole('button', { name: 'Submit claim' });
    const draft = bar.getByRole('button', { name: 'Save draft' });
    const reason = page.getByTestId('form-bar-reason');

    // 1. First paint: bar is visible, Submit claim is disabled with its reason, Save draft and Cancel sit beside it.
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(draft).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(reason).toHaveText('Enter a title first.');

    // 2. Filling the title advances the reason to the missing line.
    await page.getByRole('textbox', { name: 'Title' }).fill(`${run} site taxi`);
    await expect(submit).toBeDisabled();
    await expect(reason).toHaveText('Add a line first');

    // 3. Pick project, category and complete one expense line.
    await pickComboboxOption(page, page, /^Project$/, exactly(projectName), projectName);
    await page.getByLabel('Budget category').selectOption({ label: 'Special expenses' });
    const today = await orgDay();
    await page.getByLabel(/^Date/).fill(today);
    await page.getByLabel(/^Type/).selectOption('Travel');
    await page.getByLabel(/^Description/).fill('Taxi to site');
    await page.getByRole('textbox', { name: 'Amount' }).fill('150000');

    await expect(reason).toHaveCount(0);
    await expect(submit).toBeEnabled();

    // 4. Attach a receipt and submit from the bar.
    await page.locator('#new-expense-receipt').setInputFiles({
      name: 'taxi-receipt.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%%EOF'),
    });
    await expect(page.getByRole('button', { name: 'Remove taxi-receipt.pdf' })).toBeVisible();

    await submit.click();
    await expect(page).toHaveURL(/\/expenses\/[0-9a-f-]{36}$/);
    claimId = page.url().split('/').pop() ?? '';

    // 5. Goal oracle: Submitted status, captured line total and stored receipt row.
    await expect(page.getByTestId('expense-status')).toHaveAttribute('data-status', 'Submitted');
    await expect(page.getByTestId('lines-total')).toContainText('150');
    const files = need('receipt rows', await svc.from('expense_claim_files').select('file_path').eq('claim_id', claimId).is('archived_at', null));
    expect(files).toHaveLength(1);
    expect(files[0].file_path).toMatch(/taxi-receipt\.pdf$/);
  } finally {
    if (claimId) {
      const files = (await svc.from('expense_claim_files').select('file_path').eq('claim_id', claimId)).data ?? [];
      const paths = files.map((f) => f.file_path).filter(Boolean) as string[];
      if (paths.length) await svc.storage.from('expense-receipts').remove(paths);
    }
    if (projectId) {
      ok('claims cleanup', await svc.from('expense_claims').delete().eq('project_id', projectId));
      ok('approvers cleanup', await svc.from('spend_approvers').delete().eq('project_id', projectId));
      ok('budgets cleanup', await svc.from('budget_versions').delete().eq('project_id', projectId));
      ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    }
    await engineer.cleanup();
  }
});

test('JOB-E07-MRQ a project manager raises and sends a material request from the shared form bar', async ({ page }) => {
  const svc = serviceClient('JOB-E07-MRQ');
  const run = runId('e07-mrq');
  const org = need('organisation', await svc.from('organizations').insert({
    name: `E07 MRQ ${run}`, default_currency: 'USD', default_timezone: 'Asia/Jakarta', built_in_roles_enabled: true,
  }).select('id').single());
  const pm = await createJobRoleUser(svc, org.id, 'project_manager');

  try {
    const project = need('project', await svc.from('projects').insert({
      org_id: org.id, name: `${run} quay`, status: 'Ongoing Project', currency: 'USD', project_manager_id: pm.id,
    }).select('id, name').single());
    const wo = need('work order', await svc.from('work_orders').insert({
      org_id: org.id, project_id: project.id, wo_number: `WO-${run}`, title: 'Quay slab', status: 'Issued',
      order_value: 20_000, responsible_person_id: pm.id, issued_at: new Date().toISOString(),
      tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id, wo_number, title').single());
    ok('site location', await svc.from('stock_warehouses').insert({
      org_id: org.id, code: `SITE-${run}`, name: `Quay yard ${run}`, kind: 'site', project_id: project.id,
    }));
    const unit = need('unit', await svc.from('stock_units').insert({
      org_id: org.id, code: 'BAG', name: 'Bag', whole_only: false,
    }).select('id').single());
    const item = need('item', await svc.from('stock_items').insert({
      org_id: org.id, code: `CEM-${run}`, name: `Cement ${run}`, unit_id: unit.id,
    }).select('id, code, name').single());
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: org.id, project_id: project.id, item_code: 'CONC', description: 'Concrete', unit: 'bag', quantity: 20, rate: 10,
    }).select('id').single());
    ok('work order line', await svc.from('work_order_lines').insert({
      org_id: org.id, work_order_id: wo.id, boq_item_id: boq.id, quantity: 20,
    }));
    ok('allowance', await svc.from('boq_material_allowances').insert({
      org_id: org.id, boq_item_id: boq.id, item_id: item.id, planned_quantity: 20,
    }));
    ok('approval chain', await svc.from('approval_chain_steps').insert({
      org_id: org.id, position: 1, role: 'Admin', label: 'Admin check', only_over_plan: false,
    }));

    await pm.signIn(page);
    await page.goto('/material-requests/new');

    const bar = page.getByTestId('form-bar');
    const send = bar.getByRole('button', { name: 'Send for approval' });
    const reason = page.getByTestId('form-bar-reason');

    // 1. First paint: bar is visible, Send for approval is disabled and explains the first missing field.
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Save draft' })).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(reason).toHaveText('Choose a project first.');

    // 2. Step-by-step reason advances as each required field is filled.
    await pickComboboxOption(page, page, /^Project/, exactly(project.name), project.name);
    await expect(reason).toHaveText('Choose a work order.');
    await expect(send).toBeDisabled();

    await pickComboboxOption(page, page, /^Work order/, exactly(`${wo.wo_number} · ${wo.title}`));
    await expect(reason).toHaveText('Choose an item on every line.');
    await expect(send).toBeDisabled();

    await pickComboboxOption(page, page, /^Item/, new RegExp(item.name), item.code);
    await expect(reason).toHaveText('Enter a quantity on every line.');
    await expect(send).toBeDisabled();

    await page.getByLabel(/^Quantity/).fill('5');
    await expect(reason).toHaveCount(0);
    await expect(send).toBeEnabled();

    await page.getByLabel(/^Quantity/).press('Enter');
    await expect(send).toBeEnabled();
    await expect(page.getByLabel(/^Quantity/)).toHaveValue('5');
    expect(need('no implicit request', await svc.from('material_requests').select('id').eq('created_by', pm.id))).toHaveLength(0);

    // 3. Submit from the bar and verify the stored pending request.
    await send.click();
    await expect(page).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/);
    const requestId = page.url().split('/').pop() ?? '';
    await expect(page.getByText('Waiting for approval').first()).toBeVisible();

    const stored = need('stored request', await svc.from('material_requests').select('status, created_by').eq('id', requestId).single());
    expect(stored).toEqual({ status: 'pending', created_by: pm.id });
    const lines = need('stored lines', await svc.from('material_request_lines').select('item_id, quantity').eq('request_id', requestId));
    expect(lines.map((l) => ({ item_id: l.item_id, quantity: Number(l.quantity) }))).toEqual([{ item_id: item.id, quantity: 5 }]);
  } finally {
    removeJobOrganization(org.id);
    await pm.remove();
  }
});
