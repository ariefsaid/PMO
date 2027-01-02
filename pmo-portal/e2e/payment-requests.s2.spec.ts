// @e2e-isolation: self-isolated — every test owns one organisation with its people, project, supplier, purchase and settings, and deletes that organisation in finally.
// Payment requests, the steps of the second story, each done by the person who holds the step:
// 1. The project manager approves, Dodi checks the tax, Lina returns the request, Rina replaces the file and sends again. Only Lina checks again, Tono
//    presses Approve twice and one invoice exists.
// 2. Dewi approves a fast track request on a phone and is not asked for a tax. Another Finance user pays and has to choose the tax first.
// 3. An Admin names the people of a step, and the named person finds the request in Approvals while the others do not.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { need, ok, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { openPurchaseMenu } from './helpers';

test.setTimeout(300_000);
test.use({ actionTimeout: 30_000 });

type Person = Awaited<ReturnType<typeof jobRoleUser>> & { name: string };
const PEOPLE = {
  rina: ['Rina', 'project_administrator'], pm: ['Made', 'project_manager'], lina: ['Lina', 'finance_officer'], dodi: ['Dodi', 'finance_officer'],
  tono: ['Tono', 'finance_manager'], budi: ['Budi', 'finance_officer'], dewi: ['Dewi', 'executive'], admin: ['Ari', 'administrator'],
} as const;
type Who = keyof typeof PEOPLE;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const DESCRIPTION = 'Crane rental for one month';

interface Scene { db: SupabaseClient; org: string; purchase: string; document: string; people: Record<Who, Person>; remove: () => Promise<void> }

async function scene(step: { named?: boolean } = {}): Promise<Scene> {
  const db = serviceClient('payment requests, steps');
  const tag = crypto.randomUUID().slice(0, 8);
  const org = need('organisation', await db.from('organizations').insert({ name: `Payment steps ${tag}`, default_currency: 'IDR', built_in_roles_enabled: true }).select('id').single()).id as string;
  const people = {} as Record<Who, Person>;
  const remove = async () => {
    for (const person of Object.values(people)) await person.cleanup();
    removeJobOrganization(org);
  };
  try {
    for (const [who, [name, jobRole]] of Object.entries(PEOPLE) as [Who, readonly [string, string]][]) {
      people[who] = { ...(await jobRoleUser({ jobRole, org, service: db, run: `${who}-${tag}`, displayName: name })), name };
    }
    const project = need('project', await db.from('projects').insert({ org_id: org, name: `Steps project ${tag}`, status: 'Ongoing Project', currency: 'IDR', project_manager_id: people.pm.id }).select('id').single()).id as string;
    const supplier = need('supplier', await db.from('companies').insert({ org_id: org, name: `Steps supplier ${tag}`, type: 'Vendor', erp_tax_id: '01.234', default_pph_type: 'pph23', default_pph_rate: 2 }).select('id').single()).id as string;
    const purchase = need('purchase', await db.from('procurements').insert({
      org_id: org, project_id: project, vendor_id: supplier, title: `Crane ${tag}`, status: 'Received', currency: 'IDR', requested_by_id: people.rina.id,
      approved_by_id: people.pm.id, total_value: 10_000_000, approved_total_value: 10_000_000, budget_category: 'Materials',
    }).select('id').single()).id as string;
    const document = crypto.randomUUID();
    const names = (stepName: string, list: Who[]) => list.map((who) => `('${org}', '${stepName}', '${people[who].id}')`);
    const named = step.named === false ? [] : [...names('documents', ['lina']), ...names('tax', ['dodi']), ...names('finance', ['tono'])];
    sqlAsOwner(`
      insert into public.payment_request_settings (org_id, fast_track_enabled, skip_project_approval) values ('${org}', true, false)
        on conflict (org_id) do update set fast_track_enabled = true, skip_project_approval = false;
      insert into public.payment_required_documents (id, org_id, kind, name, tax_document, sort) values ('${document}', '${org}', 'rental', 'Handover record', false, 1);
      ${named.length ? `insert into public.payment_request_step_people (org_id, step, user_id) values ${named.join(', ')};` : ''}
      update public.organizations set payment_requests_enabled = true where id = '${org}';`);
    return { db, org, purchase, document, people, remove };
  } catch (error) { await remove(); throw error; }
}

/** A sent request of Rina with its file, made through the same functions as the request form. */
async function sentRequest(s: Scene, handling: 'normal' | 'fast_track'): Promise<string> {
  const rina = createClient(process.env.SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  ok('sign in', await rina.auth.signInWithPassword({ email: s.people.rina.email, password: s.people.rina.password }));
  const draft = need('draft', await rina.rpc('payment_request_save_draft', { p_fields: {
    procurement_id: s.purchase, doc_kind: 'rental', invoice_number: `INV-${crypto.randomUUID().slice(0, 6)}`, invoice_date: inDays(-30), amount: 1_000_000,
    tax_treatment: 'exclusive', tax_amount: 110_000, currency: 'IDR', description: DESCRIPTION, handling, handling_reason: handling === 'fast_track' ? 'The crane leaves tomorrow' : null,
  } })) as { id: string; documents: { id: string }[] };
  const path = `${s.org}/${draft.id}/${crypto.randomUUID()}/handover.pdf`;
  ok('upload', await rina.storage.from('payment-request-files').upload(path, PDF, { contentType: 'application/pdf' }));
  ok('attach', await rina.rpc('payment_request_attach', { p_request_id: draft.id, p_path: path, p_name: 'handover.pdf', p_size: PDF.length, p_mime: 'application/pdf', p_document_ids: draft.documents.map((d) => d.id) }));
  ok('send', await rina.rpc('payment_request_send', { p_request_id: draft.id }));
  await rina.auth.signOut();
  return draft.id;
}

/** A browser of one person, signed in. */
async function as(browser: Browser, person: Person, viewport?: { width: number; height: number }): Promise<Page> {
  const page = await (await browser.newContext(viewport ? { viewport } : {})).newPage();
  await person.signIn(page);
  return page;
}
const openFromApprovals = async (page: Page) => {
  await page.goto('/approvals?scope=payment_request');
  const row = page.getByText(new RegExp(`· ${DESCRIPTION}$`)).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  // The chosen request shows each fact under its name.
  const facts = page.getByTestId('payment-request-facts').first();
  for (const [name, value] of [['Requested by', /^Rina$/], ['Amount', /^IDR\s1,110,000$/], ['Project', /^Steps project \w+$/]] as const) {
    await expect(facts.getByText(name, { exact: true }).locator('xpath=following-sibling::dd[1]')).toHaveText(value);
  }
  await page.getByRole('link', { name: /^Open payment request/ }).first().click();
};
const noRequestWaits = async (page: Page) => {
  await page.goto('/approvals');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Nothing waits for you|Nothing is waiting/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(DESCRIPTION)).toHaveCount(0);
};
const statusOf = (s: Scene, id: string) => async () => need('request', await s.db.from('payment_requests').select('status').eq('id', id).single()).status as string;
const stepIs = (s: Scene, id: string, step: string) => async () => {
  const r = need('steps', await s.db.from('payment_request_steps').select('status, round, opened_at').eq('request_id', id).eq('step', step).order('opened_at', { ascending: false }).limit(1));
  return (r[0]?.status as string | undefined) ?? 'none';
};

test('the people named for the steps return, correct, check and approve a payment request, and the approver may not pay it', async ({ browser }) => {
  const s = await scene();
  try {
    const id = await sentRequest(s, 'normal');

    // The checks open after the project approval.
    const pm = await as(browser, s.people.pm);
    await openFromApprovals(pm);
    await pm.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await expect.poll(stepIs(s, id, 'project')).toBe('done');

    // Dodi checks the tax first and has to choose it before the check can be finished.
    const dodi = await as(browser, s.people.dodi);
    await openFromApprovals(dodi);
    const taxChecked = dodi.getByRole('button', { name: 'Tax checked' }).first();
    await expect(taxChecked).toBeDisabled();
    await dodi.getByText('PPh 23', { exact: true }).click();
    await taxChecked.click();
    await expect.poll(stepIs(s, id, 'tax')).toBe('done');
    const taxDecision = await rowsOf(s, id, 'tax');

    // Lina holds the document check.
    const lina = await as(browser, s.people.lina);
    await openFromApprovals(lina);
    await expect(lina).toHaveURL(new RegExp(`/payment-requests/${id}`));
    await lina.getByRole('button', { name: 'Return', exact: true }).first().click();
    const dialog = lina.getByRole('dialog');
    await dialog.getByLabel(/Comment for the requester/).fill('The handover record has no stamp.');
    await dialog.getByRole('button', { name: 'Return', exact: true }).click();
    await expect.poll(statusOf(s, id)).toBe('returned');
    await noRequestWaits(lina);

    // Rina reads why, replaces the file and sends again. Only the document check repeats.
    const rina = await as(browser, s.people.rina);
    await rina.goto(`/payment-requests/${id}`);
    await expect(rina.getByText('Lina returned this request to you')).toBeVisible({ timeout: 30_000 });
    await expect(rina.getByText(/The handover record has no stamp\./).first()).toBeVisible();
    await rina.getByRole('button', { name: 'Actions for handover.pdf' }).first().click();
    const chooser = rina.waitForEvent('filechooser');
    await rina.getByRole('menuitem', { name: 'Replace', exact: true }).click();
    await (await chooser).setFiles({ name: 'handover-stamped.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(rina.getByText('handover-stamped.pdf').first()).toBeVisible({ timeout: 30_000 });
    await rina.getByRole('button', { name: 'Send again' }).first().click();
    await expect.poll(statusOf(s, id)).toBe('waiting');
    expect(await stepIs(s, id, 'documents')()).toBe('waiting');
    expect(await rowsOf(s, id, 'tax')).toEqual(taxDecision); // the decision of Dodi stays, with its person, its time and its tax
    await noRequestWaits(dodi);

    await openFromApprovals(lina);
    await lina.getByRole('button', { name: 'Documents complete' }).first().click();
    await expect.poll(stepIs(s, id, 'documents')).toBe('done');

    const tono = await as(browser, s.people.tono);
    await openFromApprovals(tono);
    // A double press decides once: one bill.
    await tono.getByRole('button', { name: 'Approve and create invoice' }).first().dblclick();
    await expect.poll(statusOf(s, id)).toBe('approved');
    const bills = need('bills', await s.db.from('procurement_invoices').select('amount, tax_amount, withheld_amount, withheld_pph_type').eq('payment_request_id', id));
    expect(bills.map((b) => [Number(b.amount), Number(b.tax_amount), Number(b.withheld_amount), b.withheld_pph_type])).toEqual([[1_000_000, 110_000, 20_000, 'pph23']]);

    // Tono approved the request, so the payment of Tono is refused. Budi pays, and the tax shows as text.
    await recordPayment(tono, s, async () => {});
    await expect(tono.getByTestId('record-capture-error')).toBeVisible({ timeout: 30_000 });
    expect(need('payments', await s.db.from('payments').select('id').eq('procurement_id', s.purchase))).toHaveLength(0);
    const budi = await as(browser, s.people.budi);
    await recordPayment(budi, s, async (form) => {
      await expect(form.getByText('Tax withheld, PPh 23')).toBeVisible();
      await expect(form.getByRole('radio')).toHaveCount(0);
    });
    await expect.poll(paidAmounts(s), { timeout: 30_000 }).toEqual([1_090_000]);
  } finally { await s.remove(); }
});

/** Every row of one step, with its decision. */
const rowsOf = async (s: Scene, id: string, step: string) =>
  need('steps', await s.db.from('payment_request_steps').select('id, status, round, decided_by, decided_at, tax_type, tax_amount').eq('request_id', id).eq('step', step).order('opened_at'));
const paidAmounts = (s: Scene) => async () => need('payments', await s.db.from('payments').select('amount').eq('procurement_id', s.purchase)).map((p) => Number(p.amount));
async function recordPayment(page: Page, s: Scene, before: (form: ReturnType<Page['getByTestId']>) => Promise<void>) {
  await page.goto(`/procurement/${s.purchase}`);
  await expect(page.getByTestId('procurement-status-badge')).toBeVisible({ timeout: 30_000 });
  await openPurchaseMenu(page);
  await page.getByRole('menuitem', { name: 'Payment', exact: true }).click();
  const form = page.getByTestId('procurement-record-capture');
  await before(form);
  await form.getByLabel(/Bank reference/).fill('TRF-1');
  await form.getByTestId('payment-save-btn').click();
}

test('an Executive approves a fast track request on a phone, and another Finance user pays only after choosing the tax', async ({ browser }) => {
  const s = await scene();
  try {
    const id = await sentRequest(s, 'fast_track');
    const dewi = await as(browser, s.people.dewi, { width: 390, height: 844 });
    await openFromApprovals(dewi);
    await expect(dewi.getByText('One check replaces all other steps')).toBeVisible({ timeout: 30_000 });
    await expect(dewi.getByText(/The crane leaves tomorrow/).first()).toBeVisible();
    // The estimate is text. The person who pays chooses the tax, so the check asks nothing about it.
    await expect(dewi.getByText('Estimated payment')).toBeVisible();
    await expect(dewi.getByRole('radio')).toHaveCount(0);
    await expect(dewi.getByLabel(/Withheld amount/)).toHaveCount(0);
    await dewi.getByRole('button', { name: 'Approve', exact: true }).last().click();
    await expect.poll(statusOf(s, id)).toBe('approved');

    const budi = await as(browser, s.people.budi);
    await budi.goto('/finance/payables');
    await expect(budi.getByText('Fast track', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(budi.getByText('Estimated, tax not confirmed', { exact: true }).first()).toBeVisible();
    await recordPayment(budi, s, async (form) => {
      await expect(form.getByTestId('payment-save-btn')).toBeDisabled();
      await expect(form.getByTestId('payment-save-btn')).toHaveAccessibleDescription('Choose the withheld tax');
      await form.getByText('PPh 23', { exact: true }).click();
      // The choice keeps the page where it is: focus on a hidden input must not scroll the whole window.
      expect(await budi.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0);
      await expect(form.getByLabel(/Amount paid now/)).toHaveValue(/1[.,]090[.,]000/);
    });
    await expect.poll(paidAmounts(s), { timeout: 30_000 }).toEqual([1_090_000]);
    // The recorded payment is scheduled. The step of the purchase pays it: one payment, for the amount after the tax.
    await budi.goto(`/procurement/${s.purchase}`);
    await budi.getByTestId('record-header').getByRole('button', { name: 'Record payment', exact: true }).click();
    const confirm = budi.getByRole('dialog', { name: 'Mark as Paid?' });
    await expect(confirm).toContainText(/1,090,000/);
    await confirm.getByRole('button', { name: 'Mark as Paid', exact: true }).click();
    await expect(budi.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Paid', { timeout: 30_000 });
    expect(need('payments', await s.db.from('payments').select('status, amount').eq('procurement_id', s.purchase)).map((p) => [p.status, Number(p.amount)])).toEqual([['Paid', 1_090_000]]);
    // The withheld tax goes to the state, so nothing is left unpaid to the supplier.
    await budi.goto(`/procurement/${s.purchase}`);
    const money = budi.getByTestId('procurement-money-summary');
    await expect(money).toContainText('1,090,000', { timeout: 30_000 });
    await expect(money).not.toContainText('Unpaid');
    const bill = need('bill', await s.db.from('procurement_invoices').select('withheld_amount, withheld_pph_type').eq('payment_request_id', id).single());
    expect([Number(bill.withheld_amount), bill.withheld_pph_type]).toEqual([20_000, 'pph23']);
  } finally { await s.remove(); }
});

test('an Admin names who checks the documents, and the waiting request moves to that person', async ({ browser }) => {
  const s = await scene({ named: false });
  try {
    const id = await sentRequest(s, 'normal');
    const pm = await as(browser, s.people.pm);
    await openFromApprovals(pm);
    await pm.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await expect.poll(stepIs(s, id, 'documents')).toBe('waiting');
    const dodi = await as(browser, s.people.dodi);
    await openFromApprovals(dodi); // nobody is named, so every Finance user holds the checks

    const admin = await as(browser, s.people.admin);
    await admin.goto('/administration/accounting#payment-request-steps');
    for (const [step, name] of [['documents', 'Lina'], ['tax', 'Lina']] as const) {
      const row = admin.getByTestId(`step-setting-${step}`);
      await row.getByRole('button', { name: /^Add a person, / }).click({ timeout: 30_000 });
      await row.getByRole('combobox').click();
      await expect(admin.getByRole('option', { name: 'Rina' })).toHaveCount(0); // a Project Administrator may not hold a step
      await admin.getByRole('option', { name }).click();
      await expect(row.getByText(name, { exact: true })).toBeVisible();
    }
    await admin.getByRole('button', { name: /^Save/ }).last().click();
    await expect(admin.getByText(/The holders of waiting steps were computed again/)).toBeVisible({ timeout: 30_000 });

    const lina = await as(browser, s.people.lina);
    await openFromApprovals(lina);
    await noRequestWaits(dodi);

    // An Executive opens the page and changes nothing. Finance does not open it.
    const dewi = await as(browser, s.people.dewi);
    await dewi.goto('/administration/accounting#payment-request-steps');
    await expect(dewi.getByRole('heading', { name: 'Steps and people' })).toBeVisible({ timeout: 30_000 });
    await expect(dewi.getByRole('region', { name: 'Steps and people' }).getByText('Only an Admin can change this.')).toBeVisible();
    await expect(dewi.getByRole('button', { name: /^Add a person, / })).toHaveCount(0);
    await dodi.goto('/administration/accounting');
    await expect(dodi.getByText("You don't have access.")).toBeVisible({ timeout: 30_000 });
  } finally { await s.remove(); }
});
