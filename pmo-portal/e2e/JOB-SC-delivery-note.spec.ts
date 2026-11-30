// @e2e-isolation: self-isolated — a throwaway organisation of its own (settings, terminology, project, work order, site location, item, request, the people of each role); the whole organisation is removed in finally.
// Scope 3.5.10 / 3.5.11 on screen as the job roles. The Administrator sets the signature blocks of the delivery note and MP's own word for it.
// A site supervisor's request is approved by the material coordinator; the storekeeper opens the delivery note generated from it: MP's name, the items, the signature blocks.
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { visibleToast } from './helpers';
import { runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, orgProject, receive, stockItem, warehouse } from './support/scopeStock';

test.setTimeout(240_000);

test('JOB-SC-3.5.10 the storekeeper prints the delivery note of an approved request, under MP\'s own name for it and with the signature blocks the Administrator set', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.5.10');
  const run = runId('sc3510');
  const org = await scopeOrg(svc, run);
  try {
    const admin = await org.user('administrator');
    const supervisor = await org.user('site_supervisor');
    const coordinator = await org.user('material_coordinator');
    const storekeeper = await org.user('storekeeper');
    const adminDb = await clientFor(admin);
    const fx = await orgProject(svc, org.id, run, ['Piping']);
    const wo = fx.workOrders[0];
    const site = await warehouse(svc, org.id, `S${run.slice(-5)}`, 'site', fx.projectId);
    const item = await stockItem(svc, org.id, `ITM${run.slice(-6)}`);
    await receive(adminDb, site.id, item.id, '50');
    const chain = await adminDb.rpc('mrq_set_chain', { p_steps: [{ role: 'Engineer', job_role: 'material_coordinator', label: 'Stock check', only_over_plan: false }] });
    if (chain.error) throw new Error('chain: ' + chain.error.message);

    // The Administrator names the signature blocks and gives the delivery note MP's own name.
    await admin.signIn(page);
    await page.goto('/material-requests/settings');
    await page.getByTestId('signature-block-input-0').getByRole('textbox').fill('Disiapkan oleh');
    await page.getByTestId('signature-block-input-1').getByRole('textbox').fill('Dikirim oleh');
    await page.getByTestId('signature-block-input-2').getByRole('textbox').fill('Diterima oleh');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(visibleToast(page, 'Delivery note settings saved')).toBeVisible({ timeout: 20_000 });
    await page.goto('/administration/terminology');
    const row = page.getByTestId('term-row-deliveryNote-en');
    await row.getByLabel('Singular').fill('Surat Jalan');
    await row.getByLabel('Plural').fill('Surat Jalan');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(visibleToast(page, 'Terminology saved')).toBeVisible({ timeout: 20_000 });

    // The site supervisor asks for material; the material coordinator approves it.
    const reqDb = await clientFor(supervisor);
    const draft = await reqDb.rpc('mrq_save_draft', { p_request_id: null, p_header: { work_order_id: wo.id, needed_by: inDays(5), to_warehouse_id: site.id }, p_lines: [{ item_id: item.id, quantity: '4' }], p_client_request_id: randomUUID() });
    if (draft.error) throw new Error('draft: ' + draft.error.message);
    const sub = await reqDb.rpc('mrq_submit', { p_request_id: draft.data, p_client_request_id: randomUUID() });
    if (sub.error) throw new Error('submit: ' + sub.error.message);
    await coordinator.signIn(page);
    await page.goto(`/material-requests/${draft.data}`);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });

    // The storekeeper opens the delivery note generated from it.
    await storekeeper.signIn(page);
    await page.goto(`/material-requests/${draft.data}/delivery-note`);
    const note = page.getByTestId('delivery-note-page');
    await expect(note).toBeVisible({ timeout: 30_000 });
    await expect(note).toContainText('Surat Jalan');
    await expect(note).toContainText(item.code);
    await expect(note).toContainText(wo.number);
    for (const block of ['Disiapkan oleh', 'Dikirim oleh', 'Diterima oleh']) await expect(note).toContainText(block);
  } finally {
    await org.drop();
  }
});
