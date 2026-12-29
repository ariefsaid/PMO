// @e2e-isolation: self-isolated — owns its organisation, people, projects, budget and purchases, and removes them afterwards.
import { test, expect, type Page } from '@playwright/test';
import { waitForFonts } from './helpers';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { managedProject } from './support/managedProject';

/**
 * #3568 — a Procurement Manager sees which budget a purchase uses and who receives it next, before they approve it.
 * Goal oracle: the purchase they approved is Approved in the database and the Buyer that the row named can order it.
 */
const APPROVE = /^(approve|setujui)$/i;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

test.setTimeout(180_000);
const db = serviceClient('#3568 budget and next recipient');
type Person = Awaited<ReturnType<typeof createJobRoleUser>>;
let orgId = '';
let run = '';
let projectId = '';
let people: Person[] = [];
let approver: Person;
let buyer: Person;
let requester: Person;

const purchase = (title: string, category: string | null, age: number) => ({
  org_id: orgId, project_id: projectId, title, requested_by_id: requester.id, status: 'Requested' as const,
  currency: 'USD', total_value: 100, budget_category: category, created_at: daysAgo(age),
});

test.beforeEach(async () => {
  run = runId('q3568');
  orgId = crypto.randomUUID();
  people = [];
  ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, default_currency: 'USD', built_in_roles_enabled: true }));
  const person = async (key: string) => { const made = await createJobRoleUser(db, orgId, key); people.push(made); return made; };
  approver = await person('procurement_manager');
  buyer = await person('buyer');
  requester = await person('engineer');
  projectId = need('project', await db.from('projects').insert(managedProject(approver.id, {
    org_id: orgId, name: `${run} Riverside Depot warehouse extension and yard works`, status: 'Ongoing Project', currency: 'USD',
  })).select('id').single()).id as string;
  const budget = need('budget', await db.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: run, version: 1, status: 'Draft', currency: 'USD' }).select('id').single());
  ok('budget line', await db.from('budget_line_items').insert({ org_id: orgId, budget_version_id: budget.id, category: 'Materials', budgeted_amount: 100_000 }));
  ok('activate budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', budget.id));
});

test.afterEach(async () => {
  if (orgId) removeJobOrganization(orgId);
  for (const person of people) await person.remove();
});

const rows = (page: Page) => page.getByTestId('approvals-queue-list').locator('button[data-queue-key]');

test('#3568 an approver sees the budget and the next recipient, approves, and the Buyer can order', async ({ page }) => {
  const [first, second] = [`${run} steel`, `${run} tools`];
  const made = need('purchases', await db.from('procurements').insert([purchase(first, 'Materials', 9), purchase(second, null, 8)]).select('id,title')) as { id: string; title: string }[];
  const approvedId = made.find((row) => row.title === first)!.id;

  await approver.signIn(page);
  await page.goto('/approvals?scope=procurement');
  await expect(rows(page)).toHaveCount(2, { timeout: 20_000 });
  const row = (title: string) => rows(page).filter({ hasText: title });
  await expect(row(first).getByTestId('queue-row-budget')).toHaveText(new RegExp(`^Budget: Materials · ${run} Riverside Depot`));
  await expect(row(first).getByTestId('queue-row-goes-to')).toHaveText('Goes to Buyer');
  await expect(row(second).getByTestId('queue-row-budget')).toHaveText(new RegExp(`^No budget category · ${run}`));
  await expect(row(second).getByTestId('queue-row-goes-to')).toHaveText('Goes to Buyer');

  await row(first).click();
  const facts = page.getByTestId('approvals-preview-region').getByRole('list', { name: 'Decision facts' });
  await expect(facts.getByTestId('decision-evidence-budget')).toHaveText('Materials');
  await expect(facts.getByTestId('decision-evidence-next')).toHaveText('Goes to Buyer');
  await expect(facts.getByRole('listitem')).toHaveText([/^Requested by/, /^Amount/, /^Waiting/, /^Project/, /^Budget/, /^After approval/]);

  await page.getByTestId('decision-bar').getByRole('button', { name: APPROVE }).click();
  await page.getByRole('dialog').getByRole('button', { name: APPROVE }).click();
  await expect(row(first)).toHaveCount(0, { timeout: 15_000 });
  await expect.poll(async () => need('purchase', await db.from('procurements').select('status').eq('id', approvedId).single()).status).toBe('Approved');

  await buyer.signIn(page);
  await page.goto(`/procurement/${approvedId}`);
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Record order' }).first()).toBeVisible();
});

test('#3568 the page reads the ordering roles once, sends as many requests for 20 purchases as for 1, and fits a phone', async ({ page }) => {
  ok('one purchase', await db.from('procurements').insert(purchase(`${run} item 00`, 'Materials', 40)));
  await approver.signIn(page);
  let sent: string[] = [];
  page.on('request', (request) => { if (request.method() !== 'OPTIONS' && /\/rest\/v1\//.test(request.url())) sent.push(new URL(request.url()).pathname.replace(/.*\/rest\/v1\//, '')); });
  const load = async (count: number) => {
    // The menu keeps its own badge count for three minutes, so a second load would send one request less for a reason that is not the queue.
    await page.evaluate(() => sessionStorage.removeItem('waiting-for-you-count'));
    sent = [];
    await page.goto('/approvals?scope=procurement');
    await expect(rows(page)).toHaveCount(count, { timeout: 20_000 });
    await expect(rows(page).first().getByTestId('queue-row-goes-to')).toHaveText('Goes to Buyer');
    await expect(page.getByTestId('decision-bar').getByRole('button', { name: APPROVE })).toBeEnabled();
    // The menu reads its badge and the bell after the queue is shown, so a quiet moment before them is not the end.
    await expect.poll(() => ['notifications', 'rpc/my_waiting_for_you_count'].filter((path) => !sent.includes(path)), { timeout: 20_000 }).toEqual([]);
    // The app saves the count when the answer arrives. Before that, the next load would clear nothing and then find a saved count.
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('waiting-for-you-count')), { timeout: 20_000 }).not.toBeNull();
    await page.waitForLoadState('networkidle');
    return [...sent].sort();
  };
  await load(1); // Home's own reads after sign-in end here, so they are not counted for the queue.
  const withOne = await load(1);
  expect(withOne.filter((path) => path === 'purchase_order_settings')).toHaveLength(1);

  ok('nineteen more', await db.from('procurements').insert(Array.from({ length: 19 }, (_, i) => purchase(`${run} item ${String(i + 1).padStart(2, '0')}`, 'Materials', 30 - i))));
  expect(await load(20)).toEqual(withOne);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/approvals?scope=procurement');
  await expect(rows(page)).toHaveCount(20, { timeout: 20_000 });
  await waitForFonts(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const recipients = page.getByTestId('queue-row-goes-to');
  await expect(recipients).toHaveCount(20);
  expect(await recipients.evaluateAll((all) => all.filter((el) => {
    const box = el.getBoundingClientRect();
    const button = el.closest('button')!.getBoundingClientRect();
    return el.scrollWidth > el.clientWidth || box.left < button.left || box.right > button.right || box.right > window.innerWidth;
  }).length)).toBe(0);
});
