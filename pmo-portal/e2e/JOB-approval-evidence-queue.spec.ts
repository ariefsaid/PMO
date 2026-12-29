// @e2e-isolation: self-isolated — creates and removes its own project and purchase requests.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { login, requireServiceRoleKey, decisionOutcome } from './helpers';
import { managedProject } from './support/managedProject';

const manager = '00000000-0000-0000-0000-0000000000a2';
const requester = '00000000-0000-0000-0000-0000000000a4';
const org = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';

test('a project manager approves and returns purchases and opens the next evidence from the success line', async ({ page }) => {
  const key = requireServiceRoleKey();
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  test.skip(!key || !url, 'Requires a service-role client for owned fixtures');
  const db = createClient(url!, key!);
  const tag = `Decision queue ${crypto.randomUUID()}`;
  let projectId: string | undefined;
  const ids: string[] = [];
  try {
    const project = await db.from('projects').insert(managedProject(manager, { org_id: org, name: tag, status: 'Ongoing Project' })).select('id').single();
    if (project.error) throw project.error;
    projectId = project.data.id;
    const titles = [0, 1, 2].map((i) => `${tag} ${i}`);
    for (const [i, title] of titles.entries()) {
      const row = await db.from('procurements').insert({ org_id: org, project_id: projectId, title, requested_by_id: requester, status: 'Requested', currency: 'USD', total_value: 100 + i, created_at: new Date(Date.now() - (3 - i) * 86400000).toISOString() }).select('id').single();
      if (row.error) throw row.error;
      ids.push(row.data.id);
    }
    await login(page, 'pm@acme.test');
    await page.goto('/approvals?scope=procurement');
    await page.getByRole('searchbox', { name: /search approvals|cari persetujuan/i }).fill(tag);
    const queue = page.getByTestId('approvals-queue-region');
    await queue.getByRole('button', { name: new RegExp(titles[0]) }).click();
    const pane = page.getByTestId('approvals-preview-region');
    const bar = page.getByTestId('decision-bar');
    await bar.getByRole('button', { name: /^(approve|setujui)$/i }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^(approve|setujui)$/i }).click();
    await expect(decisionOutcome(page, 'Procurement approved')).toContainText(titles[0]);
    await page.getByRole('button', { name: /^(open next|buka berikutnya)/i }).click();
    await expect(pane.getByRole('heading', { name: titles[1] })).toBeVisible();
    await bar.getByRole('button', { name: /^(return|kembalikan)$/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('Please revise the requested quantity.');
    await dialog.getByRole('button', { name: /^(return|kembalikan)$/i }).click();
    await expect(decisionOutcome(page, 'Procurement returned')).toContainText(titles[1]);
    await page.getByRole('button', { name: /^(open next|buka berikutnya)/i }).click();
    await expect(pane.getByRole('heading', { name: titles[2] })).toBeVisible();
    const rows = await db.from('procurements').select('id,status').in('id', ids);
    expect(rows.error).toBeNull();
    expect(rows.data?.find((row) => row.id === ids[0])?.status).toBe('Approved');
    expect(rows.data?.find((row) => row.id === ids[1])?.status).toBe('Rejected');
  } finally {
    for (const id of ids) {
      for (const table of ['payments', 'procurement_invoices', 'procurement_receipts', 'purchase_orders', 'purchase_requests', 'procurement_status_events']) await db.from(table).delete().eq('procurement_id', id);
      await db.from('notifications').delete().eq('metadata->entity->>id', id);
      await db.from('procurements').delete().eq('id', id);
    }
    if (projectId) await db.from('projects').delete().eq('id', projectId);
  }
});
