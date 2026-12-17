// @e2e-isolation: serial — turns the org-wide "receive goods against orders" switch on and off (Admin); project, warehouse, item and purchase are this run's own, and the ledger codes carry a per-run suffix.
/**
 * JOB-PU14 — receive at the yard or site: the storekeeper receives 37 of an order for 40 against the site store; the site's stock
 * rises by 37, and a purchasing user reads "Ordered 40 · Received 37 · Outstanding 3" on the purchase's items tab.
 * Ruled: the storekeeper receives blind and is never shown ordered or outstanding quantities, so the order's count is read by purchasing.
 */
import { expect, test } from '@playwright/test';
import { signIn } from '../helpers';
import { randomUUID } from 'node:crypto';
import { createProcurementFixture, SEED_SUPPLIER_ID, SEED_SUPPLIER_NAME, type ProcurementFixture } from '../procurement-fixture';
import { roleJobUser } from '../support/roleJobUser';
import { ORG_ID, PM_ID, need, ok, ownProject, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { orgToday } from '../support/jobJourney';
import { keeperOf, makeItem, makeWarehouse, runSuffix, userClient } from '../support/stockFixture';

test.setTimeout(180_000);

let storekeeper: Awaited<ReturnType<typeof roleJobUser>>;
let purchase: ProcurementFixture;
let site: { id: string; code: string; name: string };
let item: { id: string; code: string; name: string };
let poNumber = '';
let decoyPo = '';
let decoy: ProcurementFixture;
const fillerIds: string[] = [];
let projectName = '';
let projectId = '';
let receivingWasOn = false;

test.beforeAll(async () => {
  const svc = serviceClient('JOB-PU14');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();

  const flag = await svc.from('order_receiving_settings').select('enabled').eq('org_id', ORG_ID).maybeSingle();
  ok('receiving switch read', flag);
  receivingWasOn = flag.data?.enabled === true;
  ok('receiving on', await admin.rpc('set_order_receiving_enabled', { p_enabled: true }));

  storekeeper = await roleJobUser(svc, 'storekeeper', runId('pu14-sk'));
  projectName = `${runId('pu14')} project`;
  projectId = await ownProject(svc, projectName);
  site = await makeWarehouse(admin, sfx, 'SITE', 'site', projectId);
  await keeperOf(admin, site.id, storekeeper.id);
  item = await makeItem(admin, sfx, 'DEL');

  purchase = await createProcurementFixture({ status: 'Approved', title: 'JOB-PU14 forty', withSupplier: true, projectId, quantity: 40, rate: 25 });
  ok('currency', await svc.from('procurements').update({ currency: 'USD' }).eq('id', purchase.id));
  const line = need('purchase line', await svc.from('procurement_items').select('id').eq('procurement_id', purchase.id).limit(1).single());
  ok('stock mapping', await svc.from('order_stock_mappings').insert({ item_id: line.id, stock_item_id: item.id, org_id: ORG_ID }));
  poNumber = `PO-14-${Date.now()}`;
  ok('order', await svc.from('purchase_orders').insert({
    org_id: ORG_ID, procurement_id: purchase.id, po_number: poNumber, status: 'Issued',
    date: orgToday(), amount: 1000, currency: 'USD',
  }));
  ok('ordered', await svc.from('procurements').update({ status: 'Ordered' }).eq('id', purchase.id));

  // More than one page of eligible orders, all newer than the target so it is NOT on the first page of 25 (the picker lists
  // newest first), plus one look-alike with the same title and supplier but its own number: names alone cannot tell them apart.
  const rows = Array.from({ length: 27 }, (_, i) => ({
    id: randomUUID(), org_id: ORG_ID, project_id: projectId, vendor_id: SEED_SUPPLIER_ID,
    title: `JOB-PU14 filler ${i + 1}`, status: 'Ordered', requested_by_id: PM_ID, currency: 'USD', total_value: 10,
  }));
  ok('filler purchases', await svc.from('procurements').insert(rows));
  for (const [i, r] of rows.entries()) {
    ok('filler order', await svc.from('purchase_orders').insert({ org_id: ORG_ID, procurement_id: r.id, po_number: `PO-14F-${String(i + 1).padStart(2, '0')}-${Date.now()}`, status: 'Issued', date: orgToday(), amount: 10, currency: 'USD' }));
    fillerIds.push(r.id);
  }
  decoy = await createProcurementFixture({ status: 'Approved', title: 'JOB-PU14 forty', withSupplier: true, projectId, quantity: 40, rate: 25 });
  ok('decoy title', await svc.from('procurements').update({ currency: 'USD', title: need('purchase title', await svc.from('procurements').select('title').eq('id', purchase.id).single()).title }).eq('id', decoy.id));
  decoyPo = `PO-14-D-${Date.now()}`;
  ok('decoy order', await svc.from('purchase_orders').insert({ org_id: ORG_ID, procurement_id: decoy.id, po_number: decoyPo, status: 'Issued', date: orgToday(), amount: 1000, currency: 'USD' }));
  ok('decoy ordered', await svc.from('procurements').update({ status: 'Ordered' }).eq('id', decoy.id));
});

test.afterAll(async () => {
  // The posted receipt is a stock document: an append-only ledger row that points at this purchase, so the
  // purchase stays (per-run codes, unique names) and only the org switch and the login are restored here.
  const admin = await userClient('admin@acme.test');
  // The keeper assignment points at the login, so the Admin releases it before the login goes.
  if (site && storekeeper) ok('keeper release', await admin.rpc('set_stock_warehouse_keeper', { p_warehouse_id: site.id, p_user_id: storekeeper.id, p_assigned: false }));
  // The storekeeper's posted receipt (stock document, its ledger rows, the receiving request and the order receipt) and the
  // purchase's status events name the login; this run's own rows go as the local owner before the login does.
  if (storekeeper && site) {
    const docs = `select id from public.stock_documents where created_by = '${storekeeper.id}' and warehouse_id = '${site.id}'`;
    sqlAsOwner(`delete from public.stock_ledger where document_id in (${docs});
      delete from public.order_receiving_requests where stock_document_id in (${docs});
      delete from public.stock_document_lines where document_id in (${docs});
      delete from public.stock_documents where id in (${docs});
      delete from public.stock_balances where warehouse_id = '${site.id}';
      delete from public.procurement_receipt_lines where receipt_id in (select id from public.procurement_receipts where procurement_id = '${purchase.id}');
      delete from public.procurement_receipts where procurement_id = '${purchase.id}';
      delete from public.procurement_status_events where actor_id = '${storekeeper.id}';`);
  }
  // The filler and look-alike purchases never received anything: their orders and purchases go.
  if (fillerIds.length) sqlAsOwner(`delete from public.purchase_orders where procurement_id in (${fillerIds.map((id) => `'${id}'`).join(',')}); delete from public.procurements where id in (${fillerIds.map((id) => `'${id}'`).join(',')});`);
  await decoy?.cleanup();
  await storekeeper?.cleanup();
  if (!receivingWasOn) ok('receiving restore', await admin.rpc('set_order_receiving_enabled', { p_enabled: false }));
});

test('JOB-PU14 the storekeeper receives 37 of 40 at the site and a purchasing user reads 3 outstanding on the order', async ({ page }) => {
  await storekeeper.signIn(page);
  // The keeper's normal entry: Stock, then Receive goods.
  await page.getByRole('link', { name: 'Stock', exact: true }).click();
  await page.getByRole('link', { name: 'Receive goods' }).click();
  const picker = page.getByRole('combobox', { name: 'Purchase order', exact: true });
  const search = page.getByRole('combobox', { name: 'Search purchase orders' });
  await picker.click();
  // More than 25 orders may be received: the first page holds 25 and offers more, and the target (the oldest) is not on it.
  await expect(page.getByRole('option')).toHaveCount(25, { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Show more orders' })).toBeVisible();
  await expect(page.getByRole('option').filter({ has: page.getByText(poNumber, { exact: true }) })).toHaveCount(0);
  // Search by the purchase name finds both look-alikes; their numbers tell them apart, and each names its project and supplier.
  await search.fill('JOB-PU14 forty');
  const target = page.getByRole('option').filter({ has: page.getByText(poNumber, { exact: true }) });
  await expect(target).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('option').filter({ has: page.getByText(decoyPo, { exact: true }) })).toBeVisible();
  await expect(target).toContainText(projectName);
  await expect(target).toContainText(SEED_SUPPLIER_NAME);
  // The supplier and project names are searched too, and a literal text with no match finds nothing.
  // Every order in this fixture shares the project, so its name matches all 28 and the oldest (the target) is on the second page.
  await search.fill(projectName);
  await expect(page.getByRole('option')).toHaveCount(25, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Show more orders' }).click();
  await expect(target).toBeVisible({ timeout: 20_000 });
  await search.fill('no-such-order-zz');
  await expect(page.getByRole('option')).toHaveCount(0);
  await search.fill(poNumber);
  await expect(page.getByRole('option')).toHaveCount(1, { timeout: 20_000 });
  await target.click();
  // The chosen order keeps its familiar name after the picker closes and after a reload (the saved id is looked up).
  await expect(picker).toContainText(poNumber);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Purchase order', exact: true })).toContainText(poNumber, { timeout: 20_000 });

  // Blind receipt: the storekeeper is not shown what was ordered or what is outstanding.
  await expect(page.getByLabel(/^Counted quantity/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Ordered 40/)).toHaveCount(0);
  await expect(page.getByText(/Outstanding \d/)).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Warehouse', exact: true }).click();
  await page.getByRole('option').filter({ has: page.getByText(site.name, { exact: true }) }).click();
  await page.getByLabel(/^Counted quantity/).fill('37');
  await page.getByRole('button', { name: 'Record receipt' }).click();
  await page.getByRole('dialog', { name: 'Record this counted quantity?' }).getByRole('button', { name: 'Record receipt' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Receipt posted' })).toBeVisible({ timeout: 20_000 });

  // The goal, first half: the site's stock rose by 37.
  await page.goto('/stock');
  await page.getByPlaceholder('Search items').fill(item.code);
  const row = page.getByRole('row').filter({ hasText: site.name });
  await expect(row).toContainText('37', { timeout: 20_000 });

  // Second half: a purchasing user reads the order's count on the purchase's items tab: 3 still to come.
  await signIn(page, 'finance@acme.test');
  await page.goto(`/procurement/${purchase.id}`);
  await page.getByRole('tab', { name: 'Items' }).click();
  // The order's line reads, column by column: Ordered 40 · Received 37 · Outstanding 3.
  // The purchase has one line (the fixture's); its row is the table's only row with a row header.
  const orderLine = page.getByRole('table', { name: 'Goods received' }).getByRole('row').filter({ has: page.getByRole('rowheader') });
  await expect(orderLine.getByRole('cell').nth(0)).toHaveText(/^40\b/, { timeout: 20_000 });
  await expect(orderLine.getByRole('cell').nth(1)).toHaveText(/^37\b/);
  await expect(orderLine.getByRole('cell').nth(2)).toHaveText(/^3\b/);
});
