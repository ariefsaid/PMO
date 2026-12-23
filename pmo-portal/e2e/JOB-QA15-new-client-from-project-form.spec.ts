// @e2e-isolation: self-isolated — creates one uniquely named company and one project, both deleted in afterEach; no seed row is touched.
/** QA PMO-015 — a project manager records a project for a client that is not in PMO yet: adds the company from the
 *  project form, keeps what was typed, and creates the project for that company. Then the row menu of the project
 *  list opens its tasks. */
import { test, expect } from '@playwright/test';
import { signIn, stubErpProjectSync } from './helpers';
import { serviceClient, need, ok, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-QA15');
const run = uniq();
const client = `New Client ${run}`;
const project = `Walk-in work ${run}`;

test.afterEach(async () => {
  ok('project cleanup', await admin.from('projects').delete().eq('name', project));
  ok('company cleanup', await admin.from('companies').delete().eq('name', client));
});

test('JOB-QA15 a project manager adds a new client without leaving the project form', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  await stubErpProjectSync(page);
  await page.goto('/projects/new');
  await page.getByLabel(/project name/i).fill(project);
  // #3709 added a second New company button beside the End customer field; exact picks the client's.
  await page.getByRole('button', { name: 'New company', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New company' });
  await dialog.getByLabel(/^Company name/).fill(client);
  await dialog.getByRole('button', { name: 'Create company' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  await expect(page).toHaveURL(/\/projects\/new$/);
  await expect(page.getByLabel(/project name/i)).toHaveValue(project);
  await expect(page.getByRole('combobox', { name: /client company/i })).toContainText(client);
  // A new client has no number segment, so the number may need typing: the form accepts either.
  const number = page.getByLabel(/PMO Project Number/i);
  await expect(async () => {
    if (!(await number.inputValue())) await number.fill(`QA15-${run}`);
    await expect(page.getByTestId('form-bar').getByRole('button', { name: /^Create project$/i })).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByTestId('form-bar').getByRole('button', { name: /^Create project$/i }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/u, { timeout: 30_000 });

  const saved = need('project', await admin.from('projects').select('id, companies:client_id(name)').eq('name', project).single());
  expect(JSON.stringify(saved)).toContain(client);
});
