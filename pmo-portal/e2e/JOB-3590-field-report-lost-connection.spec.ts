// @e2e-isolation: self-isolated — creates its own uniquely-named project, work order and contract line each run and deletes them (and the report) afterwards; touches no shared seed row.
/**
 * #3590 — a foreman's phone loses its connection while a field report is written and sent.
 * 1. Save draft while offline says at once that the device is offline and that the text is kept on the device; the
 *    save then lands when the connection is back.
 * 2. Starting and sending a report both reach the server, but the reply never arrives. Each is tried again.
 * 3. (#3904) The phone goes offline as a report is sent. The report stays on the screen with a notice that the send is
 *    not confirmed, and the page shows it as sent when the connection is back.
 * Goal oracle: the server holds exactly one report for the work order, sent exactly once, with the typed quantity.
 * The photo ROW is written by the service role, as in AC-DSR-013: CI runs with Storage disabled.
 */
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { signIn, requireServiceRoleKey, pickComboboxOption, exactly } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const VITE_ENV = loadEnv('development', process.cwd(), 'VITE_');
const SUPABASE_URL = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_URL ?? VITE_ENV.VITE_SUPABASE_URL,
);

test.setTimeout(120_000);
test.use({ viewport: { width: 390, height: 844 } });

let admin: SupabaseClient | undefined;
let projectId = '';
let workOrderId = '';
let tag = '';

const must = <R extends { data: unknown; error: { message: string } | null }>(step: string, r: R): NonNullable<R['data']> => {
  if (r.error || r.data === null || r.data === undefined) throw new Error(`JOB-3590 ${step}: ${r.error?.message ?? 'no data'}`);
  return r.data;
};
const done = (step: string, e: { message: string } | null) => { if (e) throw new Error(`JOB-3590 ${step}: ${e.message}`); };

test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('JOB-3590 needs SUPABASE_SERVICE_ROLE_KEY — run it via scripts/e2e-local.sh, which exports it');
  admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
  tag = `JOB-3590 ${Date.now()}-${test.info().workerIndex}`;
  projectId = must('project', await admin.from('projects').insert({ org_id: ORG_ID, name: tag, status: 'Ongoing Project' }).select('id').single()).id;
  workOrderId = must('work order', await admin.from('work_orders').insert({
    org_id: ORG_ID, project_id: projectId, title: `${tag} pipe run`, status: 'Issued', order_value: 10000, tax_treatment: 'exclusive', tax_amount: 0,
  }).select('id').single()).id;
  const boq = must('contract line', await admin.from('boq_items').insert({
    org_id: ORG_ID, project_id: projectId, item_code: 'W-1', description: 'Weld joints', unit: 'm', quantity: 100, rate: 5,
  }).select('id').single());
  done('allocation', (await admin.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: workOrderId, boq_item_id: boq.id, quantity: 100 })).error);
});

test.afterEach(async () => {
  if (!admin || !projectId) return;
  // Report children (lines, photos, history) go by ON DELETE CASCADE.
  done('cleanup reports', (await admin.from('daily_site_reports').delete().eq('project_id', projectId)).error);
  if (workOrderId) done('cleanup allocations', (await admin.from('work_order_lines').delete().eq('work_order_id', workOrderId)).error);
  done('cleanup contract lines', (await admin.from('boq_items').delete().eq('project_id', projectId)).error);
  done('cleanup work orders', (await admin.from('work_orders').delete().eq('project_id', projectId)).error);
  done('cleanup project', (await admin.from('projects').delete().eq('id', projectId)).error);
  projectId = ''; workOrderId = '';
});

const reports = async () => must('reports read', await admin!.from('daily_site_reports')
  .select('id, status, progress:dsr_progress_lines(quantity), events:dsr_events(action)').eq('work_order_id', workOrderId));

const chooseReport = async (page: Page) => {
  await signIn(page, 'engineer@acme.test');
  await page.goto('/site-reports');
  await page.getByRole('button', { name: 'New report' }).first().click();
  await pickComboboxOption(page, page, /^Project/, exactly(tag), tag);
  await pickComboboxOption(page, page, /^Work order/, exactly(`${tag} pipe run`));
};
const onReport = async (page: Page) => {
  await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  return page.url().split('/').pop()!;
};
const enterProgress = async (page: Page) => {
  await page.getByRole('button', { name: 'Add progress' }).click();
  await pickComboboxOption(page, page, /^Contract item/, /W-1 · Weld joints/);
  await page.getByLabel(/^Quantity/).fill('12.5');
};
const saveDraft = async (page: Page) => {
  await page.getByRole('button', { name: 'Report actions' }).click();
  await page.getByRole('menuitem', { name: 'Save draft' }).click();
};

test('JOB-3590 Save draft without a connection says so at once, and the text reaches the server when the connection is back', async ({ page, context }) => {
  await chooseReport(page);
  await page.getByRole('button', { name: 'Start report' }).click();
  await onReport(page);
  await enterProgress(page);

  await context.setOffline(true);
  await saveDraft(page);
  const notice = page.getByTestId('dsr-offline');
  await expect(notice).toHaveText('You are offline. Your changes are not on the server yet. They are kept on this device.', { timeout: 2_000 });
  await expect(notice).toBeInViewport();
  await expect(page.getByLabel(/^Quantity/)).toHaveValue('12.5');
  expect((await reports())[0].progress).toEqual([]);

  await context.setOffline(false);
  await expect(notice).toHaveCount(0);
  await expect.poll(async () => (await reports()).map((r) => r.progress.map((p) => Number(p.quantity))), { timeout: 15_000 }).toEqual([[12.5]]);
});

test('JOB-3590 a start and a send whose replies are lost, each tried again, leave exactly one report that was sent once', async ({ page }) => {
  // Lets the request do its work on the server, then drops the reply before the phone gets it.
  const reached = { start: 0, submit: 0 };
  const dropReply = (call: string, count: () => void) => page.route(`**/rest/v1/rpc/${call}`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const reply = await route.fetch();
    expect(reply.ok(), `${call} did its work on the server`).toBe(true);
    count();
    await route.abort('connectionreset');
  });

  await chooseReport(page);
  await dropReply('dsr_save_draft', () => { reached.start += 1; });
  await page.getByRole('button', { name: 'Start report' }).click();
  await expect.poll(() => reached.start).toBe(1);
  // The person is still in the dialog and told that it is not confirmed, while the server already holds the report.
  await expect(page.getByText(/confirm whether it saved/i).first()).toBeVisible();
  const [first, ...others] = await reports();
  expect(others).toEqual([]);
  await page.unroute('**/rest/v1/rpc/dsr_save_draft');
  await page.getByRole('button', { name: 'Start report' }).click();
  const reportId = await onReport(page);
  expect(reportId, 'the second try opens the report the first try made').toBe(first.id);

  await enterProgress(page);
  done('photo row', (await admin!.from('dsr_photos').insert({ org_id: ORG_ID, report_id: reportId, kind: 'paper_form', file_path: `${ORG_ID}/${reportId}/00000000-0000-4000-8000-000000003590/form.jpg` })).error);
  await saveDraft(page);
  await expect(page.getByTestId('dsr-author-needs-photo')).toHaveCount(0, { timeout: 15_000 });

  // The connection goes as the report is sent: the reply is lost, and so is every read that could confirm it.
  let connectionLost = false;
  await page.route('**/rest/v1/daily_site_reports*', (route) => (connectionLost ? route.abort('connectionreset') : route.fallback()));
  await dropReply('dsr_submit', () => { reached.submit += 1; connectionLost = true; });
  const sending = page.waitForRequest('**/rest/v1/rpc/dsr_submit');
  await page.getByRole('button', { name: 'Submit' }).click();
  const sent = await sending;
  await expect(page.getByText(/confirm whether it saved/i).first()).toBeVisible({ timeout: 20_000 });
  expect(reached.submit).toBe(1);
  expect((await reports()).map((r) => r.status), 'the server already holds the sent report').toEqual(['submitted']);
  // The report stays on the screen, and says that the send is not confirmed.
  await expect(page.getByTestId('dsr-send-unconfirmed')).toBeVisible();
  await expect(page.getByLabel(/^Quantity/)).toHaveValue('12.5');

  // The connection is back, with no word from the browser about it. The page reads the report again by itself, shows
  // it as sent, and offers no second send.
  connectionLost = false;
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0);
  // The very same send reaching the server a second time changes nothing.
  expect((await page.request.fetch(sent)).ok()).toBe(true);

  const after = await reports();
  expect(after.map((r) => ({ id: r.id, status: r.status }))).toEqual([{ id: reportId, status: 'submitted' }]);
  expect(after[0].progress.map((p) => Number(p.quantity))).toEqual([12.5]);
  expect(after[0].events.filter((e) => e.action === 'created')).toHaveLength(1);
  expect(after[0].events.filter((e) => e.action === 'submitted')).toHaveLength(1);
});

test('JOB-3904 a phone that goes offline as the report is sent keeps the report on the screen, and shows it as sent once the connection is back', async ({ page, context }) => {
  await chooseReport(page);
  await page.getByRole('button', { name: 'Start report' }).click();
  const reportId = await onReport(page);
  await enterProgress(page);
  done('photo row', (await admin!.from('dsr_photos').insert({ org_id: ORG_ID, report_id: reportId, kind: 'paper_form', file_path: `${ORG_ID}/${reportId}/00000000-0000-4000-8000-000000003904/form.jpg` })).error);
  await saveDraft(page);
  await expect(page.getByTestId('dsr-author-needs-photo')).toHaveCount(0, { timeout: 15_000 });

  // The send does its work on the server. The phone is offline before the reply, and before any read that could confirm it.
  let sends = 0;
  await page.route('**/rest/v1/rpc/dsr_submit', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    sends += 1;
    expect((await route.fetch()).ok(), 'the send did its work on the server').toBe(true);
    await context.setOffline(true);
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Submit' }).click();

  const notice = page.getByTestId('dsr-send-unconfirmed');
  await expect(notice).toHaveText('The send is not confirmed yet. The report may already be sent. This page checks again when the connection is back.', { timeout: 20_000 });
  await expect(notice).toBeInViewport();
  await expect(page.getByLabel(/^Quantity/)).toHaveValue('12.5');
  await expect(page.getByText('This report could not be loaded.')).toHaveCount(0);

  await context.setOffline(false);
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0);
  await expect(page.getByTestId('dsr-progress')).toContainText('12.5');
  expect(sends).toBe(1);
  const after = await reports();
  expect(after.map((r) => ({ id: r.id, status: r.status }))).toEqual([{ id: reportId, status: 'submitted' }]);
  expect(after[0].events.filter((e) => e.action === 'submitted')).toHaveLength(1);
});
