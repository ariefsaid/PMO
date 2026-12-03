// @e2e-isolation: serial — the three-way match is an organisation-wide switch; the spec turns it on for the run and restores the prior settings. It owns its purchases, the bill rows and the project, deleted in finally.
// #3232 — the Finance Officer walks the unpaid bills by status: the list names each purchase's bills held by the
// three-way match, waiting scheduled, or awaiting payment, and the status filter keeps only the asked kind.
// Goal oracle: the held purchase is named in words on the list and the held-only filter keeps exactly it.
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { orgDay } from '../support/orgDay';
import { roleJobUser } from '../support/roleJobUser';
import { addBuilderFilter, builderChip, builderFilter } from '../support/filter-builder';

test.setTimeout(180_000);

test('#3232 the finance officer reads each bill status on the payables list and filters to held', async ({ page }) => {
  const svc = serviceClient('#3232');
  const run = runId('p3232');
  const financeOfficer = await roleJobUser(svc, 'finance_officer', runId('p3232-fin'));
  let settingsBefore: Record<string, unknown> | null = null;
  let projectId = '';
  let heldId = '';
  let awaitingId = '';
  try {
    const prior = await svc.from('org_three_way_match_settings').select('*').eq('org_id', ORG_ID).maybeSingle();
    if (prior.error) throw new Error(`match settings read: ${prior.error.message}`);
    settingsBefore = prior.data;
    const admin = need('seed admin', await svc.from('profiles').select('id').eq('id', '00000000-0000-0000-0000-0000000000a2').single());
    ok('match on', await svc.from('org_three_way_match_settings').upsert({
      org_id: ORG_ID, enabled: true, quantity_tolerance_pct: 0, amount_tolerance_pct: 0,
      enabled_at: new Date().toISOString(), updated_by: admin.id, updated_at: new Date().toISOString(),
    }));

    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    const purchase = (id: string, title: string) => svc.from('procurements').insert({
      org_id: ORG_ID, id, code: `E2E-${id.slice(0, 8).toUpperCase()}`, title, project_id: projectId,
      requested_by_id: admin.id, status: 'Vendor Invoiced', total_value: 1000, approved_total_value: 1000,
      approved_by_id: admin.id, budget_category: 'Materials', currency: 'USD',
    });
    heldId = need('held purchase', await purchase(crypto.randomUUID(), `${run} held buy`).select('id').single()).id;
    awaitingId = need('awaiting purchase', await purchase(crypto.randomUUID(), `${run} clean buy`).select('id').single()).id;
    // A bill with no recorded match lines is held by the gate the moment the match is on (no_lines).
    ok('bill on the held purchase', await svc.from('procurement_invoices').insert({
      org_id: ORG_ID, procurement_id: heldId, status: 'Received', amount: 1000,
      invoice_date: await orgDay(), tax_treatment: 'exclusive', tax_amount: 0,
    }));

    await financeOfficer.signIn(page);
    await page.goto('/finance/payables');
    const table = page.getByRole('table', { name: /supplier invoices/i });
    const heldRow = table.getByRole('row', { name: new RegExp(`${run} held buy`, 'i') });
    const cleanRow = table.getByRole('row', { name: new RegExp(`${run} clean buy`, 'i') });
    await expect(heldRow).toBeVisible({ timeout: 20_000 });
    await expect(heldRow).toContainText('Held');
    await expect(cleanRow).toContainText('Awaiting payment');

    // The status filter keeps exactly the asked kind, and the URL owns the choice.
    await addBuilderFilter(page, 'Bill status', { option: 'Held' });
    await expect(heldRow).toBeVisible();
    await expect(cleanRow).not.toBeVisible();
    expect(new URL(page.url()).searchParams.get('status')).toBe('held');
    await expect(builderFilter(page, 'Bill status', 'Held')).toBeVisible();
    await builderChip(page, 'Bill status').click();
    await page.getByRole('menuitem', { name: 'Remove filter' }).click();
    await addBuilderFilter(page, 'Bill status', { option: 'Awaiting payment' });
    await expect(cleanRow).toBeVisible();
    await expect(heldRow).not.toBeVisible();
    await expect(builderFilter(page, 'Bill status', 'Awaiting payment')).toBeVisible();
  } finally {
    if (heldId) ok('held purchase cleanup', await svc.from('procurement_invoices').delete().eq('procurement_id', heldId));
    for (const id of [heldId, awaitingId]) if (id) ok('purchase cleanup', await svc.from('procurements').delete().eq('id', id));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    if (settingsBefore) ok('match settings restore', await svc.from('org_three_way_match_settings').update({
      enabled: settingsBefore.enabled as boolean,
      quantity_tolerance_pct: settingsBefore.quantity_tolerance_pct as number,
      amount_tolerance_pct: settingsBefore.amount_tolerance_pct as number,
      enabled_at: settingsBefore.enabled_at as string | null,
    }).eq('org_id', ORG_ID));
    else ok('match settings remove', await svc.from('org_three_way_match_settings').delete().eq('org_id', ORG_ID));
    await financeOfficer.cleanup();
  }
});
