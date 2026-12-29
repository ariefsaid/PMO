// @e2e-isolation: serial — temporarily changes the seed organisation price setting and ERP link and restores them; owns and cleans its users, project, work order and costs.
import { test, expect, type Page } from '@playwright/test';
import { waitForFonts } from '../helpers';
import { ORG_ID, need, ok, cleanupAll, cleanupEquipment, equipmentCost, seedPostedCategoryClaim, projectWithWorkOrders, runId, serviceClient, type EquipmentCostFixture } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { openWorkOrderArea } from '../support/workOrderArea';
import { captureErpLink, linkBenchLikeSeed, restoreErpLink } from './_erpLinkState';

test.setTimeout(120_000);

/** Read the same RLS-scoped sources as the signed-in browser, without printing its session token. */
async function readAsPage(page: Page, path: string, body?: object): Promise<unknown> {
  return page.evaluate(async ({ url, key, path, body }) => {
    const storageKey = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'));
    if (!storageKey) throw new Error('Missing signed-in session');
    const token = JSON.parse(localStorage.getItem(storageKey)!).access_token as string;
    const response = await fetch(`${url}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Fixture visibility check failed: ${response.status}`);
    return response.json();
  }, { url: process.env.SUPABASE_URL!, key: process.env.VITE_SUPABASE_ANON_KEY!, path, body });
}


test('a project manager reads two actual cost categories on desktop and phone, while hidden prices have an explanation', async ({ page }) => {
  const admin = serviceClient('JOB-cost-category-breakdown');
  const run = runId('COSTCAT');
  const previous = need('read price visibility setting', await admin.from('organizations').select('hide_prices_from_requesters').eq('id', ORG_ID).single()).hide_prices_from_requesters;
  const priorLink = await captureErpLink(admin);
  const pm = await roleJobUser(admin, 'project_manager', `${run}-pm`);
  const engineer = await roleJobUser(admin, 'engineer', `${run}-eng`);
  let projectId = '';
  let woId = '';
  let claimId = '';
  let unpostedClaimId = '';
  let equipment: EquipmentCostFixture | undefined;
  try {
    // The journey is about an organisation that reads the ERP ledger, so it sets that link itself.
    await linkBenchLikeSeed(admin);
    const fx = await projectWithWorkOrders(admin, run, ['Equipment'], { managerId: pm.id });
    projectId = fx.projectId;
    woId = fx.workOrders[0].id;
    equipment = await equipmentCost(admin, run, projectId, 100, [{ woId, day: '2026-11-10', hours: 3, authorId: engineer.id }]);
    // The ledger-mode reader includes an approved claim only after its approval posting is pushed.
    claimId = await seedPostedCategoryClaim(admin, { projectId, workOrderId: woId, claimantId: engineer.id, approverId: pm.id, title: run });
    unpostedClaimId = need('unposted approved claim', await admin.from('expense_claims').insert({
      org_id: ORG_ID, claimant_id: engineer.id, project_id: projectId, work_order_id: woId, kind: 'claim',
      currency: 'USD', amount: 80, status: 'Approved', title: `${run} unposted`, approved_by_id: pm.id, approved_at: new Date().toISOString(),
    }).select('id').single()).id;
    ok('show prices for PM', await admin.from('organizations').update({ hide_prices_from_requesters: false }).eq('id', ORG_ID));
    await pm.signIn(page);
    const costAmounts = await readAsPage(page, 'rpc/work_order_cost_amounts', { p_project_id: projectId }) as Array<{ source: string; record_id: string; reason: string; amount: string | null }>;
    expect(costAmounts).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'expense_claim', record_id: claimId, reason: 'counted', amount: '125.00' }),
      expect.objectContaining({ source: 'expense_claim', record_id: unpostedClaimId, reason: 'not-posted', amount: null }),
    ]));
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/work-orders/${woId}`);
      await openWorkOrderArea(page, 'cost');
      const table = page.getByTestId('wo-page-pva-categories');
      await expect(table).toBeVisible({ timeout: 20_000 });
      await expect(table).toContainText('425');
      for (const [category, actual] of [['equipment', '300'], ['claims', '125']]) {
        const row = table.getByTestId('wo-category-' + category);
        await expect(row).toContainText('No plan');
        await expect(row).toContainText('Not known yet');
        await expect(row).toContainText(actual);
      }
      if (width === 390) {
        await waitForFonts(page);
        // On a phone the rows are stacked: no table, one block per category.
        await expect(table.getByRole('table')).toHaveCount(0);
        const card = table.getByTestId('wo-category-equipment');
        await expect(card).toBeVisible();
        for (const label of ['Plan', 'Actual', 'Difference']) await expect(card.locator('dt', { hasText: label })).toBeVisible();
        const labelPositions = await card.locator('dt').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
        expect(labelPositions.every((top, i) => i === 0 || top > labelPositions[i - 1])).toBe(true);
        expect(await table.evaluate((node) => {
          const ancestors: Element[] = [];
          for (let el = node.parentElement; el && el !== document.body; el = el.parentElement) ancestors.push(el);
          return [...ancestors, node, ...node.querySelectorAll('*')].filter((el) => {
          const style = getComputedStyle(el);
          return /(auto|scroll)/.test(style.overflowX) && (el as HTMLElement).offsetParent !== null;
          }).every((el) => el.scrollWidth <= el.clientWidth + 1);
        })).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
      }
    }
    ok('hide prices', await admin.from('organizations').update({ hide_prices_from_requesters: true }).eq('id', ORG_ID));
    await engineer.signIn(page);
    expect(await readAsPage(page, 'rpc/get_may_see_prices', {})).toBe(false);
    const ownEquipment = await readAsPage(page, `work_order_cost_lines?select=record_id,source,work_order_id,quantity&work_order_id=eq.${woId}&source=eq.equipment_usage`) as Array<{ record_id: string; quantity: number }>;
    expect(ownEquipment).toHaveLength(1);
    expect(Number(ownEquipment[0].quantity)).toBe(3);
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'cost');
    await expect(page.getByTestId('wo-page-pva-categories')).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Costs' })).toHaveCount(0);
    await expect(page.getByTestId('cost-group-equipment_usage')).toHaveCount(0);
    await page.getByRole('link', { name: 'Open cost records' }).click();
    await expect(page.getByTestId('cost-group-equipment_usage')).toBeVisible();
    await expect(page.getByTestId(`cost-line-${ownEquipment[0].record_id}`)).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /cost and plan are hidden/i })).toHaveCount(1);
  } finally {
    try {
      ok('restore price visibility setting', await admin.from('organizations').update({ hide_prices_from_requesters: previous }).eq('id', ORG_ID));
      await restoreErpLink(admin, priorLink);
    } finally {
      await cleanupEquipment(admin, equipment);
      await cleanupAll(admin, [['expense_claims', 'id', [claimId, unpostedClaimId].filter(Boolean)], ['work_orders', 'id', woId ? [woId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
      await pm.cleanup();
      await engineer.cleanup();
    }
  }
});
