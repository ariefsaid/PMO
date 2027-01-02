// @e2e-isolation: self-isolated — each run creates its own two projects, purchases, claim and disposable logins, and deletes them after the test. It changes no shared setting or role.
/**
 * JOB-DP-claim-purchase — an Engineer pays a purchase with an expense claim and names that purchase on the line. Daily profit then
 * counts the spending once: the purchase gives the cost and the line adds nothing. Without the link the same spending counts twice.
 * Every name and amount is made up.
 */
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { ORG_ID, need, ownProject, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';
import { choose } from './support/pickerChoice';
import { waitForFonts } from './helpers';

test.setTimeout(180_000);
test.use({ viewport: { width: 1440, height: 900 } });

const db = serviceClient('JOB-DP-claim-purchase');
const DAY = '2026-07-14';
const made = { projects: [] as string[], purchases: [] as string[], claims: [] as string[] };

/** A purchase of 300 that was delivered on the day, so it has a cost in daily profit. */
function buy(project: string, requester: string, title: string): string {
  const [id, item, receipt] = [randomUUID(), randomUUID(), randomUUID()];
  sqlAsOwner(`set session_replication_role = replica;
    insert into public.procurements (id, org_id, project_id, title, status, currency, requested_by_id, po_number)
      select '${id}', org_id, id, '${title}', 'Ordered', currency, '${requester}', 'PO-${title.slice(-9)}' from public.projects where id = '${project}';
    insert into public.procurement_items (id, org_id, procurement_id, name, quantity, rate) values ('${item}', '${ORG_ID}', '${id}', 'Made-up cable', 3, 100);
    insert into public.procurement_receipts (id, org_id, procurement_id, status, receipt_date) values ('${receipt}', '${ORG_ID}', '${id}', 'Complete', '${DAY}');
    insert into public.procurement_receipt_lines (receipt_id, item_id, org_id, quantity, recorded_by) values ('${receipt}', '${item}', '${ORG_ID}', 3, '${requester}');`);
  made.purchases.push(id);
  return id;
}

test.afterEach(async () => {
  const list = (ids: string[]) => ids.splice(0).map((id) => `'${id}'`).join(', ') || 'null';
  const [claims, purchases, projects] = [list(made.claims), list(made.purchases), list(made.projects)];
  sqlAsOwner(`set session_replication_role = replica;
    delete from public.expense_claim_lines where claim_id in (${claims});
    delete from public.expense_claims where id in (${claims});
    delete from public.procurement_receipt_lines where receipt_id in (select id from public.procurement_receipts where procurement_id in (${purchases}));
    delete from public.procurement_receipts where procurement_id in (${purchases});
    delete from public.procurement_items where procurement_id in (${purchases});
    delete from public.procurements where id in (${purchases});
    delete from public.record_changes where entity_id in (${[claims, purchases, projects].join(', ')});
    delete from public.projects where id in (${projects});`);
});

const noSideScroll = async (page: Page) => {
  await waitForFonts(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
};

test('JOB-DP-claim-purchase an Engineer names the purchase that a claim line paid, and daily profit counts the spending once', async ({ page }, info) => {
  const run = runId('dpn');
  const engineer = await jobRoleUser({ service: db, jobRole: 'engineer', role: 'Engineer', run: runId('dpn-eng') });
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('dpn-exec') });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  try {
    const road = await ownProject(db, `${run} road`);
    const bridge = await ownProject(db, `${run} bridge`);
    made.projects.push(road, bridge);
    const cable = buy(road, engineer.id, `${run} cable`);
    buy(bridge, engineer.id, `${run} bolts`);
    buy(road, exec.id, `${run} private order`);
    const title = `${run} cash purchases`;
    const line = (at: number) => page.getByRole('group', { name: `Expense line ${at}` });
    const purchaseOf = (at: number) => line(at).getByRole('combobox', { name: /^Purchase/ });
    const fill = async (at: number, description: string, amount: string) => {
      await line(at).getByLabel(/^Date/).fill(DAY);
      await line(at).getByLabel(/^Type/).selectOption('Other');
      await line(at).getByLabel(/^Description/).fill(description);
      await line(at).getByRole('textbox', { name: 'Amount' }).fill(amount);
    };
    const pickProject = (name: string) => choose(page, page.locator('main'), /^Project$/, `${run} ${name}`, new RegExp(`${run} ${name}`));

    await test.step('the Engineer names the purchase on the line of a new claim', async () => {
      await engineer.signIn(page);
      await page.goto('/expenses/new');
      await page.getByRole('textbox', { name: 'Title' }).fill(title);
      await expect(page.getByRole('combobox', { name: /^Purchase/ })).toHaveCount(0);
      await pickProject('road');
      await fill(1, 'Cable, paid in cash', '300');
      await page.getByRole('button', { name: 'Add line' }).click();
      await fill(2, 'Parking', '50');
      await expect(purchaseOf(1)).toHaveAccessibleDescription(/counts once in daily profit/);
      await purchaseOf(1).click();
      // Only the purchases of this project that the Engineer can open, and no price.
      await expect(page.getByRole('option', { name: new RegExp(`${run} cable`) })).toBeVisible();
      await expect(page.getByRole('option', { name: /bolts|private order/ })).toHaveCount(0);
      await expect(page.getByRole('listbox')).not.toContainText('300');
      await page.keyboard.press('Escape');
      await choose(page, line(1), /^Purchase/, 'cable', new RegExp(`${run} cable`));
      await expect(purchaseOf(1)).toContainText(`${run} cable`);
      await shot('new-claim-1440');
    });
    await shotBoth(page, 'claim-purchase-01');

    await test.step('another project: the line keeps its purchase, says why it does not fit, and nothing is saved', async () => {
      await pickProject('bridge');
      await expect(purchaseOf(1)).toContainText(`${run} cable`);
      await expect(line(1)).toContainText('This purchase belongs to another project.');
      await shot('new-claim-other-project-1440');
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page).toHaveURL(/\/expenses\/new$/);
      await pickProject('road');
      await expect(line(1)).not.toContainText('belongs to another project');
    });
    await shotBoth(page, 'claim-purchase-02');

    await test.step('the same form fits a phone', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(purchaseOf(1)).toContainText(`${run} cable`);
      await noSideScroll(page);
      await purchaseOf(1).scrollIntoViewIfNeeded();
      await shot('new-claim-390');
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await shotBoth(page, 'claim-purchase-03');

    await test.step('the saved claim shows the purchase as a link, on a desktop and on a phone', async () => {
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page).toHaveURL(/\/expenses\/[0-9a-f-]{36}$/);
      made.claims.push(page.url().split('/').pop()!);
      const link = page.getByRole('link', { name: new RegExp(`Purchase: .*${run} cable`) });
      await expect(link).toBeVisible();
      await shot('claim-1440');
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(link).toBeVisible();
      await noSideScroll(page);
      await shot('claim-390');
      await page.getByText('Cable, paid in cash').click();
      await expect(page.getByRole('dialog').getByRole('combobox', { name: /^Purchase/ })).toContainText(`${run} cable`);
      await shot('line-390');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/procurement/${cable}`));
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await shotBoth(page, 'claim-purchase-04');

    const claim = made.claims[0];
    const stored = need('stored lines', await db.from('expense_claim_lines').select('description, procurement_id').eq('claim_id', claim).order('amount'));
    expect(stored).toEqual([{ description: 'Parking', procurement_id: null }, { description: 'Cable, paid in cash', procurement_id: cable }]);
    sqlAsOwner(`set session_replication_role = replica; update public.expense_claims set status = 'Approved', approved_by_id = '${exec.id}', approved_at = now() where id = '${claim}';`);

    const readDay = async () => {
      await page.goto(`/daily-profit?project=${road}&from=2026-07-01&to=2026-07-31&day=${DAY}`);
      const panel = page.getByRole('dialog');
      await expect(panel.getByTestId('daily-profit-day-groups')).toBeVisible({ timeout: 30_000 });
      return { materials: panel.getByTestId('daily-profit-group-materials'), expenses: panel.getByTestId('daily-profit-group-expenses') };
    };

    await test.step('the Executive reads the spending once: the purchase costs 300 and the claim adds only the parking', async () => {
      await exec.signIn(page);
      // The private order of the same project cost 300 on the same day, so the purchases give 600.
      const day = await readDay();
      await expect(day.materials).toContainText('600');
      await expect(day.expenses).toContainText('50');
      await expect(day.expenses).not.toContainText('350');
      await shot('day-once-1440');
    });
    await shotBoth(page, 'claim-purchase-05');

    await test.step('without the link the same spending counts twice', async () => {
      // The lines of an approved claim are frozen for every person, so the database owner takes the link away.
      sqlAsOwner(`set session_replication_role = replica; update public.expense_claim_lines set procurement_id = null where claim_id = '${claim}';`);
      const day = await readDay();
      await expect(day.materials).toContainText('600');
      await expect(day.expenses).toContainText('350');
    });
    await shotBoth(page, 'claim-purchase-06');
  } finally {
    await engineer.removeLogin();
    await exec.removeLogin();
  }
});

async function shotBoth(page: import('@playwright/test').Page, name: string) {
  const before = page.viewportSize();
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height }).catch(() => {});
    await page.waitForTimeout(700);
    await page.screenshot({ path: `/tmp/dp-shots/${name}-${width}.png`, fullPage: true }).catch(() => {});
  }
  if (before) await page.setViewportSize(before).catch(() => {});
  await page.waitForTimeout(300);
}
