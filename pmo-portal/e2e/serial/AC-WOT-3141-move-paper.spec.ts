// @e2e-isolation: serial — sets the organisation-wide handover scope and proof timing, which every stock journey reads; both are restored in finally.
/** #3141 — with proof before posting and handover proof on issues, a storekeeper attaches the signed paper on the move form and posts the move in one go. */
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { need, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { keeperOf, makeItem, makeWorkItem, postReceive, runSuffix, userClient, SEED_PROJECT_ID, SEED_PROJECT_NAME } from '../support/stockFixture';
import { chooseOption, pickComboboxOption, exactly } from '../helpers';

test.setTimeout(300_000);

const JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);
const photo = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: JPG });

test('#3141 a storekeeper attaches the signed paper on the move form and posts the move', async ({ page }) => {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const service = serviceClient('#3141');
  const storekeeper = await roleJobUser(service, 'storekeeper', runId('3141-keeper'));
  let originalSettings: { stock_handover_scope: string; stock_proof_timing: string; stock_wo_transfers: boolean } | null = null;
  let siteId = '';
  let itemId = '';
  let workItemId = '';
  let unitId = '';
  const woIds: string[] = [];
  try {
    const project = await service.from('projects').select('org_id,currency').eq('id', SEED_PROJECT_ID).single();
    if (project.error) throw project.error;
    originalSettings = need('stock settings', await service.from('organizations').select('stock_handover_scope, stock_proof_timing, stock_wo_transfers').eq('id', project.data.org_id).single());
    expect((await admin.rpc('set_stock_handover_scope', { p_scope: 'transfers' })).error).toBeNull();
    const mkWo = async (tag: string) => {
      const id = randomUUID();
      const wo = await service.from('work_orders').insert({ id, org_id: project.data.org_id, project_id: SEED_PROJECT_ID, title: `Paper ${tag} ${sfx}`, wo_number: `WO-${tag}${sfx}`,
        status: 'Issued', issued_at: new Date().toISOString(), order_value: 10000, tax_treatment: 'exclusive', tax_amount: 0, currency: project.data.currency });
      if (wo.error) throw wo.error;
      woIds.push(id);
      return { id, label: `WO-${tag}${sfx} - Paper ${tag} ${sfx}` };
    };
    const a = await mkWo('A');
    const b = await mkWo('B');
    const item = await makeItem(admin, sfx, 'P');
    itemId = item.id;
    const work = await makeWorkItem(admin, sfx);
    workItemId = work.id;
    const unit = await admin.from('stock_units').select('id').eq('code', `E2E-U${sfx}`).single();
    if (unit.error) throw unit.error;
    unitId = unit.data.id;
    siteId = need('site', await admin.from('stock_warehouses').insert({ code: `E2E-WP${sfx}`, name: `Paper site ${sfx}`, kind: 'site', project_id: SEED_PROJECT_ID }).select('id,code,name').single()).id;
    const site = need('site row', await admin.from('stock_warehouses').select('code,name').eq('id', siteId).single());
    await postReceive(admin, siteId, item.id, '10', '25');
    const issue = await admin.rpc('create_stock_document', { p_header: { kind: 'issue', warehouse_id: siteId, project_id: SEED_PROJECT_ID }, p_lines: [{ item_id: item.id, quantity: '6', boq_item_id: work.id }], p_post: true });
    if (issue.error) throw issue.error;
    const attr = await admin.rpc('set_cost_attribution', { p_source: 'stock_document', p_ids: [issue.data], p_work_order_id: a.id, p_discipline_id: null });
    if (attr.error) throw attr.error;

    // After the setup issue: the organisation now needs the signed paper before an issue posts.
    expect((await admin.rpc('set_stock_handover_scope', { p_scope: 'transfers_and_issues' })).error).toBeNull();
    expect((await admin.rpc('set_stock_proof_timing', { p_timing: 'before_posting' })).error).toBeNull();
    expect((await admin.rpc('set_stock_wo_transfers', { p_on: true })).error).toBeNull();
    await keeperOf(admin, siteId, storekeeper.id);

    await storekeeper.signIn(page);
    await page.goto('/stock/work-order-transfer');
    await chooseOption(page, page, /^Project/, SEED_PROJECT_NAME, SEED_PROJECT_NAME, SEED_PROJECT_NAME);
    await pickComboboxOption(page, page, /From work order/, exactly(a.label));
    await pickComboboxOption(page, page, /To work order/, exactly(b.label));
    await pickComboboxOption(page, page, /Where the material is/, exactly(site.name));
    await chooseOption(page, page, /Item 1/, `${item.name} · ${item.code}`, item.code, item.code);
    await page.getByRole('textbox', { name: /Quantity 1/ }).fill('4');
    await page.getByLabel('Signed handover paper').setInputFiles(photo('signed.jpg'));
    await page.getByRole('button', { name: 'Move to the other work order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move to the other work order' }).click();

    await expect(page.getByRole('heading', { name: /Work-order transfer WOT-/ })).toBeVisible({ timeout: 20_000 });
    const transferId = page.url().split('/').pop() ?? '';
    expect(transferId).toMatch(/^[0-9a-f-]{36}$/);
    const transferPath = `/stock/work-order-transfer/${transferId}`;
    await expect(page).toHaveURL(new RegExp(`${transferPath}$`));
    const expectTransferDetails = async () => {
      const record = page.getByTestId('record-shell');
      await expect(record.getByText(a.label, { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(record.getByText(b.label, { exact: true })).toBeVisible();
      // #3854: the result names the item and how much of it moved.
      await expect(page.getByTestId('work-order-transfer-items')).toContainText(`${item.name} · ${item.code}`, { timeout: 20_000 });
      await expect(page.getByTestId('work-order-transfer-items').getByRole('listitem')).toContainText(/(?<!\d)4 /);
      await expect(page.getByTestId('work-order-transfer-halves').getByRole('link')).toHaveCount(2);
      await expect(page.locator('[data-loading-feedback]')).toHaveCount(0);
    };
    await expectTransferDetails();

    // Prove the saved record can be opened from its deep link and remains complete after reload.
    await page.goto(transferPath);
    await expect(page).toHaveURL(new RegExp(`${transferPath}$`));
    await expectTransferDetails();
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`${transferPath}$`));
    await expectTransferDetails();

    const transfer = need('move', await service.from('stock_wo_transfers').select('id, number').eq('id', transferId).single());
    expect(transfer.number).toMatch(/^WOT-/);
    const issueHalf = need('issue half', await service.from('stock_documents').select('id, status').eq('wo_transfer_id', transferId).eq('kind', 'issue').single());
    expect(issueHalf.status).toBe('Posted');
    const files = await service.from('stock_document_files').select('id, file_path').eq('document_id', issueHalf.id);
    if (files.error) throw files.error;
    expect(files.data).toHaveLength(1);
    expect(files.data?.[0]?.file_path).toContain('/signed.jpg');
  } finally {
    if (siteId) {
      const documents = await service.from('stock_documents').select('id').eq('warehouse_id', siteId);
      expect(documents.error).toBeNull();
      const documentIds = (documents.data ?? []).map((document) => document.id);
      const files = documentIds.length
        ? await service.from('stock_document_files').select('file_path').in('document_id', documentIds)
        : { data: [], error: null };
      expect(files.error).toBeNull();
      // A posted document's paper cannot be removed through the storage API, so the object row goes with the owner's triggers off.
      const paths = (files.data ?? []).map((file) => `'${file.file_path.replace(/'/g, "''")}'`).join(',');
      sqlAsOwner(`${paths ? `delete from storage.objects where bucket_id = 'stock-documents' and name in (${paths});` : ''}
        delete from stock_document_files where document_id in (select id from stock_documents where warehouse_id = '${siteId}');
        delete from stock_ledger where item_id = '${itemId || '00000000-0000-0000-0000-000000000000'}';
        delete from stock_balances where item_id = '${itemId || '00000000-0000-0000-0000-000000000000'}';
        delete from stock_document_lines where document_id in (select id from stock_documents where warehouse_id = '${siteId}');
        delete from stock_documents where warehouse_id = '${siteId}';
        delete from stock_wo_transfers where warehouse_id = '${siteId}';
        delete from stock_warehouse_keepers where warehouse_id = '${siteId}';
        delete from stock_warehouses where id = '${siteId}';`);
    }
    if (woIds.length) sqlAsOwner(`delete from work_orders where id in (${woIds.map((id) => `'${id}'`).join(',')});`);
    if (workItemId) sqlAsOwner(`delete from boq_items where id = '${workItemId}';`);
    if (itemId) sqlAsOwner(`delete from stock_items where id = '${itemId}';`);
    if (unitId) sqlAsOwner(`delete from stock_units where id = '${unitId}';`);
    if (originalSettings) {
      expect((await admin.rpc('set_stock_handover_scope', { p_scope: originalSettings.stock_handover_scope })).error).toBeNull();
      expect((await admin.rpc('set_stock_proof_timing', { p_timing: originalSettings.stock_proof_timing })).error).toBeNull();
      expect((await admin.rpc('set_stock_wo_transfers', { p_on: originalSettings.stock_wo_transfers })).error).toBeNull();
    }
    await storekeeper.cleanup();
  }
});
