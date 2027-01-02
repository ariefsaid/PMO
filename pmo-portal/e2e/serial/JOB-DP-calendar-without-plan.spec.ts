// @e2e-isolation: serial — writes the working weekdays, the non-working dates, the hours of a day, a cost group, the fuel method and a fuel price of the whole organisation, and puts each of them back in finally.
/**
 * JOB-DP — Administration › Project setup (REQ-10, REQ-15, REQ-24, REQ-38). The Admin prepares daily profit while the revenue plan is
 * off. The oracle is a fresh load of the page, and the stored settings of the organisation: the switch of the revenue plan stays off.
 */
import { test, expect, type Page } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { orgToday } from '../support/jobJourney';

test.setTimeout(120_000);
const db = serviceClient('JOB-DP calendar without plan');
/** The settings this file writes, each a table with the organisation in `org_id`. */
const TABLES = ['org_revenue_plan_settings', 'org_non_working_dates', 'daily_cost_groups', 'daily_profit_settings', 'fuel_prices'];

/** Runs the journey on empty settings with the plan off, and gives the organisation its own settings back. */
async function withOwnSettings(journey: () => Promise<void>) {
  const kept = await Promise.all(TABLES.map(async (table) => [table, need(table, await db.from(table).select('*').eq('org_id', ORG_ID))] as const));
  const hours = need('hours', await db.from('organizations').select('equipment_working_hours').eq('id', ORG_ID).single()).equipment_working_hours as number;
  const clear = async () => { for (const table of TABLES) ok(`clear ${table}`, await db.from(table).delete().eq('org_id', ORG_ID)); };
  try {
    await clear();
    ok('plan off', await db.from('org_revenue_plan_settings').insert({ org_id: ORG_ID, enabled: false, working_weekdays: [1, 2, 3, 4, 5] }));
    ok('hours', await db.from('organizations').update({ equipment_working_hours: 8 }).eq('id', ORG_ID));
    await journey();
  } finally {
    await clear();
    for (const [table, rows] of kept) if (rows.length > 0) ok(`restore ${table}`, await db.from(table).insert(rows));
    ok('restore hours', await db.from('organizations').update({ equipment_working_hours: hours }).eq('id', ORG_ID));
  }
}

/** The days of this month of the organisation, as `YYYY-MM-DD`, that fall on one of the weekdays (0 = Sunday). */
function monthDays(weekdays: number[]): string[] {
  const [year, month] = orgToday().split('-').map(Number);
  return Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(year, month - 1, i + 1)))
    .filter((day) => day.getUTCMonth() === month - 1 && weekdays.includes(day.getUTCDay()))
    .map((day) => day.toISOString().slice(0, 10)); // e2e-org-day: allow — days of the month of the organisation, not the day of the runner
}
const openSetup = async (page: Page, anchor: string) => {
  await page.goto('/administration/projects#projects-site');
  const card = page.locator(anchor);
  await card.scrollIntoViewIfNeeded({ timeout: 20_000 });
  return card;
};

test('the Admin sets the calendar and a cost group while the revenue plan is off', async ({ page }) => {
  await withOwnSettings(async () => {
    const run = runId('CAL');
    const closed = monthDays([1, 2, 3, 4, 5])[0];
    await pinEnglishLocale(page);
    await signIn(page, 'admin@acme.test');
    const calendar = await openSetup(page, '#non-working-dates');
    const count = calendar.getByTestId('working-days-of-month');
    await expect(count).toContainText(`${monthDays([1, 2, 3, 4, 5]).length} working days in`);

    await calendar.getByRole('button', { name: 'Sat', exact: true }).click();
    await calendar.getByLabel('Date', { exact: true }).fill(closed);
    await calendar.getByLabel('Label (optional)').fill(`Closure ${run}`);
    await calendar.getByRole('button', { name: 'Add date' }).click();
    await calendar.getByLabel('Hours in one day of a record').fill('7.5');
    const expected = `${monthDays([1, 2, 3, 4, 5, 6]).length - 1} working days in`;
    await expect(count).toContainText(expected);

    const groups = page.locator('#daily-profit-cost-groups');
    const subcontractors = groups.getByTestId('cost-group-subcontractors');
    await subcontractors.getByRole('textbox').fill(`Trades ${run}`);
    await subcontractors.getByRole('combobox').selectOption('fixed');
    await expect(subcontractors.getByText('Changed', { exact: true })).toBeVisible();
    await expect(groups.getByTestId('cost-group-fuel').getByText('Changed', { exact: true })).toHaveCount(0);

    // Nothing is stored before the save of the page.
    expect(need('dates before the save', await db.from('org_non_working_dates').select('work_date').eq('org_id', ORG_ID))).toEqual([]);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toHaveCount(0);

    await page.reload();
    await expect(calendar.getByTestId(`nwd-${closed}`)).toContainText(`Closure ${run}`);
    await expect(calendar.getByRole('button', { name: 'Sat', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(calendar.getByRole('button', { name: 'Sun', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(calendar.getByLabel('Hours in one day of a record')).toHaveValue('7.5');
    await expect(count).toContainText(expected);
    await expect(subcontractors.getByRole('textbox')).toHaveValue(`Trades ${run}`);
    await expect(subcontractors.getByRole('combobox')).toHaveValue('fixed');

    expect(need('plan settings', await db.from('org_revenue_plan_settings').select('enabled, working_weekdays').eq('org_id', ORG_ID).single())).toEqual({ enabled: false, working_weekdays: [1, 2, 3, 4, 5, 6] });
    expect(need('cost groups', await db.from('daily_cost_groups').select('group_key, name, mark').eq('org_id', ORG_ID))).toEqual([{ group_key: 'subcontractors', name: `Trades ${run}`, mark: 'fixed' }]);

    // The date comes off the list again, and the day counts as a working day.
    await calendar.getByTestId(`nwd-${closed}`).getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toHaveCount(0);
    await expect(count).toContainText(`${monthDays([1, 2, 3, 4, 5, 6]).length} working days in`);
    expect(need('dates', await db.from('org_non_working_dates').select('work_date').eq('org_id', ORG_ID))).toEqual([]);
  });
});

test('the Admin prices fuel per litre on a phone, and a second price keeps the first', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withOwnSettings(async () => {
    const item = need('stock item', await db.from('stock_items').select('id, name').eq('org_id', ORG_ID).is('archived_at', null).order('name').limit(1).single());
    await pinEnglishLocale(page);
    await signIn(page, 'admin@acme.test');
    const fuel = await openSetup(page, '#daily-profit-fuel-cost');
    await expect(fuel.getByRole('radio', { name: 'Stock price, from fuel bought into stock' })).toBeChecked();
    await fuel.getByRole('combobox', { name: 'Add a fuel item' }).click();
    await page.getByRole('option', { name: item.name as string }).first().click();
    await expect(fuel.getByRole('button', { name: `Remove ${item.name}` })).toBeVisible();
    await fuel.getByRole('radio', { name: 'The price per litre you enter' }).click();
    await expect(fuel.getByText('No price yet. Fuel has no cost until you add one.')).toBeVisible();

    const addPrice = async (from: string, price: string) => {
      await fuel.getByRole('button', { name: 'New price' }).click();
      const form = page.getByRole('dialog');
      await form.getByLabel('Applies from').fill(from);
      await form.getByLabel('Price per litre').fill(price);
      await form.getByRole('button', { name: 'Save price' }).click();
      return form;
    };
    await expect(await addPrice('2026-07-01', '1.2055')).toHaveCount(0);
    await expect(await addPrice('2026-10-01', '1.25')).toHaveCount(0);
    await expect(await addPrice('2026-07-01', '9')).toContainText('A price already applies from 1 Jul 2026');
    await page.reload();
    await expect(fuel.getByText('until 30 Sep 2026')).toBeVisible();
    await expect(fuel.getByText(/1\.2055/)).toBeVisible();

    const prices = need('prices', await db.from('fuel_prices').select('starts_on, price_per_litre').eq('org_id', ORG_ID).order('starts_on'));
    expect(prices.map((one) => [one.starts_on, Number(one.price_per_litre)])).toEqual([['2026-07-01', 1.2055], ['2026-10-01', 1.25]]);
    expect(need('fuel settings', await db.from('daily_profit_settings').select('fuel_method, fuel_item_ids').eq('org_id', ORG_ID).single())).toEqual({ fuel_method: 'price', fuel_item_ids: [item.id] });
  });
});
