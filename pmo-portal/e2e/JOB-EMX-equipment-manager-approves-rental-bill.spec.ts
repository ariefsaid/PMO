// @e2e-isolation: self-isolated — owns an organisation, job logins and a rental purchase.
import { test, expect } from '@playwright/test';
import { serviceClient, need, ok, runId } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';

test.setTimeout(180_000);

// AC-EMX-001 (2908): the equipment manager approves the three-way match exception on a held rental bill that an
// equipment officer recorded; the bill then shows the exception as approved.
test('AC-EMX-001 an equipment manager approves the held rental bill an equipment officer recorded', async ({ page }) => {
  const db = serviceClient('equipment manager rental exception');
  const orgId = crypto.randomUUID();
  const tag = runId('emx');
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  const loginIds: string[] = [];
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    manager = await createJobRoleUser(db, orgId, 'equipment_manager');
    const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run: tag, displayName: 'Journey Admin' });
    const officer = await jobRoleUser({ jobRole: 'equipment_officer', role: 'Engineer', org: orgId, service: db, displayName: 'Journey Equipment Officer' });
    loginIds.push(admin.id, officer.id);
    const adminClient = serviceClient('emx fixture admin');
    ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('purchase types', await adminClient.rpc('set_purchase_types_enabled', { p_enabled: true }));
    ok('match settings', await adminClient.rpc('set_three_way_match_settings', { p_enabled: true, p_quantity_tolerance_pct: 0, p_amount_tolerance_pct: 0 }));
    const rental = need('rental type', await db.from('purchase_types').select('id').eq('org_id', orgId).eq('is_rental', true).limit(1).single());
    const purchase = need('rental purchase', await db.from('procurements').insert({ org_id: orgId, title: tag, status: 'Vendor Invoiced', requested_by_id: admin.id, purchase_type_id: rental.id, rental_from: '2026-11-01', rental_to: '2026-11-30' }).select('id').single());
    // The equipment officer records the rental vendor's bill (no match lines yet, so the match holds it).
    const officerClient = serviceClient('emx fixture officer');
    ok('officer sign-in', await officerClient.auth.signInWithPassword({ email: officer.email, password: officer.password }));
    const bill = need('bill', await officerClient.rpc('create_procurement_invoice', { p_procurement_id: purchase.id, p_status: 'Received', p_invoice_date: '2026-11-15', p_reference_number: tag, p_amount: 12000, p_tax_treatment: 'exclusive', p_tax_amount: 0 }));

    await installJobTap(page);
    await manager.signIn(page);
    await page.goto(`/procurement/${purchase.id}/files`);
    const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Invoice', exact: true }) });
    await expect(row).toContainText(tag, { timeout: 20_000 });
    await row.getByRole('button', { name: /Row actions/ }).click();
    await page.getByRole('menuitem', { name: 'Three-way match', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: /Three-way match/ });
    await expect(drawer.getByText('Held', { exact: true })).toBeVisible();
    await drawer.getByRole('button', { name: 'Approve exception' }).click();
    const confirm = page.getByRole('dialog', { name: /Approve an exception for/ });
    await confirm.getByLabel('Reason').fill('Hours confirmed against the site log');
    await expectJobEvents(page, 'CF-AP-3', ['user_job_started']);
    await confirm.getByRole('button', { name: 'Approve exception' }).click();
    await expect(drawer.getByTestId('bill-match-exception')).toContainText('Hours confirmed against the site log', { timeout: 20_000 });
    await expect.poll(async () => need('exception', await db.from('bill_match_exceptions').select('approved_by').eq('invoice_id', (bill as { id: string }).id)))
      .toEqual([{ approved_by: manager.id }]);
    await expectJobEvents(page, 'CF-AP-3', ['user_job_started', 'user_job_done']);
  } finally {
    removeJobOrganization(orgId);
    for (const id of [manager?.id, ...loginIds].filter(Boolean)) ok('login cleanup', await db.auth.admin.deleteUser(id!));
  }
});
