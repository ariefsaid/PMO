// @e2e-isolation: self-isolated — owns an organisation, job logins and rental purchase.
import { test, expect } from '@playwright/test';
import { serviceClient, need, ok, runId } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';
import { pickComboboxOption, exactly, openPurchaseMenu } from './helpers';

test.setTimeout(180_000);

test('AC-VBJR-002 an equipment officer records a rental bill and a buyer reads it', async ({ page }) => {
  const db = serviceClient('vendor bill job roles');
  const orgId = crypto.randomUUID();
  const tag = runId('vendor-bill-role');
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let buyer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let adminId = '';
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    officer = await createJobRoleUser(db, orgId, 'equipment_officer');
    buyer = await createJobRoleUser(db, orgId, 'buyer');
    const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run: tag, displayName: 'Journey Admin' });
    adminId = admin.id;
    const adminClient = serviceClient('vendor bill fixture admin');
    ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('purchase types', await adminClient.rpc('set_purchase_types_enabled', { p_enabled: true }));
    // The buyer reads bills only inside the ordering-role audience; an Admin names it through the setting the screen uses (the organisation is removed at the end).
    ok('ordering roles', await adminClient.rpc('po_set_order_job_roles', { p_keys: ['buyer'] }));
    ok('match settings', await adminClient.rpc('set_three_way_match_settings', { p_enabled: true, p_quantity_tolerance_pct: 0, p_amount_tolerance_pct: 0 }));
    const rental = need('rental type', await db.from('purchase_types').select('id').eq('org_id', orgId).eq('is_rental', true).limit(1).single());
    const purchase = need('rental purchase', await db.from('procurements').insert({ org_id: orgId, title: tag, status: 'Vendor Invoiced', requested_by_id: adminId, purchase_type_id: rental.id, rental_from: '2026-11-01', rental_to: '2026-11-30' }).select('id').single());

    const vendor = need('hire vendor', await db.from('companies').insert({ org_id: orgId, name: `Hire ${tag}`, type: 'Vendor' }).select('id').single());
    const asset = need('rented asset', await db.from('equipment_assets').insert({ org_id: orgId, code: `000-${tag}`.slice(0, 40), name: 'Crane', default_unit: 'hours', ownership: 'rented' }).select('id').single());
    ok('rental term', await db.from('equipment_rental_terms').insert({ org_id: orgId, asset_id: asset.id, vendor_id: vendor.id, rate: 30000, basis: 'month', currency: 'IDR', rented_from: '2026-09-01', rented_to: '2026-09-30' }));

    // The officer finds the rental somebody else raised in their own list, and nobody else's ordinary purchase.
    ok('ordinary purchase', await db.from('procurements').insert({ org_id: orgId, title: `Ordinary ${tag}`, status: 'Ordered', requested_by_id: adminId }));
    await officer.signIn(page);
    await page.goto('/procurement');
    await expect(page.getByText(tag, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(`Ordinary ${tag}`)).toHaveCount(0);
    await page.goto(`/procurement/${purchase.id}`);
    await openPurchaseMenu(page);
    await page.getByRole('menuitem', { name: 'Supplier invoice', exact: true }).click();
    const form = page.getByTestId('form-create-vi');
    await form.getByTestId('vi-ref-input').fill(tag);
    await form.getByTestId('vi-amount-input').fill('12000');
    await form.getByTestId('vi-tax-treatment-select').selectOption('exclusive');
    await form.getByTestId('vi-tax-amount-input').fill('0');
    await form.getByTestId('btn-save-vi').click();
    await page.getByRole('dialog', { name: 'Record this supplier invoice?' }).getByRole('button', { name: 'Save supplier invoice' }).click();
    await expect.poll(async () => need('bill', await db.from('procurement_invoices').select('id').eq('procurement_id', purchase.id))).toHaveLength(1);
    await page.getByRole('tab', { name: /^Files/ }).click();
    const officerRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Invoice', exact: true }) });
    await expect(officerRow).toBeVisible();
    await officerRow.getByRole('button', { name: /Row actions/ }).click();
    await page.getByRole('menuitem', { name: 'Three-way match', exact: true }).click();
    await expect(page.getByTestId('bill-match')).toBeVisible();
    // The equipment rental check ("Check invoice") is the same job: the equipment officer must be able to run it.
    await page.goto('/equipment/availability');
    await page.getByRole('button', { name: 'Rental invoice check' }).click();
    await pickComboboxOption(page, page, /^Rented machine/, exactly(`000-${tag}`.slice(0, 40)), `000-${tag}`.slice(0, 40));
    await page.getByLabel('Invoice period from').fill('2026-09-01');
    await page.getByLabel('Invoice period to').fill('2026-09-30');
    await page.getByLabel('Vendor invoice amount').fill('30000.00');
    await page.getByRole('button', { name: 'Check invoice' }).click();
    const result = page.getByRole('region', { name: 'Check result' });
    await expect(result.getByText('The invoice matches the expected amount')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('You do not have permission to do that')).toHaveCount(0);
    await buyer.signIn(page);
    await page.goto(`/procurement/${purchase.id}/files`);
    const buyerRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Invoice', exact: true }) });
    await expect(buyerRow).toContainText(tag);
    await buyerRow.getByRole('button', { name: /Row actions/ }).click();
    await page.getByRole('menuitem', { name: 'Three-way match', exact: true }).click();
    await expect(page.getByTestId('bill-match')).toBeVisible();
  } finally {
    removeJobOrganization(orgId);
    for (const id of [officer?.id, buyer?.id, adminId].filter(Boolean)) ok('login cleanup', await db.auth.admin.deleteUser(id!));
  }
});

test('AC-VBJR-006 with prices hidden the equipment officer is shown prices and runs the rental invoice check', async ({ page }) => {
  const db = serviceClient('vendor bill job roles prices hidden');
  const orgId = crypto.randomUUID();
  const tag = runId('vendor-bill-hidden');
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let adminId = '';
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    officer = await createJobRoleUser(db, orgId, 'equipment_officer');
    const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run: tag, displayName: 'Journey Admin' });
    adminId = admin.id;
    const adminClient = serviceClient('vendor bill fixture admin');
    ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('hide prices', await adminClient.rpc('set_hide_prices_enabled', { p_enabled: true }));
    const vendor = need('hire vendor', await db.from('companies').insert({ org_id: orgId, name: `Hire ${tag}`, type: 'Vendor' }).select('id').single());
    const asset = need('rented asset', await db.from('equipment_assets').insert({ org_id: orgId, code: `000-${tag}`.slice(0, 40), name: 'Crane', default_unit: 'hours', ownership: 'rented' }).select('id').single());
    ok('rental term', await db.from('equipment_rental_terms').insert({ org_id: orgId, asset_id: asset.id, vendor_id: vendor.id, rate: 30000, basis: 'month', currency: 'IDR', rented_from: '2026-09-01', rented_to: '2026-09-30' }));

    await officer.signIn(page);
    await page.goto('/equipment/availability');
    await page.getByRole('button', { name: 'Rental invoice check' }).click();
    await pickComboboxOption(page, page, /^Rented machine/, exactly(`000-${tag}`.slice(0, 40)), `000-${tag}`.slice(0, 40));
    await page.getByLabel('Invoice period from').fill('2026-09-01');
    await page.getByLabel('Invoice period to').fill('2026-09-30');
    await page.getByLabel('Vendor invoice amount').fill('30000.00');
    await page.getByRole('button', { name: 'Check invoice' }).click();
    await expect(page.getByRole('region', { name: 'Check result' }).getByText('The invoice matches the expected amount')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('You do not have permission to do that')).toHaveCount(0);
  } finally {
    removeJobOrganization(orgId);
    for (const id of [officer?.id, adminId].filter(Boolean)) ok('login cleanup', await db.auth.admin.deleteUser(id!));
  }
});

test('AC-VBJR-005 a buyer the ordering setting does not name sees no bill', async ({ page }) => {
  const db = serviceClient('vendor bill job roles buyer outside');
  const orgId = crypto.randomUUID();
  const tag = runId('vendor-bill-outside');
  let buyer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let adminId = '';
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    buyer = await createJobRoleUser(db, orgId, 'buyer');
    const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run: tag, displayName: 'Journey Admin' });
    adminId = admin.id;
    const adminClient = serviceClient('vendor bill fixture admin');
    ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('purchase types', await adminClient.rpc('set_purchase_types_enabled', { p_enabled: true }));
    ok('ordering roles', await adminClient.rpc('po_set_order_job_roles', { p_keys: ['storekeeper'] }));
    const rental = need('rental type', await db.from('purchase_types').select('id').eq('org_id', orgId).eq('is_rental', true).limit(1).single());
    const purchase = need('rental purchase', await db.from('procurements').insert({ org_id: orgId, title: tag, status: 'Vendor Invoiced', requested_by_id: adminId, purchase_type_id: rental.id, rental_from: '2026-11-01', rental_to: '2026-11-30' }).select('id').single());
    ok('bill', await adminClient.rpc('create_procurement_invoice', { p_procurement_id: purchase.id, p_status: 'Received', p_invoice_date: '2026-11-15', p_reference_number: tag, p_amount: 12000, p_tax_treatment: 'exclusive', p_tax_amount: 0 }));

    await buyer.signIn(page);
    await page.goto(`/procurement/${purchase.id}/files`);
    await expect(page.getByTestId('procurement-no-access')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(tag)).toHaveCount(0);
  } finally {
    removeJobOrganization(orgId);
    for (const id of [buyer?.id, adminId].filter(Boolean)) ok('login cleanup', await db.auth.admin.deleteUser(id!));
  }
});
