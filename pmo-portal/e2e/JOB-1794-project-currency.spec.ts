// @e2e-isolation: self-isolated — creates uniquely named projects and deletes them in afterEach; the seed client and the organisation currency are only read.
/** #1794 — goal: a Project Manager records a bid quoted in another currency when the project is created, and reads the
 *  amount in that currency on the project, in Sales Pipeline and in the Projects list. */
import { test, expect, type Page } from '@playwright/test';
import { pickComboboxOption, signIn, stubErpProjectSync } from './helpers';
import { need, ok, serviceClient, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-1794');
/** `IDR 12,440`: the code and the amount, with the no-break space the formatter writes. */
const IDR_AMOUNT = /IDR\s12,440(?!\d)/;
let project = '';

test.setTimeout(120_000);

test.afterEach(async () => {
  if (project) ok('project cleanup', await admin.from('projects').delete().eq('name', project));
  project = '';
});

/** Fill the new project form with a value of 12,440 in rupiah and save it; the organisation's own currency is the dollar. */
async function createInRupiah(page: Page, stage: 'Leads' | 'Internal Project'): Promise<string> {
  await signIn(page, 'pm@acme.test');
  await stubErpProjectSync(page);
  await page.goto('/projects/new');
  await page.getByLabel(/project name/i).fill(project);
  await pickComboboxOption(page, page, /client company/i, /^Meridian Steelworks/);
  await page.getByLabel(/origination stage/i).selectOption(stage);

  // The organisation currency is the starting point; another one is a deliberate choice beside the value.
  const value = page.getByLabel('Estimated value');
  await expect(value.locator('..')).toHaveText('$');
  await page.getByRole('button', { name: 'Use another currency' }).click();
  await page.getByLabel('Currency', { exact: true }).selectOption('IDR');
  await value.fill('12440');
  await expect(value.locator('..')).toHaveText('IDR');
  await page.getByLabel('Nominal tax rate (%)').fill('0');

  const create = page.getByTestId('form-bar').getByRole('button', { name: 'Create project' });
  await expect(create).toBeEnabled({ timeout: 20_000 });
  await create.click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/u, { timeout: 30_000 });
  const saved = need('project', await admin.from('projects').select('id, currency, contract_value').eq('name', project).single());
  expect(saved).toMatchObject({ currency: 'IDR', contract_value: 12440 });
  await expect(page.getByRole('main').getByText(IDR_AMOUNT).first()).toBeVisible({ timeout: 20_000 });
  return saved.id as string;
}

test('JOB-1794 a project manager records a bid in another currency and reads it in Sales Pipeline', async ({ page }) => {
  project = `Overseas bid ${uniq()}`;
  await createInRupiah(page, 'Leads');
  await page.goto('/sales?status=Leads&view=table');
  await expect(page.getByRole('row').filter({ hasText: project }).getByText(IDR_AMOUNT).first()).toBeVisible({ timeout: 20_000 });
});

test('JOB-1794 a project manager reads a project in its own currency in the Projects list', async ({ page }) => {
  project = `Overseas work ${uniq()}`;
  await createInRupiah(page, 'Internal Project');
  await page.goto('/projects?view=cards');
  await page.getByRole('searchbox', { name: 'Search projects' }).fill(project);
  const main = page.getByRole('main');
  await expect(main.getByText(project).first()).toBeVisible({ timeout: 20_000 });
  await expect(main.getByText(IDR_AMOUNT)).toBeVisible();
});
