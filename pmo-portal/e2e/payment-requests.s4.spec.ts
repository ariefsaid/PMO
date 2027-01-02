// @e2e-isolation: self-isolated — each test owns its organisation, people, projects, purchases and requests, and deletes the organisation at the end. Payment requests are on only there.
/**
 * Payment requests, stories 4 and 5.
 * Goal oracles: Finance types an accounting reference, imports the references of a spreadsheet and gets one file with every row of the period.
 * An Admin loads the requests of the old system from a made-up file, and sees what happened to each row, each project total and each document link.
 */
import { fileURLToPath } from 'node:url';
import { test, expect, type Locator, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { need, orgToday, serviceClient } from './support/jobJourney';
import { sqlAsOwner } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

const must = need('payment requests, stories 4 and 5');
/** The window of an import carries the name of its step. */
const WIZARD = /^(Import|Match columns|Review before|Some lines were not imported)/;
const SAMPLE = fileURLToPath(new URL('../src/lib/paymentRequests/__fixtures__/history-sample.csv', import.meta.url));

/** An organisation with payment requests on, and one person of a job role in it. */
async function ownOrganisation(jobRole: string) {
  const db = serviceClient('payment-requests.s4');
  const suffix = crypto.randomUUID().slice(0, 8);
  const org = must('organisation', await db.from('organizations').insert({
    name: `Payment requests ${suffix}`, built_in_roles_enabled: true, default_currency: 'IDR', default_timezone: 'Asia/Jakarta',
  }).select('id').single());
  sqlAsOwner(`update public.organizations set payment_requests_enabled = true where id = '${org.id}';`);
  const person = await createJobRoleUser(db, org.id, jobRole);
  const remove = async () => { try { removeJobOrganization(org.id); } finally { await person.remove(); } };
  return { db, orgId: org.id as string, person, remove };
}

/** One request with its bill and payment, and one purchase paid without a request. All are of today. */
async function requestAndDirectPurchase({ db, orgId, person }: Awaited<ReturnType<typeof ownOrganisation>>) {
  const project = must('project', await db.from('projects').insert({ org_id: orgId, name: 'Jetty repair', code: 'PRJ-A', status: 'Ongoing Project', currency: 'IDR' }).select('id').single());
  const supplier = must('supplier', await db.from('companies').insert({ org_id: orgId, name: 'Supplier Alpha', type: 'Vendor' }).select('id').single());
  const id = { request: crypto.randomUUID(), asked: crypto.randomUUID(), direct: crypto.randomUUID(), bill: crypto.randomUUID(), directBill: crypto.randomUUID(), payment: crypto.randomUUID(), directPayment: crypto.randomUUID() };
  const day = orgToday();
  sqlAsOwner(`
    insert into public.procurements (id, org_id, code, title, requested_by_id, project_id, vendor_id, status, total_value, currency) values
      ('${id.asked}', '${orgId}', 'PRC-ASKED', 'Crane rental', '${person.id}', '${project.id}', '${supplier.id}', 'Paid', 12500000, 'IDR'),
      ('${id.direct}', '${orgId}', 'PRC-DIRECT', 'Site signs', '${person.id}', '${project.id}', '${supplier.id}', 'Paid', 890000, 'IDR');
    insert into public.payment_requests (id, org_id, number, status, origin, requester_id, procurement_id, project_id, supplier_id, doc_kind, invoice_number, invoice_date, amount, tax_treatment, tax_amount, currency, description, round, bill_id, bill_state, sent_at)
      values ('${id.request}', '${orgId}', 'PP-0001', 'approved', 'native', '${person.id}', '${id.asked}', '${project.id}', '${supplier.id}', 'rental', 'INV-100', '${day}', 12500000, 'inclusive', 1250000, 'IDR', 'Crane rental', 1, '${id.bill}', 'done', now());
    insert into public.payment_request_readers (org_id, request_id, user_id, reason) values ('${orgId}', '${id.request}', '${person.id}', 'requester');
    insert into public.procurement_invoices (id, org_id, procurement_id, vi_number, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount, payment_request_id) values
      ('${id.bill}', '${orgId}', '${id.asked}', 'VI-0001', 'INV-100', 'Received', '${day}', 12500000, 'IDR', 'inclusive', 1250000, '${id.request}'),
      ('${id.directBill}', '${orgId}', '${id.direct}', 'VI-0002', 'INV-200', 'Received', '${day}', 890000, 'IDR', 'inclusive', 0, null);
    insert into public.payments (id, org_id, procurement_id, invoice_id, pay_number, status, date, amount, currency) values
      ('${id.payment}', '${orgId}', '${id.asked}', '${id.bill}', 'PAY-0001', 'Paid', '${day}', 12500000, 'IDR'),
      ('${id.directPayment}', '${orgId}', '${id.direct}', '${id.directBill}', 'PAY-0002', 'Paid', '${day}', 890000, 'IDR');`);
  return id;
}

async function fileOf(rows: string[][]) {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Sheet1').addRows(rows);
  return { name: 'rows.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await book.xlsx.writeBuffer()) };
}

/** Clicks and reads the spreadsheet that the browser saves: one list of texts for each row, the header first. */
async function savedRows(page: Page, button: Locator): Promise<string[][]> {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await download.path());
  const sheet = book.worksheets[0];
  return Array.from({ length: sheet.rowCount }, (_, at) => Array.from({ length: sheet.columnCount }, (_cell, column) => sheet.getRow(at + 1).getCell(column + 1).text));
}
/** Clicks an action of the list header. A narrow header keeps these actions in its "Export & import" panel, so this opens the panel when it must. */
async function fromHeader(page: Page, name: string) {
  const action = page.getByRole('button', { name, exact: true });
  const panel = page.getByRole('button', { name: 'Export & import', exact: true });
  await expect(action.or(panel).first()).toBeVisible({ timeout: 20_000 });
  if (!await action.isVisible()) await panel.click();
  await action.click();
}
const column = (rows: string[][], header: string) => rows.slice(1).map((cells) => cells[rows[0].indexOf(header)]);
const figure = (dialog: Locator, label: string) => dialog.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');

test('JOB-PR-S4 Finance types an accounting reference on a request', async ({ page }) => {
  const own = await ownOrganisation('finance_officer');
  try {
    const id = await requestAndDirectPurchase(own);
    await own.person.signIn(page);
    await page.goto(`/payment-requests/${id.request}`);
    await expect(page.getByText('Accounting reference', { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Add a reference' }).click();
    await page.getByRole('textbox', { name: /accounting reference/i }).fill('ACC-7001');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('ACC-7001', { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText('ACC-7001', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Change', exact: true })).toBeVisible();
    await expect(page.getByText(/set the accounting reference of the request: ACC-7001/)).toBeVisible();

    // The invoice and the payment have their own reference on the purchase, and the history of the request names it.
    await page.goto(`/procurement/${id.asked}/files`);
    // The row of the payment names the invoice that it pays, so the invoice row is the one without a payment number.
    const invoice = page.getByRole('row').filter({ hasText: 'VI-0001', hasNotText: 'PAY-0001' });
    await invoice.getByRole('button', { name: 'Add a reference' }).click({ timeout: 20_000 });
    await invoice.getByRole('textbox', { name: /accounting reference/i }).fill('ACC-7002');
    await invoice.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(invoice.getByText('ACC-7002', { exact: true })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'PAY-0001' }).getByRole('button', { name: 'Add a reference' })).toBeVisible();
    await page.goto(`/payment-requests/${id.request}`);
    await expect(page.getByText(/set the accounting reference of the invoice: ACC-7002/)).toBeVisible({ timeout: 20_000 });
  } finally { await own.remove(); }
});

test('JOB-PR-S4 Finance sets the reference of the invoice in the window that records its payment', async ({ page }) => {
  const own = await ownOrganisation('finance_officer');
  try {
    const id = await requestAndDirectPurchase(own);
    sqlAsOwner(`delete from public.payments where id = '${id.directPayment}'; update public.procurements set status = 'Vendor Invoiced' where id = '${id.direct}';`);
    await own.person.signIn(page);
    await page.goto(`/procurement/${id.direct}/files`);
    await page.getByRole('button', { name: 'Record payment' }).first().click({ timeout: 20_000 });
    const window = page.getByRole('dialog', { name: 'Mark as Paid?' });
    await window.getByRole('button', { name: 'Add a reference' }).click();
    await window.getByRole('textbox', { name: /accounting reference/i }).fill('ACC-7003');
    await window.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(window.getByText('ACC-7003', { exact: true })).toBeVisible();
    await window.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: 'VI-0002' }).getByText('ACC-7003', { exact: true })).toBeVisible();
  } finally { await own.remove(); }
});

test('JOB-PR-S4 Finance imports references, exports the period with them and reads the monthly counts', async ({ page }) => {
  const own = await ownOrganisation('finance_officer');
  try {
    await requestAndDirectPurchase(own);
    await own.person.signIn(page);
    await page.goto('/payment-requests');

    // Two good rows and one number that does not exist. The preview saves nothing.
    await fromHeader(page, 'Import references');
    const wizard = page.getByRole('dialog', { name: WIZARD });
    await wizard.getByLabel(/choose an \.xlsx file/i).setInputFiles(await fileOf([
      ['Request number', 'Accounting reference', 'Kind'], ['PP-0001', 'ACC-1', ''], ['PP-0001', 'ACC-2', 'bill'], ['PP-9999', 'ACC-3', ''],
    ]));
    await expect(wizard.getByText('Request number does not exist')).toBeVisible({ timeout: 30_000 });
    await wizard.getByRole('button', { name: 'Save 2 rows' }).click();
    await expect(wizard.getByText('References added')).toBeVisible({ timeout: 30_000 });
    await wizard.getByRole('button', { name: 'Done' }).click();
    await expect(wizard).toHaveCount(0);

    // Every request, bill and payment of this month is in the file, with the reference where one is stored.
    await fromHeader(page, 'Export a period');
    const dialog = page.getByRole('dialog', { name: 'Export a period' });
    await expect(figure(dialog, 'Rows')).toHaveText('5', { timeout: 30_000 });
    await expect(figure(dialog, 'Requests')).toHaveText('1');
    await expect(figure(dialog, 'Invoices and payments from a request')).toHaveText('2');
    await expect(figure(dialog, 'Invoices and payments without a request')).toHaveText('2');
    const rows = await savedRows(page, dialog.getByRole('button', { name: 'Export .xlsx' }));
    const listed = (...headers: string[]) => rows.slice(1).map((_, at) => headers.map((header) => column(rows, header)[at])).sort((a, b) => a.join().localeCompare(b.join()));
    expect(listed('Number', 'Kind', 'Origin', 'Request number', 'Amount', 'Accounting reference')).toEqual([
      ['PAY-0001', 'Payment', 'Request', 'PP-0001', '12500000', ''],
      ['PAY-0002', 'Payment', 'Direct', '', '890000', ''],
      ['PP-0001', 'Request', 'Request', 'PP-0001', '12500000', 'ACC-1'],
      ['VI-0001', 'Invoice', 'Request', 'PP-0001', '12500000', 'ACC-2'],
      ['VI-0002', 'Invoice', 'Direct', '', '890000', ''],
    ]);

    // One payment of this month came from a request and one did not.
    await fromHeader(page, 'More payment request actions');
    await page.getByRole('menuitem', { name: 'Monthly counts' }).click();
    const counts = page.getByRole('table', { name: 'Monthly counts' });
    await expect(counts.getByRole('row').nth(1)).toContainText('50%', { timeout: 20_000 });
  } finally { await own.remove(); }
});

test('JOB-PR-S5 an Admin loads the history of the old system and sees what happened to each row', async ({ page }) => {
  const own = await ownOrganisation('administrator');
  const { db, orgId } = own;
  try {
    must('projects', await db.from('projects').insert(['PRJ-A', 'PRJ-B'].map((code) => ({ org_id: orgId, name: `Site ${code}`, code, status: 'Ongoing Project', currency: 'IDR' }))).select('id'));
    // The invoice of one open row is already entered by hand, so the import leaves that row out.
    const supplier = must('supplier', await db.from('companies').insert({ org_id: orgId, name: 'Supplier Beta', type: 'Vendor' }).select('id').single());
    const purchase = crypto.randomUUID();
    sqlAsOwner(`
      insert into public.procurements (id, org_id, code, title, requested_by_id, vendor_id, status, total_value, currency)
        values ('${purchase}', '${orgId}', 'PRC-HAND', 'Site transport', '${own.person.id}', '${supplier.id}', 'Vendor Invoiced', 4800000, 'IDR');
      insert into public.procurement_invoices (org_id, procurement_id, reference_number, status, invoice_date, amount, currency, tax_treatment, tax_amount)
        values ('${orgId}', '${purchase}', 'INV-204', 'Received', '${orgToday()}', 4800000, 'IDR', 'inclusive', 0);`);

    // The link check calls hosts outside the test, so its answer is fixed here. Its own tests cover the check.
    await page.route('**/functions/v1/payment-request-import-links', (route) => (route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
      : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: { checked: 4, reached: 2, not_reached: 2, remaining: 0 } })));

    await own.person.signIn(page);
    await page.goto('/administration/accounting#payment-history');
    await page.getByRole('button', { name: 'Import history' }).click();
    await page.getByRole('textbox', { name: /allowed document hosts/i }).fill('files.example.test');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const wizard = page.getByRole('dialog', { name: WIZARD });
    await wizard.getByLabel(/choose an \.xlsx file/i).setInputFiles(SAMPLE);
    await wizard.getByRole('button', { name: 'Next' }).click();
    await expect(wizard.getByText('Project code PRJ-Z does not exist')).toBeVisible({ timeout: 30_000 });
    await expect(wizard.getByText('Left out: invoice INV-204 of this supplier is already entered by hand')).toBeVisible();
    expect(must('requests before the load', await db.from('payment_requests').select('id').eq('org_id', orgId))).toHaveLength(0);

    await wizard.getByRole('button', { name: 'Load 7 rows' }).click();
    await wizard.getByRole('button', { name: 'Done' }).click({ timeout: 30_000 });

    const result = page.getByRole('dialog', { name: 'History import finished' });
    await expect(result.getByText('7 of 12 rows loaded.')).toBeVisible({ timeout: 30_000 });
    await expect(result.getByTestId('history-records')).toContainText('6');
    await expect(result.getByTestId('history-drafts')).toContainText('1');
    await expect(result.getByTestId('history-refused')).toContainText('4');
    await expect(result.getByTestId('history-left-out')).toContainText('1');
    await expect(result.getByText('4 addresses checked. 2 reached. 2 not reached. Each address stays on its request.')).toBeVisible({ timeout: 30_000 });
    await expect(result.getByRole('table', { name: 'Total per project' }).getByRole('row').filter({ hasText: 'PRJ-B' })).toContainText('H-0006 refused');

    const refused = await savedRows(page, result.getByRole('button', { name: 'Download refused and left out rows' }));
    expect(refused.slice(1).map((cells) => cells[0])).toEqual(['H-0001', 'H-0006', 'H-0007', 'H-0008', 'H-0009']);

    // The closed rows are records only, the open row is a draft, and no bill or payment is made.
    const stored = must('requests after the load', await db.from('payment_requests').select('number, status').eq('org_id', orgId)) as { number: string; status: string }[];
    expect(stored.map(({ number, status }) => `${number} ${status}`).sort()).toEqual([
      'OLD-0001 imported', 'OLD-0002 draft', 'OLD-0003 imported', 'OLD-0004 imported', 'OLD-0011 imported', 'OLD-0012 imported', 'OLD-0200 imported',
    ]);
    expect(must('payments', await db.from('payments').select('id').eq('org_id', orgId))).toHaveLength(0);

    await result.getByRole('button', { name: 'Done' }).click();

    // The card still names the last import after the page loads again.
    await page.reload();
    const history = page.getByRole('region', { name: 'History from the old system' });
    await expect(history.getByText('Last import')).toBeVisible({ timeout: 20_000 });
    await expect(figure(history, 'Loaded')).toHaveText('7');
    await expect(figure(history, 'Refused')).toHaveText('4');

    // The same file again changes nothing.
    await page.getByRole('button', { name: 'Import history' }).click();
    await page.getByRole('textbox', { name: /allowed document hosts/i }).fill('files.example.test');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await wizard.getByLabel(/choose an \.xlsx file/i).setInputFiles(SAMPLE);
    await wizard.getByRole('button', { name: 'Next' }).click();
    await expect(wizard.getByText('Project code PRJ-Z does not exist')).toBeVisible({ timeout: 30_000 });
    await wizard.getByRole('button', { name: 'Load 0 rows' }).click();
    await wizard.getByRole('button', { name: 'Done' }).click({ timeout: 30_000 });
    const repeated = page.getByRole('dialog', { name: 'History import finished' });
    await expect(repeated.getByTestId('history-unchanged')).toContainText('7');
    await expect(repeated.getByRole('table', { name: 'Total per project' })).toBeVisible();
  } finally { await own.remove(); }
});
