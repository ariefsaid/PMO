// @e2e-isolation: self-isolated — creates one uniquely named end-customer company and one project, both deleted in afterEach; the seed client is only read.
/** #3709 — a project manager records a project for a new end customer without leaving the form
 *  (REQ-01..REQ-04: the end customer is selected, the typed name and the client stay), then opens
 *  the client's and the end customer's company page from the project page (REQ-06/REQ-07). */
import { test, expect } from '@playwright/test';
import { openProjectDetails, pickComboboxOption, signIn, stubErpProjectSync } from './helpers';
import { need, ok, serviceClient, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-3709');
const run = uniq();
const client = 'Meridian Steelworks';
const endCustomer = `End Customer ${run}`;
const project = `Walk-in End Customer Work ${run}`;

test.setTimeout(120_000);

test.afterEach(async () => {
  ok('project cleanup', await admin.from('projects').delete().eq('name', project));
  ok('company cleanup', await admin.from('companies').delete().eq('name', endCustomer));
});

test('JOB-3709 a project manager adds an end customer from the project form and opens both companies from the project page', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  await stubErpProjectSync(page);
  await page.goto('/projects/new');
  await page.getByLabel(/project name/i).fill(project);
  await pickComboboxOption(page, page, /client company/i, /^Meridian Steelworks/);
  // REQ-01: the End customer field's own New company affordance (its accessible name names the field).
  await page.getByRole('button', { name: 'New company for the end customer' }).click();
  const dialog = page.getByRole('dialog', { name: 'New company' });
  await dialog.getByLabel(/^Company name/).fill(endCustomer);
  await dialog.getByRole('button', { name: 'Create company' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  // REQ-02/03/04: the new company is the end customer; the typed name and the client are unchanged.
  await expect(page).toHaveURL(/\/projects\/new$/);
  await expect(page.getByLabel(/project name/i)).toHaveValue(project);
  await expect(page.getByRole('combobox', { name: /client company/i })).toContainText(client);
  await expect(page.getByRole('combobox', { name: /end customer/i })).toContainText(endCustomer);

  // A company without a number segment may leave the number empty: the form accepts a typed one.
  const number = page.getByLabel(/PMO Project Number/i);
  await expect(async () => {
    if (!(await number.inputValue())) await number.fill(`3709-${run}`);
    await expect(page.getByTestId('form-bar').getByRole('button', { name: /^Create project$/i })).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByTestId('form-bar').getByRole('button', { name: /^Create project$/i }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/u, { timeout: 30_000 });

  const saved = need('project', await admin.from('projects')
    .select('id, client_id, end_client_id, end_client:companies!projects_end_client_id_fkey(name)')
    .eq('name', project)
    .single());
  // The FK join types as an array (a join can be plural); a single FK returns one row.
  const savedEndClient = Array.isArray(saved.end_client) ? saved.end_client[0] : saved.end_client;
  expect(savedEndClient?.name).toBe(endCustomer);

  // REQ-06: the client name on the project page opens the client's company page.
  const customerLink = page.getByTestId('record-header').getByRole('link', { name: `Open ${client}`, exact: true });
  await expect(customerLink).toHaveAttribute('href', `/companies/${saved.client_id}`);
  await customerLink.click();
  await expect(page).toHaveURL(new RegExp(`/companies/${saved.client_id}$`), { timeout: 20_000 });

  // REQ-07: the end customer name on the project page opens that company page.
  await page.goto(`/projects/${saved.id}`);
  await openProjectDetails(page);
  const endCustomerLink = page.getByTestId('project-detail-rail').getByRole('link', { name: `Open ${endCustomer}`, exact: true });
  await expect(endCustomerLink).toHaveAttribute('href', `/companies/${saved.end_client_id}`);
  await endCustomerLink.click();
  await expect(page).toHaveURL(new RegExp(`/companies/${saved.end_client_id}$`), { timeout: 20_000 });
});
