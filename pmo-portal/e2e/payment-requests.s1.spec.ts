// @e2e-isolation: self-isolated — owns its organisation with its people, project, supplier and received purchase, because the payment request switch belongs to the whole organisation; deletes all of it afterwards.
/**
 * Payment requests, story 1: an Admin sets them up, and a member starts, saves, sends, follows, corrects and cancels a request.
 * Goal oracle: what each person reads on the screen of the request, signed in as that person.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { exactly, pickComboboxOption, visibleToast } from './helpers';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);
test.use({ actionTimeout: 20_000 });

type Person = Awaited<ReturnType<typeof createJobRoleUser>>;
const PDF = { mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF') };
const DOCUMENTS = [{ name: 'Supplier invoice', from: null, tax: false }, { name: 'Tax invoice', from: 3000, tax: true }, { name: 'Delivery note', from: null, tax: false }] as const;

const db = serviceClient('payment requests');
let orgId = '';
let people: Record<'admin' | 'asker' | 'manager' | 'finance' | 'stranger', Person>;
let project = { id: '', name: '' };
let supplier = { id: '', name: '' };
let purchase = { id: '', title: '' };

test.beforeEach(async () => {
  const tag = runId('pay-request');
  orgId = crypto.randomUUID();
  ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, default_currency: 'USD', built_in_roles_enabled: true }));
  const [admin, asker, manager, finance, stranger] = await Promise.all(['administrator', 'site_supervisor', 'project_manager', 'finance_manager', 'engineer'].map((role) => createJobRoleUser(db, orgId, role)));
  people = { admin, asker, manager, finance, stranger };
  project = need('project', await db.from('projects').insert({ org_id: orgId, name: `${tag} Substation`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id }).select('id, name').single());
  ok('project approver', await db.from('spend_approvers').insert({ org_id: orgId, project_id: project.id, profile_id: manager.id }));
  supplier = need('supplier', await db.from('companies').insert({ org_id: orgId, name: `${tag} Lifting`, type: 'Vendor' }).select('id, name').single());
  purchase = need('received purchase', await db.from('procurements').insert({
    org_id: orgId, title: `${tag} Cable drums`, status: 'Received', requested_by_id: asker.id, approved_by_id: manager.id, vendor_id: supplier.id, project_id: project.id, budget_category: 'Materials',
    currency: 'USD', total_value: 5000, approved_total_value: 5000,
  }).select('id, title').single());
  ok('purchase request', await db.from('purchase_requests').insert({ org_id: orgId, procurement_id: purchase.id, status: 'Approved' }));
  ok('receipt', await db.from('procurement_receipts').insert({ org_id: orgId, procurement_id: purchase.id, status: 'Complete', receipt_date: inDays(-14) }));
});

test.afterEach(async () => {
  if (orgId) removeJobOrganization(orgId);
  for (const person of Object.values(people ?? {})) await person.remove();
  orgId = '';
});

/** Payment requests as an Admin leaves them: on, numbered from PAY-021, with three documents for goods. */
async function alreadySetUp() {
  ok('switch', await db.from('organizations').update({ payment_requests_enabled: true }).eq('id', orgId));
  ok('number', await db.from('payment_request_settings').upsert({ org_id: orgId, number_prefix: 'PAY-', number_width: 3, next_number: 21 }, { onConflict: 'org_id' }));
  ok('documents', await db.from('payment_required_documents').insert(DOCUMENTS.map((d, i) => ({ org_id: orgId, kind: 'goods', name: d.name, min_amount: d.from, tax_document: d.tax, sort: i + 1 }))));
}

const form = (page: Page) => page.getByTestId('payment-request-form');
const record = (page: Page) => page.getByTestId('payment-request-record');
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send request' });
const documentRow = (page: Page, name: string) => page.getByTestId('request-document-row').filter({ hasText: name });

async function choose(page: Page, button: Locator, file: string) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await picker.setFiles({ name: file, ...PDF });
}
const opened = (page: Page, file: string) => page.getByTestId('request-file-viewer').and(page.getByRole('region', { name: file, exact: true }));
const attach = (page: Page, document: string, file: string) => choose(page, page.getByRole('button', { name: `Attach ${document}` }), file);

async function fillInvoice(page: Page, facts: { description: string; number: string; amount: string; tax: string }) {
  const fields = form(page);
  await fields.getByLabel(/^Description/).fill(facts.description);
  await fields.getByLabel(/^Invoice number/).fill(facts.number);
  await fields.getByLabel(/^Invoice date/).fill(inDays(-10));
  await fields.getByLabel(/^Amount/).fill(facts.amount);
  await fields.getByLabel(/^Tax treatment/).selectOption('exclusive');
  await fields.getByLabel(/^Tax amount/).fill(facts.tax);
}

async function startFromPurchase(page: Page) {
  await page.goto(`/procurement/${purchase.id}`);
  await page.getByTestId('record-header').getByRole('link', { name: 'Request payment' }).click();
  await expect(form(page)).toBeVisible({ timeout: 20_000 });
  await form(page).getByLabel(/^Type/).selectOption('goods');
}

test('an Admin sets up payment requests, and the menu entry appears', async ({ page }) => {
  await people.admin.signIn(page);
  await page.goto('/administration');
  await expect(page.locator('a[href="/payment-requests"]')).toHaveCount(0);
  await page.locator('a[href="/administration/accounting#accounting-payment-requests"]').click();
  const settings = page.locator('#accounting-payment-requests');
  await expect(settings.getByText('No required documents yet')).toBeVisible({ timeout: 20_000 });

  for (const d of DOCUMENTS.slice(0, 2)) {
    await settings.getByRole('button', { name: 'Add a required document' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Type/).selectOption('goods');
    await dialog.getByLabel(/^Document name/).fill(d.name);
    if (d.from) await dialog.getByLabel(/^Required from amount/).fill(String(d.from));
    if (d.tax) await dialog.getByRole('switch', { name: 'Tax document' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(settings.getByRole('row').filter({ hasText: d.name })).toBeVisible();
  }
  await expect(settings.getByRole('row').filter({ hasText: 'Tax invoice' })).toContainText('3,000');

  await settings.getByLabel('Prefix').fill('PAY-');
  await settings.getByLabel('Digits').fill('3');
  await settings.getByLabel('First number').fill('21');
  await expect(settings.getByText('PAY-021')).toBeVisible();
  await settings.getByRole('switch', { name: 'Payment requests' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('a[href="/payment-requests"]').first()).toBeVisible({ timeout: 15_000 });

  await page.reload();
  await expect(settings.getByRole('switch', { name: 'Payment requests' })).toBeChecked({ timeout: 20_000 });
  await expect(settings.getByLabel('Prefix')).toHaveValue('PAY-');
});

test('a member starts from a received purchase, saves, sends, follows and cancels', async ({ page }) => {
  await alreadySetUp();
  await people.asker.signIn(page);

  // The facts of the purchase are filled in, and a missing document keeps the request from being sent.
  await startFromPurchase(page);
  for (const fact of [purchase.title, supplier.name, project.name, 'Materials']) await expect(form(page)).toContainText(fact);
  await fillInvoice(page, { description: 'Cable drums, first delivery', number: 'CD/01', amount: '1000', tax: '110' });
  await expect(page.getByTestId('request-total')).toContainText('1,110');
  await expect(sendButton(page)).toBeDisabled();
  await expect(page.getByText('Supplier invoice is not attached')).toBeVisible();

  // An amount at the limit of a document adds that document.
  await expect(documentRow(page, 'Tax invoice')).toHaveCount(0);
  await form(page).getByLabel(/^Amount/).fill('3000');
  await expect(documentRow(page, 'Tax invoice')).toBeVisible();
  await form(page).getByLabel(/^Amount/).fill('1000');
  await expect(documentRow(page, 'Tax invoice')).toHaveCount(0);

  // A draft keeps the fields and the file, without a number.
  await attach(page, 'Supplier invoice', 'invoice.pdf');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page).toHaveURL(/\/payment-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  const requestUrl = new URL(page.url()).pathname;
  await page.reload();
  await expect(form(page).getByLabel(/^Description/)).toHaveValue('Cable drums, first delivery', { timeout: 20_000 });
  await expect(documentRow(page, 'Supplier invoice')).toContainText('invoice.pdf');

  // One file serves two documents, and a new version in one of them leaves the other as it was.
  await page.getByRole('button', { name: 'Actions for invoice.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Use for Delivery note' }).click();
  await expect(documentRow(page, 'Delivery note')).toContainText('invoice.pdf');
  await documentRow(page, 'Delivery note').getByRole('button', { name: 'Actions for invoice.pdf' }).click();
  await choose(page, page.getByRole('menuitem', { name: 'Replace' }), 'signed-note.pdf');
  await expect(documentRow(page, 'Delivery note')).toContainText('signed-note.pdf');
  await expect(documentRow(page, 'Supplier invoice')).toContainText('invoice.pdf');

  // The request gets the next number, and its page names the holder.
  await sendButton(page).click();
  await expect(record(page)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(new RegExp(`${requestUrl}$`));
  await expect(record(page)).toContainText('PAY-021');
  await expect(page.getByTestId('request-holder')).toContainText('Journey project_manager');
  await expect(record(page)).toContainText('Journey site_supervisor sent the request');
  await expect(documentRow(page, 'Delivery note')).toContainText('signed-note.pdf');

  // The purchase and the list show it too.
  await page.goto(`/procurement/${purchase.id}`);
  await expect(page.getByTestId('purchase-payment-requests')).toContainText('PAY-021', { timeout: 20_000 });
  await page.goto('/payment-requests');
  await expect(page.getByRole('row').filter({ hasText: 'Cable drums, first delivery' })).toContainText('PAY-021', { timeout: 20_000 });

  // The same invoice, in other letter case, is refused at its field and names the first request.
  await startFromPurchase(page);
  await fillInvoice(page, { description: 'Cable drums, again', number: 'cd/01', amount: '500', tax: '0' });
  await attach(page, 'Supplier invoice', 'again.pdf');
  await attach(page, 'Delivery note', 'again-note.pdf');
  await sendButton(page).click();
  await expect(form(page).getByRole('link', { name: 'PAY-021' })).toBeVisible({ timeout: 20_000 });
  await expect(form(page).getByLabel(/^Invoice number/)).toHaveAttribute('aria-invalid', 'true');

  // More than the purchase was approved for is refused, with a way to the purchase.
  await form(page).getByLabel(/^Invoice number/).fill('CD/02');
  await form(page).getByLabel(/^Amount/).fill('90000');
  await attach(page, 'Tax invoice', 'tax.pdf');
  await sendButton(page).click();
  await expect(page.getByTestId('request-problem').getByRole('link', { name: 'Open the purchase' })).toBeVisible({ timeout: 20_000 });

  // The requester cancels the first request. Its history stays.
  await page.goto(requestUrl);
  await page.getByRole('button', { name: 'Actions of the request' }).click();
  await page.getByRole('menuitem', { name: 'Cancel the request' }).click();
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Cancel the request' }).click();
  await expect(visibleToast(page, 'Request cancelled')).toBeVisible({ timeout: 15_000 });
  await expect(record(page)).toContainText('Journey site_supervisor cancelled the request');
  await expect(record(page)).toContainText('Journey site_supervisor sent the request');
  await expect(page.getByRole('button', { name: 'Actions of the request' })).toHaveCount(0);
});

test('a request without a purchase waits for the approver, who finds it first, and nobody else can open it', async ({ page }) => {
  await alreadySetUp();
  await people.asker.signIn(page);
  await page.goto('/payment-requests');
  await page.getByRole('button', { name: 'Request payment' }).click();
  await expect(form(page)).toBeVisible({ timeout: 20_000 });
  await form(page).getByLabel(/^Type/).selectOption('goods');
  await pickComboboxOption(form(page), page, /^Project or overhead/, exactly(project.name), project.name);
  await pickComboboxOption(form(page), page, /^Supplier/, exactly(supplier.name), supplier.name);
  await form(page).getByLabel(/^Budget category/).selectOption('Materials');
  await expect(form(page).getByText('PMO creates a purchase without an order')).toBeVisible();

  // A document without a number needs its kind, and an urgent request needs a reason.
  await fillInvoice(page, { description: 'Market receipt for bolts', number: '', amount: '80', tax: '0' });
  await expect(page.getByText('Invoice number is missing')).toBeVisible();
  await form(page).getByText('The document has no number').click();
  await expect(page.getByText('Type of document is missing')).toBeVisible();
  await form(page).getByLabel(/^Type of document/).fill('Receipt');
  await attach(page, 'Supplier invoice', 'receipt.pdf');
  await attach(page, 'Delivery note', 'note.pdf');
  await expect(sendButton(page)).toBeEnabled();
  await form(page).getByRole('button', { name: 'Urgent' }).click();
  await expect(sendButton(page)).toBeDisabled();
  await expect(page.getByText('Reason is missing')).toBeVisible();
  await form(page).getByLabel(/^Reason/).fill('The crew waits for the bolts');
  await sendButton(page).click();
  await expect(record(page)).toBeVisible({ timeout: 20_000 });
  const requestUrl = new URL(page.url()).pathname;
  await expect(record(page)).toContainText('PAY-021');
  await expect(record(page)).toContainText('Urgent');
  await expect(page.getByTestId('request-holder')).toContainText('Journey project_manager');

  // The purchase that the request made waits for its approval.
  const made = need('purchase of the request', await db.from('payment_requests').select('procurement_id').eq('org_id', orgId).single());
  await page.goto(`/procurement/${made.procurement_id}`);
  await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested', { timeout: 20_000 });

  // The approver finds it in the list, and the page says that it waits for them. They may not cancel it.
  await people.manager.signIn(page);
  await page.goto('/payment-requests');
  await page.getByTestId('request-findings').getByRole('button', { name: '1 waits for you' }).click();
  await page.getByText('Market receipt for bolts').first().click();
  await expect(page).toHaveURL(new RegExp(`${requestUrl}$`));
  await expect(page.getByTestId('request-holder')).toContainText('Waiting for you', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Actions of the request' })).toHaveCount(0);

  // A member without a link to the request learns nothing about it.
  await people.stranger.signIn(page);
  await page.goto(requestUrl);
  await expect(page.getByText('Payment request not found')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Market receipt for bolts')).toHaveCount(0);
  await page.goto('/payment-requests');
  await expect(page.getByText('No payment requests yet')).toBeVisible({ timeout: 20_000 });
});

test('a returned request is corrected and sent again with the same number, and every version of a file opens', async ({ page }) => {
  await alreadySetUp();
  await people.asker.signIn(page);
  await startFromPurchase(page);
  await fillInvoice(page, { description: 'Cable drums, second delivery', number: 'CD/11', amount: '1000', tax: '110' });

  // One document takes two files.
  await attach(page, 'Supplier invoice', 'invoice.pdf');
  await page.getByRole('button', { name: 'Actions for invoice.pdf' }).click();
  await choose(page, page.getByRole('menuitem', { name: 'Add a file' }), 'invoice-page-2.pdf');
  await attach(page, 'Delivery note', 'note.pdf');
  await sendButton(page).click();
  await expect(record(page)).toContainText('PAY-021', { timeout: 20_000 });
  for (const file of ['invoice.pdf', 'invoice-page-2.pdf']) await expect(documentRow(page, 'Supplier invoice')).toContainText(file);
  const requestUrl = new URL(page.url()).pathname;

  // The list shows what the supplier asks for, tax included.
  await page.goto('/payment-requests');
  await expect(page.getByRole('row').filter({ hasText: 'Cable drums, second delivery' })).toContainText('1,110', { timeout: 20_000 });

  // The approver returns it with a comment.
  await people.manager.signIn(page);
  await page.goto(requestUrl);
  await expect(record(page)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Return', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Comment for the requester/).fill('The note has no stamp.');
  await dialog.getByRole('button', { name: 'Return', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });

  // The requester reads why, in the one form of the request, and corrects the number and the file.
  await people.asker.signIn(page);
  await page.goto(requestUrl);
  await expect(page.getByText('Journey project_manager returned this request to you')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('“The note has no stamp.”')).toBeVisible();
  await expect(page.getByTestId('form-bar')).toHaveCount(1);
  await expect(form(page).getByLabel(/^Invoice number/)).toHaveCount(1);
  await form(page).getByLabel(/^Invoice number/).fill('CD/12');
  await page.getByRole('button', { name: 'Actions for note.pdf' }).click();
  await choose(page, page.getByRole('menuitem', { name: 'Replace' }), 'stamped-note.pdf');
  await expect(page.getByRole('region', { name: 'After you send again' })).toContainText('Project approval');
  await page.getByTestId('form-bar').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(visibleToast(page, 'Changes saved')).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(form(page).getByLabel(/^Invoice number/)).toHaveValue('CD/12', { timeout: 20_000 });

  // The form opens the version before.
  await page.getByRole('button', { name: 'Actions for stamped-note.pdf' }).click();
  await page.getByRole('menuitem', { name: 'View version 1' }).click();
  await expect(opened(page, 'note.pdf').locator('iframe')).toBeVisible({ timeout: 20_000 });

  await page.getByTestId('form-bar').getByRole('button', { name: 'Send again' }).click();
  await expect(record(page)).toContainText('PAY-021', { timeout: 20_000 });
  await expect(record(page)).toContainText('CD/12');
  await expect(page.getByTestId('request-holder')).toContainText('Journey project_manager');

  // The history opens it too.
  await record(page).getByRole('button', { name: 'View note.pdf, version 1' }).click();
  await expect(opened(page, 'note.pdf').locator('iframe')).toBeVisible({ timeout: 20_000 });
});

test('an overhead request needs no project', async ({ page }) => {
  await alreadySetUp();
  await people.asker.signIn(page);
  await page.goto('/payment-requests/new');
  await expect(form(page)).toBeVisible({ timeout: 20_000 });
  await form(page).getByLabel(/^Type/).selectOption('goods');
  await pickComboboxOption(form(page), page, /^Project or overhead/, /^Overhead/, 'Overhead');
  await pickComboboxOption(form(page), page, /^Supplier/, exactly(supplier.name), supplier.name);
  await form(page).getByLabel(/^Budget category/).selectOption('Materials');
  await fillInvoice(page, { description: 'Paper for the office', number: 'OH/01', amount: '60', tax: '6' });
  await attach(page, 'Supplier invoice', 'paper.pdf');
  await attach(page, 'Delivery note', 'paper-note.pdf');
  await sendButton(page).click();
  await expect(record(page)).toContainText('PAY-021', { timeout: 20_000 });
  await expect(record(page)).toContainText('Overhead');
  await expect(page.getByTestId('request-holder')).toContainText('Journey project_manager');
  const request = need('overhead request', await db.from('payment_requests').select('project_id, status').eq('org_id', orgId).single());
  expect(request).toEqual({ project_id: null, status: 'waiting' });
});

test('the screens of a request read in Indonesian', async ({ page }) => {
  await alreadySetUp();
  ok('language', await db.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).in('id', [people.asker.id, people.admin.id]));
  await people.asker.signIn(page);
  const check = async (path: string, words: string[]) => {
    await page.goto(path);
    for (const word of words) await expect(page.locator('main').getByText(word, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    // A text without a translation shows its key or its English default.
    await expect(page.locator('main')).not.toContainText(/paymentRequests(Settings)?[:.]|Request payment|Required documents|Payment requests/);
  };
  await check('/payment-requests', ['Permintaan pembayaran', 'Minta pembayaran']);
  await check(`/payment-requests/new?purchase=${purchase.id}`, ['Minta pembayaran', 'Dokumen wajib', 'Simpan draf', 'Kirim permintaan']);
  await people.admin.signIn(page);
  await check('/administration/accounting#payment-requests', ['Nomor permintaan', 'Dokumen wajib']);
});
