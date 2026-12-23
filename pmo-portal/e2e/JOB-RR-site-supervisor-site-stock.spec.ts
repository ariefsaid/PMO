// @e2e-isolation: self-isolated — its own organisation (two-step transfers, built-in roles on), role logins, locations, item, work order, delivery and report; deletes the organisation and its users in finally.
/**
 * JOB-RR-S1 the site supervisor's site job (2886): the supervisor files, the keeper posts. A delivery of 10 reaches the site of a
 * work order the supervisor runs. The supervisor counts 9 and records it; nothing posts. The site's keeper receives the delivery
 * from that count, so it reads "Received, shortfall open", and settles the 1 short. Out of a kept site the keeper sends: the
 * supervisor is not offered the site, its keeper sends 2 left over back to the store. The supervisor validates the quantity
 * surveyor's daily report from the queue.
 */
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { visibleToast, pickComboboxOption, exactly } from './helpers';
import { need, orgToday, serviceClient } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { sqlAsOwner } from './support/jobFixtures';
import { chooseItem } from './support/jobStock';
import { waitingReportLink } from './support/waitingReports';

test.setTimeout(240_000);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('JOB-RR-S1 the site supervisor records a delivery count the keeper posts, leaves the send-back to the keeper and validates a daily report', async ({ page }) => {
  const db = serviceClient('JOB-RR-S1');
  const must = need('JOB-RR-S1');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Site supervisor ${randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true, stock_transfer_mode: 'two_step',
  }).select('id').single());
  const make = (jobRole: string) => jobRoleUser({ service: db, org: org.id, jobRole, displayName: `Journey ${jobRole}` });
  const admin = await make('administrator');
  const supervisor = await make('site_supervisor');
  const keeper = await make('storekeeper');
  const qs = await make('quantity_surveyor');
  const sfx = randomUUID().slice(0, 6).toUpperCase();
  const ids = { unit: randomUUID(), item: randomUUID(), central: randomUUID(), site: randomUUID() };
  const central = { code: `CEN${sfx}`, name: 'Central store' };
  const site = { code: `SITE${sfx}`, name: 'Harbour site' };
  let photoPath = '';
  try {
    const project = must('project', await db.from('projects').insert({
      org_id: org.id, name: 'Harbour job', status: 'Ongoing Project', currency: 'USD',
    }).select('id').single());
    // The stock and the delivery, as the store's Admin would make them (stock RPCs need a signed-in person).
    sqlAsOwner(`set local session_replication_role = origin;
      insert into stock_units (id, org_id, code, name, whole_only) values ('${ids.unit}', '${org.id}', 'pc', 'Piece', true);
      insert into stock_items (id, org_id, code, name, unit_id) values ('${ids.item}', '${org.id}', 'PIPE${sfx}', 'Pipe', '${ids.unit}');
      insert into stock_warehouses (id, org_id, code, name, kind, project_id) values
        ('${ids.central}', '${org.id}', '${central.code}', '${central.name}', 'central', null),
        ('${ids.site}', '${org.id}', '${site.code}', '${site.name}', 'site', '${project.id}');
      insert into stock_warehouse_keepers (org_id, warehouse_id, user_id) values
        ('${org.id}', '${ids.central}', '${admin.id}'), ('${org.id}', '${ids.site}', '${keeper.id}');`);
    const wo = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: 'Quay wall', status: 'Issued', order_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
      currency: 'USD', responsible_person_id: supervisor.id, site_warehouse_id: ids.site,
    }).select('id').single());
    sqlAsOwner(`set local session_replication_role = origin;
      select set_config('request.jwt.claims', json_build_object('sub', '${admin.id}', 'role', 'authenticated')::text, true);
      select public.create_stock_document(jsonb_build_object('kind', 'receive', 'warehouse_id', '${ids.central}'),
        jsonb_build_array(jsonb_build_object('item_id', '${ids.item}', 'quantity', 20, 'unit_cost', 25)), true);
      select public.send_stock_transfer(jsonb_build_object('warehouse_id', '${ids.central}', 'to_warehouse_id', '${ids.site}', 'work_order_id', '${wo.id}'),
        jsonb_build_array(jsonb_build_object('item_id', '${ids.item}', 'quantity', 10)));`);
    const delivery = must('delivery', await db.from('stock_transfers').select('id, number').eq('org_id', org.id).eq('to_warehouse_id', ids.site).single());
    // The quantity surveyor's report waits for validation, with its paper form.
    const report = must('report', await db.from('daily_site_reports').insert({
      org_id: org.id, project_id: project.id, work_order_id: wo.id, work_date: orgToday(), author_id: qs.id,
      status: 'submitted', submitted_at: new Date().toISOString(),
    }).select('id').single());
    photoPath = `${org.id}/${report.id}/paper-form.png`;
    const sent = await db.storage.from('site-report-photos').upload(photoPath, PNG, { contentType: 'image/png' });
    if (sent.error) throw new Error(`paper form upload: ${sent.error.message}`);
    must('paper form', await db.from('dsr_photos').insert({ org_id: org.id, report_id: report.id, kind: 'paper_form', file_path: photoPath }).select('id'));

    // 1. The supervisor opens the delivery from Stock → Transfers, counts 9 of the 10 and records the count.
    await supervisor.signIn(page);
    await page.goto('/stock/transfers');
    await page.locator(`a[href="/stock/transfers/${delivery.id}"]`).click();
    await expect(page.getByRole('heading', { name: 'Stock transfer', level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('main').getByText(String(delivery.number)).first()).toBeVisible();
    const counted = page.getByRole('textbox', { name: /^Counted/ });
    await expect(counted).toHaveValue(/10/);
    await counted.fill('9');
    await expect(page.getByText(/1 (\S+ )?short: it stays in transit/)).toBeVisible();
    await page.getByRole('button', { name: 'Record count' }).click();
    await expect(visibleToast(page, 'Count recorded')).toBeVisible({ timeout: 20_000 });
    // Goal: the count of 9 is on record for the keeper, and nothing was received on it.
    await expect(page.getByText('Your count is on record. The keeper receives the delivery.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('transfer-site-counts')).toContainText(/9 \/ 10/);
    await expect(page.getByText('Received, shortfall open')).toHaveCount(0);

    // 2. The site's keeper receives the delivery from the supervisor's count, then settles the shortfall: the 1 goes back to the store.
    await keeper.signIn(page);
    await page.goto(`/stock/transfers/${delivery.id}`);
    await expect(page.getByTestId('transfer-site-counts')).toContainText(/Counted on site by/, { timeout: 20_000 });
    await expect(page.getByRole('textbox', { name: /^Counted/ })).toHaveValue('9');
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(visibleToast(page, 'Receipt recorded')).toBeVisible({ timeout: 20_000 });
    // Goal: the shortfall is recorded on the delivery, and the keeper settles it.
    await expect(page.getByText('Received, shortfall open')).toBeVisible({ timeout: 20_000 });
    // #3103: the keeper says why it is short before settling it.
    await page.getByRole('combobox', { name: /Why is it short/ }).selectOption({ label: 'Not loaded' });
    await page.getByRole('region', { name: 'Shortfalls' }).getByRole('button', { name: 'Send back' }).click();
    await expect(page.getByText('Received, shortfall open')).toHaveCount(0, { timeout: 20_000 });

    // 3. The site has a keeper, so the keeper sends the 2 left over back to the store: the supervisor is not offered the site.
    await supervisor.signIn(page);
    await page.goto('/stock/transfers/new');
    await expect(page.getByRole('combobox', { name: /To warehouse/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('combobox', { name: /From warehouse/ }).getByRole('option', { name: `${site.code} - ${site.name}` })).toHaveCount(0);
    await keeper.signIn(page);
    await page.goto('/stock/transfers/new');
    await pickComboboxOption(page, page, /From warehouse/, exactly(site.name), site.code);
    await pickComboboxOption(page, page, /To warehouse/, exactly(central.name), central.code);
    await chooseItem(page, `PIPE${sfx}`);
    await page.getByRole('textbox', { name: /^Quantity/ }).fill('2');
    await page.getByRole('button', { name: 'Send stock transfer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Send transfer' }).click();
    await expect(page).toHaveURL(/\/stock\/transfers\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    // Goal: the return is on its way, and the store's keeper counts it in (never the keeper who sent it).
    await expect(page.getByText(/You sent this stock transfer, so someone else counts it on arrival/)).toBeVisible({ timeout: 20_000 });

    // 4. The supervisor validates the quantity surveyor's report from the queue.
    await supervisor.signIn(page);
    await page.goto('/site-reports');
    const link = await waitingReportLink(page, /Quay wall/);
    await expect(link).toBeVisible({ timeout: 20_000 });
    await link.click();
    await page.getByTestId('record-header-actions').getByRole('button', { name: 'Validate', exact: true }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 15_000 });
  } finally {
    if (photoPath) await db.storage.from('site-report-photos').remove([photoPath]);
    removeJobOrganization(org.id);
    for (const actor of [admin, supervisor, keeper, qs]) await actor.removeLogin();
  }
});
