// @e2e-isolation: self-isolated — owns a disposable organisation (hide-prices ON, set as an Admin would), its logins, project, work order, check and rate catalogue; the whole organisation and logins are removed in finally.
// JOB-LEN (AC-LEN-004, Lead Engineer): in an organisation that hides prices, the Lead Engineer checks a draft work order's contract lines
// against the unit-rate catalogue (Daftar tarif): the rate is shown, and the check comment recorded on the task is still there after a reload.
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';

test.setTimeout(180_000);

test('AC-LEN-004 a Lead Engineer sees the catalogue rate in a hide-prices organisation and keeps the check comment', async ({ page }) => {
  const db = serviceClient('JOB-LEN lead engineer');
  const orgId = crypto.randomUUID();
  const run = runId('lead-eng');
  const check = `${run} check contract lines against the rate catalogue`;
  const comment = 'Contract lines match the catalogue rates; one rate to confirm with the client.';
  let lead: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let adminId = '';
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
    lead = await createJobRoleUser(db, orgId, 'lead_engineer');
    const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run, displayName: 'Journey Admin' });
    adminId = admin.id;
    // The organisation hides prices from requesters, set as an Admin does it in Administration.
    const adminClient = serviceClient('JOB-LEN fixture admin');
    ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('hide prices', await adminClient.rpc('set_hide_prices_enabled', { p_enabled: true }));

    const projectId = crypto.randomUUID();
    ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }));
    const woId = need('draft work order', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} site works`, status: 'Draft', order_value: 150_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single()).id as string;
    ok('contract line', await db.from('boq_items').insert({ org_id: orgId, project_id: projectId, item_code: `${run}-L1`, description: 'Pipe laying', unit: 'm', quantity: 100, rate: 120 }));
    const itemId = need('catalogue item', await db.from('rate_catalogue_items').insert({ org_id: orgId, project_id: projectId, item_code: `${run}-RATE`, description: 'Pipe laying rate', unit: 'm' }).select('id').single()).id as string;
    const variantId = need('catalogue variant', await db.from('rate_catalogue_variants').insert({ org_id: orgId, project_id: projectId, name: 'Standard' }).select('id').single()).id as string;
    ok('catalogue rate', await db.from('rate_catalogue_rates').insert({ org_id: orgId, item_id: itemId, variant_id: variantId, rate: 120, effective_from: '2026-01-01' }));
    ok('check task', await db.from('tasks').insert({ org_id: orgId, project_id: projectId, work_order_id: woId, name: check, status: 'To Do', assignee_id: lead.id, end_date: '2026-12-10' }));

    await lead.signIn(page);

    // the draft work order, then the unit-rate catalogue: the rate is shown to the Lead Engineer
    await page.goto(`/work-orders/${woId}`);
    await expect(page.getByText(`${run} site works`).first()).toBeVisible({ timeout: 30_000 });
    await page.goto(`/projects/${projectId}/contract`);
    await page.getByRole('button', { name: 'Rate catalogue', exact: true }).click();
    const catalogue = page.getByRole('region', { name: 'Rate catalogue' });
    await expect(catalogue.getByRole('rowheader', { name: `${run}-RATE Pipe laying rate` })).toBeVisible({ timeout: 30_000 });
    await expect(catalogue.getByRole('cell', { name: /120/ })).toBeVisible();

    // the check comment recorded on the task is still there after a reload
    await page.goto('/my-tasks');
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: check })).toBeVisible({ timeout: 30_000 });
    await main.getByRole('button', { name: new RegExp(`Comments.*${check}`) }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Add a comment').fill(comment);
    await drawer.getByRole('button', { name: 'Post comment' }).click();
    await expect(drawer.getByText(comment)).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await page.getByRole('main').getByRole('button', { name: new RegExp(`Comments.*${check}`) }).click();
    await expect(page.getByRole('dialog').getByText(comment)).toBeVisible({ timeout: 20_000 });
  } finally {
    removeJobOrganization(orgId);
    for (const id of [lead?.id, adminId].filter(Boolean)) ok('login cleanup', await db.auth.admin.deleteUser(id!));
  }
});
