// @e2e-isolation: self-isolated — a throwaway organisation of its own (two-step transfer mode, proof may follow, a paper-tagged item, two locations, the storekeepers and the material coordinator); the whole organisation is removed in finally.
// Scope 3.5.13, 3.5.18, 3.5.23 on screen as the job roles. A storekeeper sends a paper-tagged transfer; the receiving storekeeper counts it without the signed paper,
// so the movement is on the list of what is missing proof. A person with no account signs on the holder's phone with a typed name and the movement leaves that list.
// The material coordinator reads who sent and who received, each with a time, and the handover record.
import { test, expect } from '@playwright/test';
import { runId, serviceClient, need } from './support/jobFixtures';
import { visibleToast } from './helpers';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, receive, stockItem, warehouse } from './support/scopeStock';
import { chooseItem } from './support/jobStock';

test.setTimeout(240_000);

const JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);

test('JOB-SC-3.5.13 a transfer received without its signed paper is on the missing-proof list; a guest signs on the holder\'s phone by name; the coordinator reads sender and receiver at each step', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.5.13');
  const run = runId('sc3513');
  const org = await scopeOrg(svc, run);
  try {
    const admin = await org.user('administrator');
    const sender = await org.user('storekeeper', 'send');
    const receiver = await org.user('storekeeper', 'recv');
    const coordinator = await org.user('material_coordinator');
    const adminDb = await clientFor(admin);
    // What an Administrator sets: two-step transfers, and a delivery may be confirmed before its proof arrives.
    for (const [fn, args] of [['set_stock_transfer_mode', { p_mode: 'two_step' }], ['set_stock_proof_timing', { p_timing: 'may_follow' }]] as const) {
      const r = await adminDb.rpc(fn, args);
      if (r.error) throw new Error(`${fn}: ${r.error.message}`);
    }
    const tag = need('tag', await svc.from('stock_tags').insert({ org_id: org.id, name: `Signed paper ${run}`, proof_required: 'paper', zero_cost: true }).select('id').single());
    const item = await stockItem(svc, org.id, `PRF${run.slice(-6)}`, undefined, { tag_id: tag.id });
    const source = await warehouse(svc, org.id, `SRC${run.slice(-5)}`, 'central');
    const dest = await warehouse(svc, org.id, `DST${run.slice(-5)}`, 'site');
    for (const [wh, who] of [[source, sender], [dest, receiver]] as const) {
      const k = await adminDb.rpc('set_stock_warehouse_keeper', { p_warehouse_id: wh.id, p_user_id: who.id, p_assigned: true });
      if (k.error) throw new Error('keeper: ' + k.error.message);
    }
    await receive(adminDb, source.id, item.id, '10', '0');

    // The sending storekeeper sends 4.
    await sender.signIn(page);
    await page.goto('/stock/transfers/new');
    await page.getByRole('combobox', { name: /From warehouse/ }).selectOption({ label: `${source.code} - ${source.name}` });
    await page.getByRole('combobox', { name: /To warehouse/ }).selectOption({ label: `${dest.code} - ${dest.name}` });
    await page.getByRole('combobox', { name: /Receiver/ }).selectOption(receiver.id);
    await chooseItem(page, item.code);
    await page.getByLabel(/^Quantity/).fill('4');
    await page.getByRole('button', { name: 'Send stock transfer' }).click();
    await page.getByRole('dialog', { name: 'Send this transfer?' }).getByRole('button', { name: 'Send transfer', exact: true }).click();
    await expect(page.getByText('In transit').first()).toBeVisible({ timeout: 20_000 });
    const transferId = page.url().split('/').pop() ?? '';
    const number = need('number', await svc.from('stock_transfers').select('number').eq('id', transferId).single()).number as string;

    // The receiving storekeeper counts it without the signed paper (it may follow).
    await receiver.signIn(page);
    await page.goto(`/stock/transfers/${transferId}`);
    await page.getByRole('textbox', { name: 'Counted' }).fill('4');
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(visibleToast(page, 'Receipt recorded')).toBeVisible({ timeout: 20_000 });

    // 3.5.13: the list of movements shows it with its missing proof.
    await page.goto('/stock/transfers');
    const row = page.getByRole('row').filter({ hasText: number });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText('Proof outstanding');

    // 3.5.18: the person who handed it over has no account; the holder types their name on the holder's phone and attaches the signed paper.
    await page.goto(`/stock/transfers/${transferId}`);
    await page.getByLabel('Kind of proof').selectOption({ label: 'Photo of the signed paper' });
    await page.getByRole('checkbox', { name: 'The person signing has no account' }).click();
    await page.getByLabel('Name of the person signing').fill('Pak Budi Santoso');
    await page.getByLabel('Photo of the signed paper', { exact: true }).setInputFiles({ name: 'signed.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await page.getByRole('button', { name: 'Record proof' }).click();
    await expect(page.getByText('Pak Budi Santoso')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('(no account)')).toBeVisible();
    await page.goto('/stock/transfers');
    await expect(page.getByRole('row').filter({ hasText: number })).not.toContainText('Proof outstanding', { timeout: 20_000 });

    // 3.5.23: the material coordinator reads the sender and the receiver, each with a time, and the handover on record.
    await coordinator.signIn(page);
    await page.goto(`/stock/transfers/${transferId}`);
    const summary = page.getByRole('region', { name: 'Summary' });
    await expect(summary).toContainText(new RegExp(`Sent by ${run} send on .*\\d{4}.*\\d{1,2}[:.]\\d{2}`));
    await expect(summary).toContainText(new RegExp(`Received by ${run} recv on .*\\d{4}.*\\d{1,2}[:.]\\d{2}`));
    await expect(page.getByText('Pak Budi Santoso')).toBeVisible();
  } finally {
    await org.drop();
  }
});
