// @e2e-isolation: self-isolated — a disposable organisation of its own (project, one finished work order imported from the file), its
// Administrator login, and the work order's past record; the whole organisation is removed in finally.
// JOB-PC14 (project control), finished work orders (#3234): at go-live the Administrator imports a finished work order from the client's
// file and loads its past record (finish date and cost) through the same functions the command line tool calls, then reads its sales
// against cost on Finance → Opening balances and finds the work order closed with nothing left to invoice.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('JOB-PC14 an administrator loads a finished work order from the file and reads its sales against cost', async ({ page }) => {
  const svc = serviceClient('JOB-PC14-history');
  const run = runId('JOBPC14H');

  const org = need('organisation', await svc.from('organizations').insert({ name: `${run} client`, built_in_roles_enabled: true }).select('id').single()) as { id: string };
  const currency = 'IDR';

  let adminId = '';
  try {
    ok('setup workflows on', await svc.from('org_setup_workflow_settings').insert({ org_id: org.id, enabled: true }));
    const actor = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: org.id, service: svc, run: `history-${run}`, displayName: `${run} administrator` });
    adminId = actor.id;
    const project = need('project', await svc.from('projects').insert({ org_id: org.id, name: `${run} project`, status: 'Ongoing Project', currency }).select('id').single()) as { id: string };

    // The Administrator's own session, as the command line tool uses it: import the finished order from the file, then load its past record.
    const api = createClient(
      process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321',
      process.env.VITE_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false } },
    );
    const signedIn = await api.auth.signInWithPassword({ email: `history-${run}@example.test`, password: actor.password });
    if (signedIn.error) throw signedIn.error;
    const spk = `SPK-${run.slice(-6)}`;
    const imported = await api.rpc('import_work_orders', { p_project: project.id, p_rows: [
      { title: `${run} finished scope`, client_po_number: spk, order_value: 250_000, tax_treatment: 'exclusive', tax_amount: 0, currency },
    ] });
    ok('import', imported);
    const woId = (imported.data as { ids: string[] }).ids[0];
    ok('past record', await api.rpc('load_work_order_history', { p_work_order_id: woId, p_closed_on: inDays(-60), p_cost: 180_000, p_note: `${run} file row 7` }));

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(`history-${run}@example.test`);
    await page.getByLabel(/password/i).fill(actor.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
    await page.goto('/finance/opening-balances');
    await expect(page.getByRole('heading', { name: 'Opening balances' })).toBeVisible({ timeout: 30_000 });

    // Source figures: sales 250,000 (the order's value in the file), cost 180,000, so a margin of 70,000.
    const amount = (n: string) => new RegExp(`(?:^|\\D)${n.replace(/(\d)(?=(\d{3})+$)/g, '$1[.,\\s]?')}(?:[.,]00)?(?:\\D|$)`);
    const card = page.getByRole('region', { name: 'Finished work orders: sales against cost' });
    const row = card.getByRole('row').filter({ hasText: spk });
    await expect(row).toContainText(`${run} project`, { timeout: 20_000 });
    await expect(row.getByRole('cell').nth(2)).toHaveText(amount('250000'));
    await expect(row.getByRole('cell').nth(3)).toHaveText(amount('180000'));
    await expect(row.getByRole('cell').nth(4)).toHaveText(amount('70000'));
    await expect(row).toContainText(`${run} file row 7`);

    // The work order itself: closed, its sales counted as already invoiced, nothing left to invoice.
    await row.getByRole('link', { name: spk }).click();
    await expect(page.getByRole('main')).toContainText(`${run} finished scope`, { timeout: 30_000 });
    await expect(page.getByRole('main')).toContainText('Closed');
    await openWorkOrderArea(page, 'billing');
    await expect(page.getByTestId('billing-invoiced')).toContainText(amount('250000'), { timeout: 30_000 });
  } finally {
    sqlAsOwner(`delete from public.work_order_history where org_id = '${org.id}';`);
    removeJobOrganization(org.id);
    if (adminId) ok('login cleanup', await svc.from('profiles').delete().eq('id', adminId));
  }
});
