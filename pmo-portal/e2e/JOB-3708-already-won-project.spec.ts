// @e2e-isolation: self-isolated — creates one uniquely named project and deletes it in afterEach; no seed row is changed.
/** #3708 — a project manager records a contract that was running before PMO: the project opens in Projects with its
 *  contract value waiting, and Finance confirms the value as the second person. */
import { test, expect } from '@playwright/test';
import { signIn, stubErpProjectSync } from './helpers';
import { serviceClient, need, ok, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-3708');
const run = uniq();
const project = `Running contract ${run}`;
const VALUE = 4_850_000;

test.afterEach(async () => {
  ok('project cleanup', await admin.from('projects').delete().eq('name', project));
});

test('JOB-3708 a project manager records an already won project and Finance confirms its contract value', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, 'pm@acme.test');
  await stubErpProjectSync(page);
  await page.goto('/projects/new');
  await page.getByLabel(/project name/i).fill(project);
  await page.getByRole('combobox', { name: /client company/i }).click();
  await page.getByRole('listbox').getByRole('option').first().click();
  await page.getByLabel(/origination stage/i).selectOption('won');
  await page.getByLabel(/customer contract ref/i).fill(`CPO-${run}`);
  await page.getByRole('textbox', { name: /contract date/i }).fill('18 Nov 2025');
  await page.getByLabel(/first status/i).selectOption('Ongoing Project');
  await page.getByLabel(/^contract value/i).fill(String(VALUE));
  await page.getByLabel(/tax treatment/i).selectOption('exclusive');
  const taxAmount = page.getByLabel(/tax amount/i);
  if (!(await taxAmount.inputValue())) await taxAmount.fill('0');
  await expect(page.getByTestId('project-value-needs-second')).toBeVisible();

  const number = page.getByLabel(/PMO Project Number/i);
  const create = page.getByTestId('form-bar').getByRole('button', { name: /^Create project$/i });
  await expect(async () => {
    if (!(await number.inputValue())) await number.fill(`J3708-${run}`);
    await expect(create).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await create.click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/u, { timeout: 30_000 });
  await expect(page.getByTestId('contract-value-awaiting')).toContainText('You entered it on', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Confirm contract value' })).toHaveCount(0);

  const saved = need('project', await admin.from('projects').select('id, status, recorded_as_won, contract_value_awaiting').eq('name', project).single());
  expect(saved).toMatchObject({ status: 'Ongoing Project', recorded_as_won: true, contract_value_awaiting: true });

  const finance = await browser.newContext();
  try {
    const second = await finance.newPage();
    await signIn(second, 'finance@acme.test');
    await second.goto(`/projects/${saved.id}`);
    await second.getByRole('button', { name: 'Confirm contract value' }).click();
    const dialog = second.getByRole('dialog', { name: 'Confirm the contract value?' });
    await expect(dialog).toContainText('4,850,000');
    await dialog.getByRole('button', { name: 'Confirm value' }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(second.getByTestId('contract-value-awaiting')).toHaveCount(0);
  } finally {
    await finance.close();
  }
  const confirmed = need('confirmed project', await admin.from('projects').select('contract_value, contract_value_awaiting').eq('id', saved.id).single());
  expect(confirmed.contract_value_awaiting).toBe(false);
  expect(Number(confirmed.contract_value)).toBe(VALUE);
});
