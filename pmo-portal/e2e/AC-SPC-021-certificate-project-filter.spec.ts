// @e2e-isolation: self-isolated — owns a disposable organisation, job logins, 65+ projects and subcontract purchase orders; removes the organisation and deletes its logins in finally.
/**
 * AC-SPC-021 — a Project Manager opening New certificate while hide-prices is active
 * searches across more than 64 own projects, finds a title-only match in the later sorted
 * project chunk via masked views, never sees a matching PO from an unmanaged project, and
 * can select the scoped PO to prepare a certificate.
 */
import { test, expect } from '@playwright/test';
import { serviceClient, need, ok, runId } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';
import { exactly } from './helpers';

test.setTimeout(180_000);

const OWN_PROJECT_COUNT = 65;
const FIRST_CHUNK_SIZE = 64;

test('AC-SPC-021 a Project Manager with hide-prices active finds a title-only match past 64 projects and excludes unmanaged projects', async ({ page }) => {
  const db = serviceClient('certificate project filter');
  const orgId = crypto.randomUUID();
  const tag = runId('cert-po-filter');
  const searchTerm = `LatChunk-${tag}`;
  const targetPoNumber = `PO-TGT-${tag}`;
  const targetTitle = `Subcontract ${searchTerm} target`;
  const otherOwnPoNumber = `PO-OWN-${tag}`;
  const otherOwnTitle = `Unrelated own subcontract ${tag}`;
  const excludedPoNumber = `PO-EXC-${tag}`;
  const excludedTitle = `Subcontract ${searchTerm} excluded`;

  let pm: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let otherPm: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let admin: Awaited<ReturnType<typeof jobRoleUser>> | undefined;

  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    pm = await createJobRoleUser(db, orgId, 'project_manager');
    otherPm = await createJobRoleUser(db, orgId, 'project_manager');
    admin = await jobRoleUser({
      jobRole: 'administrator',
      role: 'Admin',
      org: orgId,
      service: db,
      run: tag,
      displayName: 'Journey Admin',
    });
    const adminId = admin.id;

    const adminClient = serviceClient('certificate filter fixture admin');
    ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
    ok('hide prices', await adminClient.rpc('set_hide_prices_enabled', { p_enabled: true }));

    // Sorted UUIDs mirror SubcontractCertificates.tsx so the target project sits in scopes[1] (index 64).
    const ownProjectIds = Array.from({ length: OWN_PROJECT_COUNT }, () => crypto.randomUUID()).sort();
    const firstChunkProjectId = ownProjectIds[0];
    const laterChunkProjectId = ownProjectIds[FIRST_CHUNK_SIZE];
    const unmanagedProjectId = crypto.randomUUID();

    const vendor = need('certificate filter vendor', await db.from('companies').insert({
      org_id: orgId,
      name: `Filter vendor ${tag}`,
      type: 'Vendor',
    }).select('id').single());
    const vendorId = vendor.id as string;

    const ownProjectRows = ownProjectIds.map((id, i) => ({
      id,
      org_id: orgId,
      name: `Filter project ${String(i + 1).padStart(2, '0')} ${tag}`,
      status: 'Ongoing Project',
      currency: 'IDR',
      project_manager_id: pm!.id,
    }));
    ok('own projects', await db.from('projects').insert(ownProjectRows));
    ok('unmanaged project', await db.from('projects').insert({
      id: unmanagedProjectId,
      org_id: orgId,
      name: `Unmanaged filter project ${tag}`,
      status: 'Ongoing Project',
      currency: 'IDR',
      project_manager_id: otherPm.id,
    }));

    const firstChunkWoId = crypto.randomUUID();
    const laterChunkWoId = crypto.randomUUID();
    const unmanagedWoId = crypto.randomUUID();
    ok('work orders', await db.from('work_orders').insert([
      { id: firstChunkWoId, org_id: orgId, project_id: firstChunkProjectId, title: `Own WO ${tag}`, order_value: 0, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 0 },
      { id: laterChunkWoId, org_id: orgId, project_id: laterChunkProjectId, title: `Target WO ${tag}`, order_value: 0, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 0 },
      { id: unmanagedWoId, org_id: orgId, project_id: unmanagedProjectId, title: `Excluded WO ${tag}`, order_value: 0, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 0 },
    ]));

    const firstChunkPurchaseId = crypto.randomUUID();
    const targetPurchaseId = crypto.randomUUID();
    const excludedPurchaseId = crypto.randomUUID();
    ok('subcontract procurements', await db.from('procurements').insert([
      {
        id: firstChunkPurchaseId, org_id: orgId, project_id: firstChunkProjectId, title: otherOwnTitle,
        status: 'Ordered', currency: 'IDR', total_value: 1200, approved_total_value: 1200,
        requested_by_id: pm.id, approved_by_id: adminId, amount_approved_by_id: adminId,
        budget_category: 'Subcontractors', vendor_id: vendorId, is_subcontract: true,
      },
      {
        id: targetPurchaseId, org_id: orgId, project_id: laterChunkProjectId, title: targetTitle,
        status: 'Ordered', currency: 'IDR', total_value: 1200, approved_total_value: 1200,
        requested_by_id: pm.id, approved_by_id: adminId, amount_approved_by_id: adminId,
        budget_category: 'Subcontractors', vendor_id: vendorId, is_subcontract: true,
      },
      {
        id: excludedPurchaseId, org_id: orgId, project_id: unmanagedProjectId, title: excludedTitle,
        status: 'Ordered', currency: 'IDR', total_value: 1200, approved_total_value: 1200,
        requested_by_id: otherPm.id, approved_by_id: adminId, amount_approved_by_id: adminId,
        budget_category: 'Subcontractors', vendor_id: vendorId, is_subcontract: true,
      },
    ]));

    ok('issued purchase orders', await db.from('purchase_orders').insert([
      { id: crypto.randomUUID(), org_id: orgId, procurement_id: firstChunkPurchaseId, status: 'Issued', amount: 1200, currency: 'IDR', po_number: otherOwnPoNumber, work_order_id: firstChunkWoId },
      { id: crypto.randomUUID(), org_id: orgId, procurement_id: targetPurchaseId, status: 'Issued', amount: 1200, currency: 'IDR', po_number: targetPoNumber, work_order_id: laterChunkWoId },
      { id: crypto.randomUUID(), org_id: orgId, procurement_id: excludedPurchaseId, status: 'Issued', amount: 1200, currency: 'IDR', po_number: excludedPoNumber, work_order_id: unmanagedWoId },
    ]));

    const maskedProcurementResponses: Array<{ url: URL; status: number }> = [];
    const maskedPoResponses: Array<{ url: URL; status: number }> = [];
    page.on('response', (response) => {
      const rawUrl = response.url();
      if (!rawUrl.includes('/rest/v1/')) return;
      const parsed = new URL(rawUrl);
      if (parsed.pathname.endsWith('/procurements_masked')) {
        maskedProcurementResponses.push({ url: parsed, status: response.status() });
      } else if (parsed.pathname.endsWith('/purchase_orders_masked')) {
        maskedPoResponses.push({ url: parsed, status: response.status() });
      }
    });

    await pm.signIn(page);
    await page.goto('/subcontract-certificates');
    await page.getByRole('button', { name: 'New certificate' }).first().click();

    const dialog = page.getByRole('dialog', { name: 'New certificate' });
    await expect(dialog).toBeVisible({ timeout: 15_000 });

    const trigger = dialog.getByRole('combobox', { name: /^Subcontract purchase order/ });
    await expect(trigger).toBeVisible({ timeout: 15_000 });
    await trigger.click();

    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible({ timeout: 30_000 });
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(searchTerm);

    const targetOption = listbox.getByRole('option', { name: exactly(targetPoNumber) });
    await expect(targetOption).toBeVisible({ timeout: 30_000 });
    await expect(targetOption).toContainText(targetTitle);
    await expect(listbox.getByRole('option', { name: exactly(excludedPoNumber) })).toHaveCount(0);
    await expect(listbox.getByRole('option', { name: exactly(excludedTitle) })).toHaveCount(0);
    await expect(listbox.getByRole('option', { name: exactly(otherOwnPoNumber) })).toHaveCount(0);
    await expect(listbox.getByRole('option')).toHaveCount(1);

    await targetOption.click();
    await expect(listbox).toBeHidden({ timeout: 10_000 });
    await expect(trigger).toContainText(targetPoNumber);
    await expect(trigger).toContainText(targetTitle);

    await dialog.getByLabel('Month').fill('2026-03');
    await expect(dialog.getByRole('button', { name: 'Prepare certificate' })).toBeEnabled();

    expect(maskedProcurementResponses.length).toBeGreaterThan(0);
    expect(maskedPoResponses.length).toBeGreaterThan(0);
    for (const entry of [...maskedProcurementResponses, ...maskedPoResponses]) {
      expect(entry.status, `${entry.url.pathname} failed`).toBeGreaterThanOrEqual(200);
      expect(entry.status, `${entry.url.pathname} failed`).toBeLessThan(300);
      expect(entry.url.search).not.toContain(unmanagedProjectId);
    }

    expect(maskedProcurementResponses.some((entry) => (
      (entry.url.searchParams.get('title') ?? '').includes(searchTerm)
      && (entry.url.searchParams.get('project_id') ?? '').includes(laterChunkProjectId)
    ))).toBe(true);

    expect(maskedPoResponses.some((entry) => (
      (entry.url.searchParams.get('select') ?? '').includes('procurements_masked')
      && (entry.url.searchParams.get('procurements.project_id') ?? '').includes(laterChunkProjectId)
    ))).toBe(true);

    for (const entry of maskedPoResponses) {
      const select = entry.url.searchParams.get('select') ?? '';
      expect(select).not.toMatch(/\b(total_value|approved_total_value|amount)\b/);
    }
  } finally {
    removeJobOrganization(orgId);
    for (const cleanup of [pm?.remove, otherPm?.remove, admin?.cleanup]) {
      if (cleanup) await cleanup();
    }
  }
});
