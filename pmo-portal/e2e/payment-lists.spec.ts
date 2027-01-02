// @e2e-isolation: self-isolated — its own organisation with payment requests on, two Finance users, one Billing Officer, one Executive, one requester, projects, purchases and received bills; one browser context per person; deletes the organisation and its users in finally.
// UJ-3 (Finance, Executive). Goal: Finance builds one list of what to pay and sends it, the named person decides each line, and another Finance user records each payment.
import { test, expect, type Browser, type Locator, type Page } from '@playwright/test';
import { waitForFonts } from './helpers';
import { inDays, need, serviceClient, sql } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(240_000);

const WHO = 'payment lists';
type Bill = { title: string; amounts: number[]; project?: 'Plant' | 'Warehouse'; paid?: number };

const quote = (value: string | null) => (value === null ? 'null' : `'${value}'`);
const money = (amount: number) => `IDR ${amount.toLocaleString('en-US')}`;

/** An organisation with the switch on, its people, and one purchase with received bills for each entry. */
async function paymentOrg(browser: Browser, bills: Bill[]) {
  const db = serviceClient(WHO);
  const must = need(WHO);
  const suffix = crypto.randomUUID().slice(0, 8);
  const org = must('organisation', await db.from('organizations').insert({
    name: `Payment lists ${suffix}`, default_currency: 'IDR', default_timezone: 'Asia/Jakarta', built_in_roles_enabled: true, payment_requests_enabled: true,
  }).select('id').single());
  const person = (displayName: string, jobRole: string) => jobRoleUser({ service: db, org: org.id, jobRole, displayName });
  const builder = await person('Builder Finance', 'finance_officer');
  const payer = await person('Payer Finance', 'finance_officer');
  const billing = await person('Billing Officer', 'billing_officer');
  const executive = await person('Deciding Executive', 'executive');
  const requester = await person('Requesting Manager', 'project_manager');
  const project = {} as Record<'Plant' | 'Warehouse', string>;
  for (const name of ['Plant', 'Warehouse'] as const) {
    project[name] = must('project', await db.from('projects').insert({ org_id: org.id, name, status: 'Ongoing Project', currency: 'IDR', project_manager_id: requester.id }).select('id').single()).id;
  }
  const vendor = must('supplier', await db.from('companies').insert({ org_id: org.id, name: `Supplier ${suffix}`, type: 'Vendor' }).select('id').single());
  // Bills that Finance already received: the steps before this job belong to other journeys.
  const rows = bills.map((bill, index) => {
    const id = crypto.randomUUID();
    const total = bill.amounts.reduce((sum, amount) => sum + amount, 0);
    return `insert into procurements (id, org_id, code, title, requested_by_id, project_id, vendor_id, status, total_value, approved_total_value, approved_by_id, currency)
      values ('${id}', '${org.id}', 'PL-${index}-${suffix}', '${bill.title}', '${requester.id}', ${quote(bill.project ? project[bill.project] : null)}, '${vendor.id}', 'Vendor Invoiced', ${total}, ${total}, '${executive.id}', 'IDR');
      ${bill.amounts.map((amount, n) => { const invoice = crypto.randomUUID(); return `insert into procurement_invoices (id, org_id, procurement_id, reference_number, vi_number, status, invoice_date, amount, currency, tax_treatment, tax_amount)
        values ('${invoice}', '${org.id}', '${id}', 'INV-${index}-${n}', 'INV-${index}-${n}', '${bill.paid === n ? 'Paid' : 'Received'}', '${inDays(-10 - index)}', ${amount}, 'IDR', 'inclusive', 0);
        ${bill.paid === n ? `insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values ('${org.id}', '${id}', '${invoice}', 'Paid', '${inDays(-1)}', ${amount}, 'IDR');` : ''}`; }).join('\n')}`;
  });
  sql(`set session_replication_role = replica;\n${rows.join('\n')}`);
  const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
  return {
    db, org: org.id, builder, payer, billing, executive,
    async open(who: typeof builder, viewport = { width: 1440, height: 900 }) {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      const page = await context.newPage();
      await who.signIn(page);
      return page;
    },
    async remove() {
      for (const context of contexts) await context.close();
      removeJobOrganization(org.id);
      for (const who of [builder, payer, billing, executive, requester]) await who.cleanup();
    },
  };
}

const lines = (page: Page) => page.locator('[data-testid^="list-line-"]');
const lineOf = (page: Page, title: string) => lines(page).filter({ has: page.getByText(title, { exact: true }) });

/** Start a list for one day from the index page. */
async function newList(page: Page, day: string) {
  await page.goto('/finance/payment-lists');
  await page.getByRole('button', { name: 'New list' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/Planned date/).fill(day);
  await form.getByRole('button', { name: 'Create list' }).click();
  await expect(page).toHaveURL(/\/finance\/payment-lists\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.getByTestId('total-proposed')).toBeVisible({ timeout: 20_000 });
}

/** Put the named bills on the open draft through the picker. */
async function addBills(page: Page, titles: string[]) {
  await page.getByRole('button', { name: 'Add a bill or claim' }).first().click();
  const picker = page.getByRole('dialog');
  for (const title of titles) await picker.getByRole('checkbox', { name: `Choose ${title}`, exact: true }).click();
  await picker.getByRole('button', { name: `Add ${titles.length}`, exact: true }).click();
  await expect(picker).toBeHidden({ timeout: 20_000 });
}

async function sendTo(page: Page, name: string, count: number) {
  await page.getByRole('combobox', { name: 'Decided by' }).selectOption({ label: name });
  await page.getByRole('button', { name: new RegExp(`^Send ${count} bills?`) }).click();
  await expect(page.getByText('Waiting for a decision').first()).toBeVisible({ timeout: 20_000 });
}

const figure = (page: Page, id: string): Locator => page.getByTestId(id);

test('UJ-3 Finance sends 12 bills, the Executive decides each one, and another Finance user pays the nine chosen', async ({ browser }) => {
  const bills: Bill[] = Array.from({ length: 12 }, (_, n) => ({ title: `Bill ${String(n + 1).padStart(2, '0')}`, amounts: [(n + 1) * 1_000_000], project: n % 2 ? 'Warehouse' : 'Plant' }));
  const titles = bills.map((bill) => bill.title);
  const world = await paymentOrg(browser, bills);
  try {
    // 1. Finance builds the list, changes the order by a typed number, and sends it to the named person.
    const building = await world.open(world.builder);
    await newList(building, inDays(3));
    await addBills(building, titles);
    await expect(lines(building)).toHaveCount(12, { timeout: 20_000 });
    await expect(figure(building, 'total-proposed')).toContainText(money(78_000_000));
    await expect(figure(building, 'total-proposed')).toContainText('12 bills');
    // A drag, a typed number and the keyboard each move a line, and the saved order follows.
    const first = (count: number) => lines(building).locator('.font-medium').filter({ hasText: /^Bill \d\d$/ }).allTextContents().then((all) => all.slice(0, count));
    const grip = await lineOf(building, 'Bill 03').locator('[data-testid^="drag-"]').boundingBox();
    const target = await lineOf(building, 'Bill 01').boundingBox();
    if (!grip || !target) throw new Error('the draft shows no grip or no first line');
    await building.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await building.mouse.down();
    await building.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 6 });
    await building.mouse.move(target.x + 20, target.y + 4, { steps: 4 });
    await building.mouse.up();
    await expect.poll(() => first(3), { timeout: 20_000 }).toEqual(['Bill 03', 'Bill 01', 'Bill 02']);
    await building.getByRole('button', { name: 'Actions for Bill 03' }).focus();
    await building.keyboard.press('Enter');
    await expect(building.getByRole('menuitem', { name: 'Move down' })).toBeVisible();
    await building.getByRole('menuitem', { name: 'Move down' }).press('Enter');
    await expect.poll(() => first(3), { timeout: 20_000 }).toEqual(['Bill 01', 'Bill 03', 'Bill 02']);
    const position = lineOf(building, 'Bill 12').getByRole('textbox', { name: 'Priority of Bill 12' });
    await position.fill('1');
    await position.press('Enter');
    await expect(lines(building).first()).toContainText('Bill 12', { timeout: 20_000 });
    await sendTo(building, 'Deciding Executive', 12);
    const list = new URL(building.url()).pathname;

    // 2. The sender can read the list and cannot decide it.
    await expect(building.getByText('Only Deciding Executive decides this list')).toBeVisible();
    await expect(building.getByRole('radio')).toHaveCount(0);

    // 3. The Executive decides each line in the order Finance gave. The totals follow each choice.
    const deciding = await world.open(world.executive);
    await deciding.goto(list);
    await expect(lines(deciding)).toHaveCount(12, { timeout: 20_000 });
    await expect(lines(deciding).first()).toContainText('Bill 12');
    await expect(deciding.getByRole('button', { name: 'Send the decision' })).toBeDisabled();
    const notNow = ['Bill 10', 'Bill 11', 'Bill 12'];
    for (const title of notNow) await lineOf(deciding, title).getByRole('radio', { name: 'Not now' }).click();
    await expect(figure(deciding, 'total-not-now')).toContainText(money(33_000_000));
    await expect(figure(deciding, 'total-undecided')).toContainText('9 of 12 bills');
    await lineOf(deciding, 'Bill 01').getByRole('radio', { name: 'Pay', exact: true }).click();
    await expect(figure(deciding, 'total-pay')).toContainText(money(1_000_000));
    await deciding.getByRole('button', { name: 'Comment on Bill 12' }).click();
    const comment = deciding.getByRole('dialog');
    await comment.getByRole('textbox', { name: /^Comment/ }).fill('Wait for the client');
    await comment.getByRole('button', { name: 'Save' }).click();
    await deciding.getByRole('button', { name: 'Mark the rest Pay' }).click();
    await expect(figure(deciding, 'total-pay')).toContainText(money(45_000_000));
    await expect(figure(deciding, 'total-pay')).toContainText('9 of 12 bills');
    await deciding.getByRole('button', { name: 'Send the decision' }).click();
    await expect(deciding.getByText('Ready to pay').first()).toBeVisible({ timeout: 20_000 });

    // 4. Another Finance user records the nine payments. Each line keeps its date and its reference.
    const paying = await world.open(world.payer);
    await paying.goto(list);
    await expect(figure(paying, 'total-to-pay')).toContainText(money(45_000_000), { timeout: 20_000 });
    await expect(figure(paying, 'total-postponed')).toContainText('3 bills');
    await expect(lineOf(paying, 'Bill 12')).toContainText('Wait for the client');
    await expect(lineOf(paying, 'Bill 12').getByRole('button', { name: /^Record payment/ })).toHaveCount(0);
    for (const [n, title] of titles.slice(0, 9).entries()) {
      await lineOf(paying, title).getByRole('button', { name: /^Record payment/ }).click();
      await paying.getByRole('textbox', { name: /Bank reference/ }).fill(`TRF-${n + 1}`);
      await paying.getByRole('button', { name: 'Save payment' }).click();
      await expect(lineOf(paying, title)).toContainText(`Reference TRF-${n + 1}`, { timeout: 20_000 });
      await expect(lineOf(paying, title)).toContainText(/Paid \d/);
    }
    await expect(figure(paying, 'total-paid')).toContainText(money(45_000_000));
    await expect(paying.getByText('Done', { exact: true }).first()).toBeVisible({ timeout: 20_000 });

    // 5. The records agree: nine bills are paid, three wait for a later list.
    const payments = need(WHO)('payments', await world.db.from('payments').select('status, date, amount, reference_number').eq('org_id', world.org));
    expect(payments).toHaveLength(9);
    expect(payments.every((row) => row.status === 'Paid' && row.date)).toBe(true);
    const recorded = need(WHO)('events', await world.db.from('payment_list_events').select('actor_id').eq('org_id', world.org).eq('kind', 'line_paid'));
    expect(recorded.map((row) => row.actor_id)).toEqual(Array(9).fill(world.payer.id));
    expect(payments.map((row) => row.reference_number).sort()).toEqual(titles.slice(0, 9).map((_, n) => `TRF-${n + 1}`));
    expect(payments.reduce((sum, row) => sum + Number(row.amount), 0)).toBe(45_000_000);
    await paying.goto('/finance/payment-lists');
    await expect(paying.getByRole('row').filter({ hasText: '12 bills' })).toContainText('Done', { timeout: 20_000 });
  } finally { await world.remove(); }
});

test('Finance adds purchases to a list from Payables and reads which bills were left out', async ({ browser }) => {
  const world = await paymentOrg(browser, [
    { title: 'Three bills', amounts: [4_000_000, 2_000_000, 1_000_000], paid: 2, project: 'Plant' },
    { title: 'One bill', amounts: [3_000_000] },
    { title: 'Not chosen', amounts: [9_000_000] },
  ]);
  try {
    const page = await world.open(world.builder);
    await page.goto('/finance/payables');
    const row = (title: string) => page.getByRole('row').filter({ hasText: title });
    await row('Three bills').getByRole('checkbox').click({ timeout: 20_000 });
    await row('One bill').getByRole('checkbox').click();
    await expect(page.getByText('2 selected', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export selected' })).toBeVisible();
    await page.getByRole('button', { name: 'Add to list' }).click();
    await page.getByRole('button', { name: 'New list with this selection' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel(/Planned date/).fill(inDays(5));
    await form.getByRole('button', { name: 'Create list' }).click();

    // The answer names what went on the list, and the paid bill stays out with its reason.
    const answer = page.getByRole('dialog', { name: 'Added 3 bills from 2 purchases' });
    await expect(answer).toBeVisible({ timeout: 20_000 });
    await expect(answer.getByRole('row').filter({ hasText: 'Three bills' })).toContainText('No amount left to pay');
    await answer.getByRole('link', { name: 'Open the list' }).click();
    await expect(lines(page)).toHaveCount(3, { timeout: 20_000 });
    await expect(figure(page, 'total-proposed')).toContainText(money(9_000_000));
    await expect(page.getByText('Not chosen')).toHaveCount(0);
  } finally { await world.remove(); }
});

test('the Executive decides on a phone: targets are 44 pixels high and the total stays in view', async ({ browser }) => {
  const bills: Bill[] = Array.from({ length: 6 }, (_, n) => ({ title: `Phone bill ${n + 1}`, amounts: [(n + 1) * 1_000_000] }));
  const world = await paymentOrg(browser, bills);
  try {
    const building = await world.open(world.builder);
    await newList(building, inDays(2));
    await addBills(building, bills.map((bill) => bill.title));
    await sendTo(building, 'Deciding Executive', 6);

    const phone = await world.open(world.executive, { width: 390, height: 844 });
    await phone.goto(new URL(building.url()).pathname);
    await expect(lines(phone)).toHaveCount(6, { timeout: 20_000 });
    await waitForFonts(phone);
    for (const target of [lineOf(phone, 'Phone bill 1').getByRole('radio', { name: 'Pay', exact: true }), phone.getByRole('button', { name: 'Comment on Phone bill 1' }), phone.getByRole('button', { name: 'Send the decision' })]) {
      await expect.poll(async () => Math.round((await target.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(44);
    }
    for (const [n, bill] of bills.entries()) await lineOf(phone, bill.title).getByRole('radio', { name: n < 4 ? 'Pay' : 'Not now', exact: true }).click();
    await expect(figure(phone, 'total-pay')).toBeInViewport();
    await expect(figure(phone, 'total-pay')).toContainText(money(10_000_000));
    await expect(phone.getByText('4 pay · 2 not now')).toBeInViewport();
    await expect.poll(() => phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await phone.getByRole('button', { name: 'Send the decision' }).click();
    await expect(phone.getByText('Ready to pay').first()).toBeVisible({ timeout: 20_000 });
  } finally { await world.remove(); }
});

test('Finance takes an unpaid bill off a decided list, a payment on the purchase ends its line, and the Billing Officer sees no list', async ({ browser }) => {
  const world = await paymentOrg(browser, [
    { title: 'Withdrawn bill', amounts: [4_000_000], project: 'Plant' }, { title: 'Bill paid elsewhere', amounts: [3_000_000], project: 'Plant' }, { title: 'Last bill', amounts: [2_000_000] },
  ]);
  const titles = ['Withdrawn bill', 'Bill paid elsewhere', 'Last bill'];
  try {
    const building = await world.open(world.builder);
    await newList(building, inDays(3));
    await addBills(building, titles);
    await sendTo(building, 'Deciding Executive', 3);
    const list = new URL(building.url()).pathname;
    const deciding = await world.open(world.executive);
    await deciding.goto(list);
    await deciding.getByRole('button', { name: 'Mark the rest Pay' }).click({ timeout: 20_000 });
    await deciding.getByRole('button', { name: 'Send the decision' }).click();
    await expect(deciding.getByText('Ready to pay').first()).toBeVisible({ timeout: 20_000 });

    // 1. Finance takes one bill off the decided list. The reason is required and the history keeps it.
    const paying = await world.open(world.payer);
    await paying.goto(list);
    await expect(lines(paying)).toHaveCount(3, { timeout: 20_000 });
    await lineOf(paying, 'Withdrawn bill').getByRole('button', { name: 'Actions for Withdrawn bill' }).click();
    await paying.getByRole('menuitem', { name: 'Take off the list' }).click();
    const dialog = paying.getByRole('dialog', { name: 'Withdrawn bill' });
    await dialog.getByRole('button', { name: 'Take off the list' }).click();
    await expect(dialog.getByText('Write why it leaves the list')).toBeVisible();
    await dialog.getByRole('textbox', { name: /Why does it leave the list/ }).fill('The supplier withdrew it');
    await dialog.getByRole('button', { name: 'Take off the list' }).click();
    await expect(lines(paying)).toHaveCount(2, { timeout: 20_000 });

    // 2. The purchase of another line is paid on its own page while the payer has the form open. The line has ended, so nothing is paid twice.
    await lineOf(paying, 'Bill paid elsewhere').getByRole('button', { name: /^Record payment/ }).click();
    await paying.getByRole('textbox', { name: /Bank reference/ }).fill('TRF-TWICE');
    const must = need(WHO);
    const purchase = must('purchase', await world.db.from('procurements').select('id').eq('org_id', world.org).eq('title', 'Bill paid elsewhere').single()).id;
    sql(`insert into payments (org_id, procurement_id, invoice_id, status, date, amount, currency) select org_id, procurement_id, id, 'Paid', '${inDays(0)}', amount, currency from procurement_invoices where procurement_id = '${purchase}'`);
    await paying.getByRole('button', { name: 'Save payment' }).click();
    await expect(lineOf(paying, 'Bill paid elsewhere')).toContainText('Nothing is left to pay on this list', { timeout: 20_000 });
    expect(must('payments', await world.db.from('payments').select('id').eq('procurement_id', purchase))).toHaveLength(1);

    // 3. The last payment finishes the list.
    await lineOf(paying, 'Last bill').getByRole('button', { name: /^Record payment/ }).click();
    await paying.getByRole('textbox', { name: /Bank reference/ }).fill('TRF-LAST');
    await paying.getByRole('button', { name: 'Save payment' }).click();
    await expect(paying.getByText('Done', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    const removed = must('events', await world.db.from('payment_list_events').select('comment, actor_id').eq('org_id', world.org).eq('kind', 'line_removed'));
    expect(removed).toEqual([{ comment: 'The supplier withdrew it', actor_id: world.payer.id }]);

    // 4. The bill is free: the builder puts it on a new list.
    await newList(building, inDays(10));
    await addBills(building, ['Withdrawn bill']);
    await expect(lines(building)).toHaveCount(1, { timeout: 20_000 });

    // 5. The Billing Officer reads no payment: no menu entry, and no list behind its address. Payment requests stay, as for every account.
    await expect(paying.getByRole('link', { name: 'Payment lists', exact: true }).first()).toBeVisible();
    const billing = await world.open(world.billing);
    await expect(billing.getByRole('link', { name: 'Payment requests', exact: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(billing.getByRole('link', { name: 'Payment lists', exact: true })).toHaveCount(0);
    for (const address of ['/finance/payment-lists', list]) {
      await billing.goto(address);
      await expect(billing.getByText('Finance is available to Finance, Executive and Admin roles.')).toBeVisible({ timeout: 20_000 });
      await expect(lines(billing)).toHaveCount(0);
    }
  } finally { await world.remove(); }
});
