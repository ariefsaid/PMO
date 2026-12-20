// @e2e-isolation: self-isolated — owns its organisation, users, project, purchases and invoices and removes them after the journey.
import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { localePatch, overrideProfile } from './support/profile-override';
import { orgDay } from './support/orgDay';

test('project manager approves two purchases and Finance exports selected invoices', async ({ page }) => {
  const db = serviceClient('E09-07');
  const tag = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({ name: `Selection ${tag}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let requester: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let finance: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    requester = await createJobRoleUser(db, org.id, 'engineer');
    finance = await createJobRoleUser(db, org.id, 'finance_officer');
    const client = need('client', await db.from('companies').insert({ org_id: org.id, name: `Client ${tag}`, type: 'Client' }).select('id').single());
    const project = need('project', await db.from('projects').insert({ org_id: org.id, name: `Project ${tag}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id, client_id: client.id }).select('id').single());
    const budget = need('budget', await db.from('budget_versions').insert({ org_id: org.id, project_id: project.id, name: 'Budget', version: 1, status: 'Draft', currency: 'USD' }).select('id').single());
    need('budget line', await db.from('budget_line_items').insert({ org_id: org.id, budget_version_id: budget.id, category: 'Materials', budgeted_amount: 100_000 }).select('id'));
    need('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', budget.id).select('id'));
    need('approver', await db.from('spend_approvers').insert({ org_id: org.id, project_id: project.id, profile_id: manager.id }).select('id'));
    const titles = [`Purchase A ${tag}`, `Purchase B ${tag}`];
    const purchases = need('purchases', await db.from('procurements').insert(titles.map((title) => ({ org_id: org.id, project_id: project.id, title, requested_by_id: requester!.id, status: 'Requested', total_value: 1000, budget_category: 'Materials', currency: 'USD' }))).select('id'));
    const codes = [`INV-A-${tag}`, `INV-B-${tag}`, `INV-C-${tag}`];
    const day = await orgDay(-1);
    need('invoices', await db.from('sales_invoices').insert(codes.map((code) => ({ org_id: org.id, project_id: project.id, customer_id: client.id, pmo_number: code, pmo_native: true, native_lines: [{ description: code, qty: 1, rate: 1000 }], invoice_date: day, erp_due_date: day, amount: 1000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', status: 'Unpaid', erp_outstanding_amount: 1000, approved_at: new Date().toISOString() }))).select('id'));

    await overrideProfile(page, localePatch('en'));
    await manager.signIn(page);
    await page.goto('/procurement?view=table');
    for (const title of titles) await page.getByRole('checkbox', { name: `Select ${title}` }).click();
    const bar = page.getByRole('group', { name: '2 selected' });
    await bar.getByRole('button', { name: 'Approve', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Approve 2 procurements?' });
    await confirm.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect.poll(async () => {
      const result = await db.from('procurements').select('status').in('id', purchases.map((p) => p.id));
      return (result.data ?? []).filter((p) => p.status === 'Approved').length;
    }).toBe(2);

    await finance.signIn(page);
    await page.goto('/finance/receivables');
    for (const code of codes.slice(0, 2)) await page.getByRole('checkbox', { name: `Select ${code}` }).click();
    const selected = page.getByRole('group', { name: 'Selected records' });
    await expect(selected).toContainText('2 selected');
    const downloadPromise = page.waitForEvent('download');
    await selected.getByRole('button', { name: 'Export selected' }).click();
    const download = await downloadPromise;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile((await download.path())!);
    const contents = JSON.stringify(workbook.worksheets.map((sheet) => sheet.getSheetValues()));
    expect(contents).toContain(codes[0]);
    expect(contents).toContain(codes[1]);
    expect(contents).not.toContain(codes[2]);
  } finally {
    removeJobOrganization(org.id);
    if (finance) await finance.remove();
    if (requester) await requester.remove();
    if (manager) await manager.remove();
  }
});
