// @e2e-isolation: self-isolated — a throwaway organisation of its own (chain, cut-off, stand-in, pin, project, work order, site location, item, requests, the people of each role); the whole organisation is removed in finally.
// Scope 3.5.5 / 3.5.6 on screen as the job roles: the Administrator sets the daily cut-off, a material coordinator names a stand-in while away,
// and the project manager pins a step of the chain to one named person on the project.
import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { visibleToast } from './helpers';
import { runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, orgProject, stockItem, warehouse } from './support/scopeStock';

test.setTimeout(240_000);

async function base(run: string) {
  const svc = serviceClient('JOB-SC-3.5.5');
  const org = await scopeOrg(svc, run);
  const admin = await org.user('administrator');
  const adminDb = await clientFor(admin);
  const fx = await orgProject(svc, org.id, run, ['Piping']);
  const site = await warehouse(svc, org.id, `S${run.slice(-5)}`, 'site', fx.projectId);
  const item = await stockItem(svc, org.id, `ITM${run.slice(-6)}`);
  const chain = await adminDb.rpc('mrq_set_chain', { p_steps: [{ role: 'Engineer', job_role: 'material_coordinator', label: 'Stock check', only_over_plan: false }] });
  if (chain.error) throw new Error('chain: ' + chain.error.message);
  return { svc, org, admin, adminDb, fx, wo: fx.workOrders[0], site, item };
}

async function submitRequest(requester: Awaited<ReturnType<typeof clientFor>>, woId: string, siteId: string, itemId: string) {
  const draft = await requester.rpc('mrq_save_draft', { p_request_id: null, p_header: { work_order_id: woId, needed_by: inDays(5), to_warehouse_id: siteId }, p_lines: [{ item_id: itemId, quantity: '3' }], p_client_request_id: randomUUID() });
  if (draft.error) throw new Error('draft: ' + draft.error.message);
  const sub = await requester.rpc('mrq_submit', { p_request_id: draft.data, p_client_request_id: randomUUID() });
  if (sub.error) throw new Error('submit: ' + sub.error.message);
  return draft.data as string;
}

const fillNeededBy = async (page: Page, day: string) => page.getByLabel('Needed by').fill(day);

test('JOB-SC-3.5.5 a request needed tomorrow is refused after the daily cut-off the Administrator set; one needed later goes', async ({ page }) => {
  const run = runId('sc3555');
  const { svc, org, admin, fx, wo, item } = await base(run);
  try {
    const requester = await org.user('site_supervisor');
    // The Administrator sets the cut-off to one minute past midnight: every request needed tomorrow is already late.
    await admin.signIn(page);
    await page.goto('/material-requests/settings');
    await page.getByLabel('Time').fill('00:01');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(visibleToast(page, 'Cut-off saved')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await svc.from('material_request_settings').select('cutoff_time').eq('org_id', org.id).single()).data?.cutoff_time, { timeout: 20_000 }).toMatch(/^00:01/);

    await requester.signIn(page);
    await page.goto('/material-requests/new');
    await page.getByRole('combobox', { name: 'Project' }).click();
    await page.getByRole('option', { name: new RegExp(fx.name) }).click();
    await page.getByRole('combobox', { name: 'Work order' }).click();
    await page.getByRole('option', { name: new RegExp(wo.number) }).click();
    await page.getByLabel('Deliver to').selectOption({ index: 1 });
    await page.getByLabel('Item').selectOption({ label: `${item.code} · ${item.name}` });
    await page.getByLabel(/^Quantity/).fill('3');
    await fillNeededBy(page, inDays(1));
    await page.getByRole('button', { name: 'Send for approval' }).click();
    await expect(page.getByText(/00:01/).first()).toBeVisible({ timeout: 20_000 }); // refused: the cut-off time is named
    await expect(page).toHaveURL(/\/material-requests\/new/);
    await fillNeededBy(page, inDays(3));
    await page.getByRole('button', { name: 'Send for approval' }).click();
    await expect(page).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  } finally {
    await org.drop();
  }
});

test('JOB-SC-3.5.6 a coordinator who is away names a stand-in on screen and the stand-in decides the step in their place', async ({ page }) => {
  const run = runId('sc3556');
  const { org, wo, site, item } = await base(run);
  try {
    const away = await org.user('material_coordinator', 'away');
    const standIn = await org.user('site_supervisor', 'standin');
    const requester = await org.user('engineer', 'requester');
    await away.signIn(page);
    await page.goto('/material-requests/settings');
    const who = page.getByRole('combobox', { name: 'Person who is away' });
    if (await who.isVisible().catch(() => false)) await who.selectOption({ label: `${run} away` });
    await page.getByRole('combobox', { name: 'Stand-in', exact: true }).selectOption({ label: `${run} standin` });
    await page.getByLabel('From').fill(inDays(-1));
    await page.getByLabel('To').fill(inDays(3));
    await page.getByRole('button', { name: 'Add stand-in' }).click();
    await expect(page.getByTestId('stand-in-row')).toContainText(`${run} standin`, { timeout: 20_000 });

    const requestId = await submitRequest(await clientFor(requester), wo.id, site.id, item.id);
    await standIn.signIn(page);
    await page.goto('/material-requests');
    await page.getByRole('tab', { name: /Waiting for me/ }).click();
    await expect(page.getByText(wo.number).first()).toBeVisible({ timeout: 20_000 });
    await page.goto(`/material-requests/${requestId}`);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByTestId('mrq-chain')).toContainText(/approved/i, { timeout: 20_000 });
  } finally {
    await org.drop();
  }
});

test('JOB-SC-3.5.6 the project manager pins a step to one named coordinator: the other coordinator cannot decide it', async ({ page }) => {
  const run = runId('sc3557');
  const { svc, org, fx, wo, site, item } = await base(run);
  try {
    const pm = await org.user('project_manager');
    const named = await org.user('material_coordinator', 'named');
    const other = await org.user('material_coordinator', 'other');
    const requester = await org.user('engineer', 'requester');
    await svc.from('projects').update({ project_manager_id: pm.id }).eq('id', fx.projectId).throwOnError();
    await pm.signIn(page);
    await page.goto(`/projects/${fx.projectId}`);
    const pins = page.getByTestId('project-approval-pins');
    const details = page.getByRole('button', { name: 'Project details' });
    await expect(pins.or(details)).toBeVisible({ timeout: 30_000 });
    if (!(await pins.isVisible().catch(() => false)) && (await details.isVisible().catch(() => false))) await details.click();
    await expect(pins).toBeVisible({ timeout: 30_000 });
    await pins.getByLabel(/Step 1: Stock check/).selectOption({ label: `${run} named` });
    await pins.getByRole('button', { name: 'Save' }).click();
    await expect(pins).toContainText(`Pinned to ${run} named`, { timeout: 20_000 });

    const requestId = await submitRequest(await clientFor(requester), wo.id, site.id, item.id);
    await other.signIn(page);
    await page.goto(`/material-requests/${requestId}`);
    await expect(page.getByTestId('mrq-chain')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
    await named.signIn(page);
    await page.goto(`/material-requests/${requestId}`);
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible({ timeout: 20_000 });
  } finally {
    await org.drop();
  }
});
