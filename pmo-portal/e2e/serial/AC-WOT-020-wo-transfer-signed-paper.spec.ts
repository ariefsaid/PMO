// @e2e-isolation: serial — sets the organisation-wide handover scope and proof timing, which every stock journey reads; both are restored to transfers / before_posting in finally.
/** AC-WOT-020 (#3141) — the storekeeper moves leftover material from one work order to another when the organisation needs the signed paper
 *  before posting: they choose the paper on the move form, and the move posts with that paper on both of its documents. */
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, makeWorkItem, postReceive, runSuffix, SEED_PROJECT_ID, SEED_PROJECT_NAME, userClient } from '../support/stockFixture';

test.setTimeout(300_000);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

test('AC-WOT-020 the storekeeper attaches the signed paper on the move form and the move between work orders posts with it', async ({ page }) => {
  const svc = serviceClient('AC-WOT-020');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const storekeeper = await roleJobUser(svc, 'storekeeper', runId('wot-sk'));
  const woA = randomUUID();
  const woB = randomUUID();
  let itemId = '';
  let unitId = '';
  let siteId = '';
  let boqId = '';
  let scopeChanged = false;
  try {
    const project = need('project', await svc.from('projects').select('org_id,currency').eq('id', SEED_PROJECT_ID).single());
    for (const [id, n] of [[woA, 'A'], [woB, 'B']] as const) {
      ok(`work order ${n}`, await svc.from('work_orders').insert({ id, org_id: project.org_id, project_id: SEED_PROJECT_ID, title: `Move ${n} ${sfx}`, wo_number: `WO-WOT${n}-${sfx}`,
        status: 'Issued', issued_at: new Date().toISOString(), order_value: 10000, tax_treatment: 'exclusive', tax_amount: 0, currency: project.currency }));
    }
    const item = await makeItem(admin, sfx, 'WOT');
    itemId = item.id;
    unitId = need('unit', await svc.from('stock_items').select('unit_id').eq('id', item.id).single()).unit_id;
    const site = await makeWarehouse(admin, sfx, 'WOTS', 'site', SEED_PROJECT_ID);
    siteId = site.id;
    const boq = await makeWorkItem(admin, sfx);
    boqId = boq.id;
    await keeperOf(admin, site.id, storekeeper.id);
    // Precondition: 5 sit at the site, issued to work order A.
    await postReceive(admin, site.id, item.id, '5');
    const issue = await admin.rpc('create_stock_document', { p_header: { kind: 'issue', warehouse_id: site.id, project_id: SEED_PROJECT_ID },
      p_lines: [{ item_id: item.id, quantity: '5', boq_item_id: boq.id }], p_post: true });
    if (issue.error) throw new Error(`issue: ${issue.error.message}`);
    ok('attribute to A', await admin.rpc('set_cost_attribution', { p_source: 'stock_document', p_ids: [issue.data as string], p_work_order_id: woA, p_discipline_id: null }));
    // The organisation needs the signed document before an issue posts.
    expect((await admin.rpc('set_stock_proof_timing', { p_timing: 'before_posting' })).error).toBeNull();
    expect((await admin.rpc('set_stock_handover_scope', { p_scope: 'transfers_and_issues' })).error).toBeNull();
    scopeChanged = true;

    // 1. The storekeeper fills the move and chooses the signed paper on the same form.
    await storekeeper.signIn(page);
    await page.goto('/stock/work-order-transfer');
    await page.getByRole('combobox', { name: /Project/ }).selectOption({ label: SEED_PROJECT_NAME });
    await page.getByRole('combobox', { name: /From work order/ }).selectOption({ label: `WO-WOTA-${sfx} - Move A ${sfx}` });
    await page.getByRole('combobox', { name: /To work order/ }).selectOption({ label: `WO-WOTB-${sfx} - Move B ${sfx}` });
    await page.getByRole('combobox', { name: /Where the material is/ }).selectOption({ label: `${site.code} - ${site.name}` });
    await page.getByRole('combobox', { name: /Item1/ }).selectOption({ label: `${item.code} - ${item.name}` });
    await page.getByRole('textbox', { name: /Quantity1/ }).fill('2');
    await page.getByLabel('Signed paper').setInputFiles({ name: 'signed-transfer.pdf', mimeType: 'application/pdf', buffer: PDF });
    await page.getByRole('button', { name: 'Move to the other work order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move to the other work order' }).click();

    // 2. Goal: the move posted, and both of its documents carry the signed paper.
    await expect(page).toHaveURL(/\/stock\/work-order-transfer\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const wotId = page.url().split('/').pop()!;
    const docs = need('halves', await svc.from('stock_documents').select('id, status').eq('wo_transfer_id', wotId));
    expect(docs.map((d) => d.status)).toEqual(['Posted', 'Posted']);
    const files = need('papers', await svc.from('stock_document_files').select('document_id, file_path').in('document_id', docs.map((d) => d.id)));
    expect(new Set(files.map((f) => f.document_id)).size).toBe(2);
    expect(files.every((f) => f.file_path.endsWith('/signed-transfer.pdf'))).toBe(true);
  } finally {
    if (scopeChanged) await admin.rpc('set_stock_handover_scope', { p_scope: 'transfers' });
    if (siteId) {
      sqlAsOwner(`
        delete from stock_document_files where document_id in (select id from stock_documents where warehouse_id = '${siteId}');
        delete from stock_ledger where warehouse_id = '${siteId}'; delete from stock_balances where warehouse_id = '${siteId}';
        delete from stock_document_lines where document_id in (select id from stock_documents where warehouse_id = '${siteId}');
        update stock_documents set wo_transfer_id = null where warehouse_id = '${siteId}';
        delete from stock_wo_transfers where warehouse_id = '${siteId}';
        delete from stock_documents where warehouse_id = '${siteId}';
        delete from stock_warehouse_keepers where warehouse_id = '${siteId}';
        delete from storage.objects where bucket_id = 'stock-documents' and name like '%/pending/${storekeeper.id}/%';
      `);
      ok('site cleanup', await svc.from('stock_warehouses').delete().eq('id', siteId));
    }
    ok('work orders cleanup', await svc.from('work_orders').delete().in('id', [woA, woB]));
    if (boqId) ok('work item cleanup', await svc.from('boq_items').delete().eq('id', boqId));
    if (itemId) ok('item cleanup', await svc.from('stock_items').delete().eq('id', itemId));
    if (unitId) ok('unit cleanup', await svc.from('stock_units').delete().eq('id', unitId));
    await storekeeper.cleanup();
  }
});
