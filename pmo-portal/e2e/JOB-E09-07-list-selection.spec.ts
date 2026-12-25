// @e2e-isolation: self-isolated — owns its organisation, users, project, purchases and invoices and removes them after each journey.
import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { localePatch, overrideProfile } from './support/profile-override';
import { orgDay } from './support/orgDay';

type Db = ReturnType<typeof serviceClient>;
type Person = Awaited<ReturnType<typeof createJobRoleUser>>;

/** One organisation of its own with a client and a project; everything is removed after the journey. */
async function inOwnOrganization(journey: (own: { db: Db; tag: string; orgId: string; addPerson: (role: Parameters<typeof createJobRoleUser>[2]) => Promise<Person>; addProject: (managerId?: string) => Promise<{ clientId: string; projectId: string }> }) => Promise<void>) {
  const db = serviceClient('E09-07');
  const tag = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({ name: `Selection ${tag}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const people: Person[] = [];
  try {
    await journey({
      db, tag, orgId: org.id,
      addPerson: async (role) => { const person = await createJobRoleUser(db, org.id, role); people.unshift(person); return person; },
      addProject: async (managerId) => {
        const client = need('client', await db.from('companies').insert({ org_id: org.id, name: `Client ${tag}`, type: 'Client' }).select('id').single());
        const project = need('project', await db.from('projects').insert({ org_id: org.id, name: `Project ${tag}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: managerId, client_id: client.id }).select('id').single());
        return { clientId: client.id, projectId: project.id };
      },
    });
  } finally {
    removeJobOrganization(org.id);
    for (const person of people) await person.remove();
  }
}

test('project manager approves two purchases', async ({ page }) => {
  await inOwnOrganization(async ({ db, tag, orgId, addPerson, addProject }) => {
    const manager = await addPerson('project_manager');
    const requester = await addPerson('engineer');
    const { projectId } = await addProject(manager.id);
    const budget = need('budget', await db.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: 'Budget', version: 1, status: 'Draft', currency: 'USD' }).select('id').single());
    need('budget line', await db.from('budget_line_items').insert({ org_id: orgId, budget_version_id: budget.id, category: 'Materials', budgeted_amount: 100_000 }).select('id'));
    need('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', budget.id).select('id'));
    need('approver', await db.from('spend_approvers').insert({ org_id: orgId, project_id: projectId, profile_id: manager.id }).select('id'));
    const titles = [`Purchase A ${tag}`, `Purchase B ${tag}`];
    const purchases = need('purchases', await db.from('procurements').insert(titles.map((title) => ({ org_id: orgId, project_id: projectId, title, requested_by_id: requester.id, status: 'Requested', total_value: 1000, budget_category: 'Materials', currency: 'USD' }))).select('id'));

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
  });
});

test('Finance exports selected invoices', async ({ page }) => {
  await inOwnOrganization(async ({ db, tag, orgId, addPerson, addProject }) => {
    const finance = await addPerson('finance_officer');
    const { clientId, projectId } = await addProject();
    const codes = [`INV-A-${tag}`, `INV-B-${tag}`, `INV-C-${tag}`];
    const day = await orgDay(-1);
    need('invoices', await db.from('sales_invoices').insert(codes.map((code) => ({ org_id: orgId, project_id: projectId, customer_id: clientId, pmo_number: code, pmo_native: true, native_lines: [{ description: code, qty: 1, rate: 1000 }], invoice_date: day, erp_due_date: day, amount: 1000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', status: 'Unpaid', erp_outstanding_amount: 1000, approved_at: new Date().toISOString() }))).select('id'));

    await overrideProfile(page, localePatch('en'));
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
  });
});
