// @e2e-isolation: self-isolated — every journey owns its rows (a meeting, a company, a project with one work order) and deletes them in finally.
/**
 * JOB-E13 — manager-lane jobs send `user_job_started`, then `user_job_done` (story 13.3).
 * One journey per function: PM-10 (Project Manager), PUR-7 (Finance), CF-PM-4 (Project Manager on a work order).
 * CF-AP-1 sets the organisation's approval chain, so it lives in `serial/JOB-E13-approver-job.spec.ts`.
 * Each journey installs the capture tap before the page loads and asserts the two events in order.
 */
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';
import { ORG_ID, PM_ID, cleanupAll, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';

test.setTimeout(120_000);

type Tapped = { event: string; properties: Record<string, unknown> };

async function installTap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __pmoAnalyticsTap: Tapped[] }).__pmoAnalyticsTap = [];
  });
}

async function jobEvents(page: Page): Promise<Tapped[]> {
  const all = await page.evaluate(() => (window as unknown as { __pmoAnalyticsTap?: Tapped[] }).__pmoAnalyticsTap ?? []);
  return all.filter((e) => e.event.startsWith('user_job_'));
}

async function expectStartThenDone(page: Page, jobId: string): Promise<void> {
  await expect.poll(async () => (await jobEvents(page)).map((e) => e.event), { timeout: 20_000 })
    .toEqual(['user_job_started', 'user_job_done']);
  const [started, done] = await jobEvents(page);
  expect(started.properties).toEqual({ job_id: jobId });
  expect(Object.keys(done.properties).sort()).toEqual(['duration_ms', 'job_id']);
  expect(done.properties.job_id).toBe(jobId);
  expect(done.properties.duration_ms).toBeGreaterThanOrEqual(0);
}

test('JOB-E13 PM-10 a Project Manager opens a new meeting and saves it: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const title = `E13-PM10 ${runId('mtg')}`;
  try {
    await installTap(page);
    await signIn(page, 'pm@acme.test');
    await page.goto('/meetings/new');
    await expect.poll(async () => (await jobEvents(page)).map((e) => e.event), { timeout: 20_000 }).toEqual(['user_job_started']);
    const bar = page.getByTestId('form-bar');
    await expect(bar.getByRole('button', { name: 'Save meeting', exact: true })).toBeDisabled();
    await expect(bar.getByTestId('form-bar-reason')).toBeVisible();
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
    await bar.getByRole('button', { name: 'Save meeting', exact: true }).click();
    await page.waitForURL(/\/meetings\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expectStartThenDone(page, 'PM-10');
  } finally {
    await admin.from('meetings').delete().eq('org_id', ORG_ID).eq('title', title);
  }
});

test('JOB-E13 PUR-7 Finance opens the company form and saves a company: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const name = `E13-PUR7 ${runId('co')}`;
  try {
    await installTap(page);
    await signIn(page, 'finance@acme.test');
    await page.goto('/companies');
    await page.getByRole('button', { name: /new company/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => (await jobEvents(page)).map((e) => e.event), { timeout: 20_000 }).toEqual(['user_job_started']);
    await dialog.getByLabel(/company name/i).fill(name);
    await dialog.locator('select').first().selectOption('Vendor');
    await dialog.getByRole('button', { name: /create company/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    await expectStartThenDone(page, 'PUR-7');
  } finally {
    await admin.from('companies').delete().eq('org_id', ORG_ID).eq('name', name);
  }
});

test('JOB-E13 CF-PM-4 a Project Manager opens a work order plan and saves it: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const run = runId('e13-plan');
  const fx = await projectWithWorkOrders(admin, run, ['Pipe spool'], { managerId: PM_ID });
  const woIds = fx.workOrders.map((w) => w.id);
  try {
    await installTap(page);
    await signIn(page, 'pm@acme.test');
    await page.goto(`/projects/${fx.projectId}/orders`);
    const row = page.getByTestId('wo-plan-vs-actual').getByTestId(`wo-pva-row-${woIds[0]}`);
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole('button', { name: 'Plan', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect.poll(async () => (await jobEvents(page)).map((e) => e.event), { timeout: 20_000 }).toEqual(['user_job_started']);
    await dialog.getByLabel(/^Direct budget/).fill('500');
    await dialog.getByRole('button', { name: 'Save plan', exact: true }).click();
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    await expectStartThenDone(page, 'CF-PM-4');
  } finally {
    await cleanupAll(admin, [
      ['work_order_plan_lines', 'work_order_id', woIds],
      ['work_orders', 'id', woIds],
      ['projects', 'id', [fx.projectId]],
    ]);
  }
});
