// @e2e-isolation: read-only — held and refused reads are confined to the current browser.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './helpers';

const cascade = '/projects/41000000-0000-0000-0000-000000000002';
test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' } });

/** One read this browser holds, then refuses, then lets through; every other read reaches the database. */
async function control(page: Page, pattern: RegExp) {
  let phase: 'held' | 'refused' | 'open' = 'held';
  let free!: () => void;
  const gate = new Promise<void>((resolve) => { free = resolve; });
  let count = 0;
  await page.route(pattern, async (route) => {
    count += 1;
    if (phase === 'held') await gate;
    if (phase === 'open') await route.continue();
    else await route.fulfill({ status: 403, json: { code: '42501', message: 'Unavailable' } });
  });
  return {
    started: () => expect.poll(() => count, { timeout: 20_000 }).toBeGreaterThan(0),
    refuse: () => { phase = 'refused'; free(); },
    open: () => { phase = 'open'; },
    count: () => count,
  };
}

/** The failed read's own message, by its words. */
const failure = (scope: Page | Locator, text: string) => scope.getByRole('alert').filter({ hasText: text });

test('company home: a refused summary names Project health, and Billing still loads', async ({ page }) => {
  const summary = await control(page, /\/rpc\/get_executive_dashboard\b/);
  await signIn(page, 'exec@acme.test');
  await summary.started();
  await expect(page.getByTestId('project-health').getByTestId('liststate-loading')).toBeVisible();
  await expect(failure(page, 'Project health could not be loaded.')).toHaveCount(0);

  summary.refuse();
  const failed = failure(page, 'Project health could not be loaded.');
  await expect(failed).toBeVisible();
  const billing = page.getByTestId('billing');
  await billing.scrollIntoViewIfNeeded();
  await expect(billing.getByTestId('liststate-loading')).toHaveCount(0);
  // The page does not ask again by itself.
  const asked = summary.count();
  await page.waitForTimeout(2_000);
  expect(summary.count()).toBe(asked);

  summary.open();
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(failed).toHaveCount(0);
  expect(summary.count()).toBe(asked + 1);
});

/** The reads that fill the project manager's home; a Retry asks for its own one only. */
const HOME_READS = /\/rpc\/(my_home_needs|get_projects_delivery|get_pm_dashboard_projects|timesheet_review_page)\b|\/rest\/v1\/(timesheets|procurements)\?/;

for (const read of [
  { name: 'delivery', pattern: /\/rpc\/get_projects_delivery\b/, message: 'Delivery could not be loaded.' },
  { name: 'purchases to approve', pattern: /\/rest\/v1\/procurements\?.*status=eq\.Requested/, message: 'Purchases to approve could not be loaded.', waiting: 'Checking purchases to approve…' },
  { name: 'total hours', pattern: /\/rest\/v1\/timesheets\?|\/rpc\/timesheet_review_page\b/, message: 'Total hours could not be loaded.' },
]) {
  test(`project manager home: a refused ${read.name} read keeps its place and retries alone`, async ({ page }) => {
    const target = await control(page, read.pattern);
    await signIn(page, 'pm@acme.test');
    await target.started();
    const projects = page.getByRole('link', { name: /Cascade Foods/ }).first();
    await expect(projects).toBeVisible();
    await expect(failure(page, read.message)).toHaveCount(0);
    if (read.waiting) await expect(page.getByText(read.waiting)).toBeVisible();

    target.refuse();
    const failed = failure(page, read.message);
    await expect(failed).toBeVisible();
    await expect(projects).toBeVisible();

    const others: string[] = [];
    page.on('request', (request) => { if (HOME_READS.test(request.url()) && !read.pattern.test(request.url())) others.push(request.url()); });
    target.open();
    await failed.getByRole('button', { name: 'Retry' }).click();
    await expect(failed).toHaveCount(0);
    expect(others).toEqual([]);
  });
}

test('project Contract tab: refused invoices keep the section for invoices without a customer order', async ({ page }) => {
  const invoices = await control(page, /\/rest\/v1\/sales_invoices\?.*project_id=eq\./);
  await signIn(page, 'finance@acme.test', { goto: `${cascade}/contract` });
  await invoices.started();
  // Nothing is drawn while the read runs: this project has customer orders, and a card that comes and goes moves the page.
  const heading = page.getByRole('heading', { name: 'Invoices without a customer order' });
  await expect(failure(page, 'Invoice figures could not be loaded.')).toHaveCount(0);

  invoices.refuse();
  const failed = failure(page, 'Invoice figures could not be loaded.');
  await expect(failed.first()).toBeVisible();
  await expect(heading).toBeVisible();

  invoices.open();
  await failed.first().getByRole('button', { name: 'Retry' }).click();
  await expect(failed).toHaveCount(0);
  await expect(heading).toBeVisible();
});

test('Billing plan: the settings control waits, names its failure and comes back', async ({ page }) => {
  const settings = await control(page, /\/rest\/v1\/org_billing_plan_settings\?/);
  await signIn(page, 'finance@acme.test', { goto: '/finance/billing-plan' });
  await settings.started();
  const button = page.getByTestId('billing-plan-settings-button');
  await expect(button).toBeDisabled();
  await expect(page.getByText('No target set')).toHaveCount(0);

  settings.refuse();
  const failed = failure(page, 'Plan settings could not be loaded.');
  await expect(failed).toBeVisible();
  await expect(page.getByText('No target set')).toHaveCount(0);

  settings.open();
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(button).toBeEnabled();
  await expect(failed).toHaveCount(0);
});

test('Finance: overdue rows never call a project unavailable while its read is out or refused', async ({ page }) => {
  const projects = await control(page, /\/rest\/v1\/projects\?/);
  await signIn(page, 'finance@acme.test', { goto: '/finance' });
  await projects.started();
  const overdue = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Overdue' }) });
  await expect(overdue.getByText('Loading…').first()).toBeVisible();
  await expect(page.getByText('Project unavailable')).toHaveCount(0);

  projects.refuse();
  const failed = failure(page, 'Projects could not be loaded.');
  await expect(failed).toBeVisible();
  await expect(page.getByText('Project unavailable')).toHaveCount(0);

  projects.open();
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(overdue.getByText(/Cascade Foods/).first()).toBeVisible();
  await expect(failed).toHaveCount(0);
});

test('Finance: the revenue trend offers Retry for the collected amounts it could not read', async ({ page }) => {
  const receipts = await control(page, /\/rpc\/get_paid_receipt_months\b/);
  await signIn(page, 'finance@acme.test', { goto: '/finance' });
  await receipts.started();
  const trend = page.getByTestId('finance-revenue-trend');
  await expect(page.getByTestId('finance-revenue-trend-gap')).toHaveCount(0);

  receipts.refuse();
  const gap = page.getByTestId('finance-revenue-trend-gap');
  await expect(gap).toBeVisible();
  const asked = receipts.count();
  receipts.open();
  await gap.getByRole('button', { name: 'Retry' }).click();
  await expect(gap).toHaveCount(0);
  await expect(trend).toBeVisible();
  expect(receipts.count()).toBe(asked + 1);
});
