// @e2e-isolation: self-isolated — each test owns a disposable organisation, a Project Manager login, one project, its budget and one paid claim; removes them in finally.
// #3588: a project manager explains a budget difference without a mouse. They read the difference and its formula,
// open the records behind it, and come back to the same project, the same period and the same currency.
// 1,000 is budgeted and 1,250 is spent by one paid claim, so the difference is -250 and one record explains all of it.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { serviceClient, need, orgToday } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { managedProject } from './support/managedProject';

test.setTimeout(180_000);
test.use({ viewport: { width: 1440, height: 900 } });

const FIRST_LOAD = { timeout: 30_000 };
const DIFFERENCE = /^[-−]€250$/;
const CLAIM = 'Fender bolts';

/** Move with the Tab key alone until the control has focus, as a person without a mouse does. */
async function tabTo(page: Page, target: Locator, what: string) {
  await expect(target, `${what} is on the screen`).toBeVisible(FIRST_LOAD);
  for (let presses = 0; presses < 120; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`The Tab key never reached ${what}`);
}

async function withOverspentProject(page: Page, run: (ids: { project: string; year: string }) => Promise<void>) {
  const db = serviceClient('JOB-3588');
  const must = need('JOB-3588');
  const year = orgToday().slice(0, 4);
  const org = must('organisation', await db.from('organizations').insert({
    name: `Budget by keyboard ${crypto.randomUUID()}`, default_currency: 'EUR', built_in_roles_enabled: true, management_views_enabled: true,
  }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    const project = must('project', await db.from('projects').insert(managedProject(manager.id, {
      org_id: org.id, name: 'Quay repair', status: 'Ongoing Project', currency: 'EUR', contract_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0,
    })).select('id').single());
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Quay budget', version: 1, status: 'Draft', currency: 'EUR',
    }).select('id').single());
    must('budget line', await db.from('budget_line_items').insert({
      org_id: org.id, budget_version_id: version.id, category: 'Materials', budgeted_amount: 1_000, fiscal_year: year,
    }).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id').single());
    const paidAt = new Date().toISOString();
    must('paid claim', await db.from('expense_claims').insert({
      org_id: org.id, kind: 'claim', claimant_id: manager.id, project_id: project.id, budget_category: 'Materials', title: CLAIM,
      amount: 1_250, currency: 'EUR', status: 'Paid', submitted_at: paidAt, approved_at: paidAt, paid_at: paidAt, paid_on: orgToday(),
    }).select('id'));
    await manager.signIn(page);
    await run({ project: project.id, year });
  } finally {
    removeJobOrganization(org.id);
    await manager?.remove();
  }
}

/** From the project's Overview: reach the Budget tab, open the category, and read the difference and how it is worked out. */
async function readTheDifference(page: Page, project: string): Promise<Locator> {
  await page.goto(`/projects/${project}`);
  const sections = page.getByRole('tablist', { name: 'Project sections' });
  await tabTo(page, sections.getByRole('tab', { selected: true }), 'the project sections');
  const budgetTab = sections.getByRole('tab', { name: 'Budget' });
  for (let presses = 0; presses < 12 && !(await budgetTab.evaluate((element) => element === document.activeElement)); presses += 1) {
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/projects/${project}/budget`));

  await tabTo(page, page.getByRole('button', { name: 'Open Materials budget details' }), 'the Materials category');
  await page.keyboard.press('Enter');
  const details = page.getByRole('dialog', { name: 'Materials' });
  await tabTo(page, details.getByText(DIFFERENCE), 'the difference');
  await expect(page.getByRole('tooltip')).toContainText('minus recorded spending');
  await expect(details.getByText('EUR · excl. tax')).toBeVisible();
  return details;
}

test('JOB-3588 a project manager reads a budget difference by keyboard and keeps the project, year and currency', async ({ page }) => {
  await withOverspentProject(page, async ({ project, year }) => {
    const details = await readTheDifference(page, project);
    await tabTo(page, details.getByRole('button', { name: 'Open Forecast' }), 'Open Forecast');
    await page.keyboard.press('Enter');

    const forecast = page.getByRole('region', { name: 'Forecast' });
    const period = forecast.getByRole('combobox', { name: 'Fiscal year' });
    await tabTo(page, period, 'the fiscal year');
    await page.keyboard.type(year);
    await expect(period.getByRole('option', { selected: true })).toContainText(year);

    const category = forecast.getByRole('button', { name: 'Open Materials forecast details' });
    await tabTo(page, category, 'the Materials forecast');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Materials' })).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog', { name: 'Materials' })).toBeHidden();
    await expect(category).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/projects/${project}/budget`));
    await expect(period.getByRole('option', { selected: true })).toContainText(year);
    await expect(page.getByText('EUR · excl. tax')).toBeVisible();
  });
});

test('JOB-3588 a project manager opens the record behind a budget difference by keyboard and returns to the same place', async ({ page }) => {
  await withOverspentProject(page, async ({ project }) => {
    const details = await readTheDifference(page, project);
    const budgetAddress = page.url();

    const records = details.getByRole('region', { name: 'Records behind the spending' });
    const record = records.getByRole('link', { name: CLAIM }).or(records.getByRole('button', { name: CLAIM })).first();
    await tabTo(page, record, 'the paid claim behind the difference');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: CLAIM })).toBeVisible(FIRST_LOAD);

    await page.goBack();
    await expect(page).toHaveURL(budgetAddress);
    await expect(details.getByText(DIFFERENCE)).toBeVisible(FIRST_LOAD);
    await expect(details.getByText('EUR · excl. tax')).toBeVisible();
  });
});
