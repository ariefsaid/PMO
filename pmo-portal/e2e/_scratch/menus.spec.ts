// @e2e-isolation: read-only — scratch (removed before the final commit)
import { test } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { overrideProfile, localePatch } from '../support/profile-override';
import type { Page } from '@playwright/test';
const WO_PID = '40000000-0000-0000-0000-000000000013';
const WO_ORG = '00000000-0000-0000-0000-000000000001';

const wo = (n: number, status: 'Draft' | 'Issued' | 'Closed', value: number, title: string, extra: Record<string, unknown> = {}) => ({
  id: `aaaaaaaa-0000-0000-0000-00000000000${n}`, org_id: WO_ORG, project_id: WO_PID, wo_number: status === 'Draft' ? null : `WO-261007000${n}`,
  client_po_number: status === 'Draft' ? null : `MSW-PO-260${n + 1}`, title, description: null, status, order_value: value,
  currency: 'USD', tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 11, tax_template: null, order_date: '2026-09-14',
  start_date: null, end_date: null, order_value_set_by: null, order_value_set_at: null, issued_by: null,
  issued_at: status === 'Draft' ? null : '2026-09-15T00:00:00Z', over_commit_ack_by: null, over_commit_ack_at: null,
  closed_at: status === 'Closed' ? '2026-10-04T00:00:00Z' : null, cancelled_at: null, created_at: '2026-09-14T00:00:00Z',
  tax_base_numerator: 1, tax_base_denominator: 1, ...extra,
});
const WO_ROWS = [
  wo(5, 'Issued', 50_000, 'Additional string combiner boxes'),
  wo(6, 'Draft', 40_000, 'Variation — cable tray rerouting'),
  wo(3, 'Closed', 120_000, 'Commissioning support'),
  wo(2, 'Issued', 300_000, 'Inverter supply and installation'),
  wo(1, 'Issued', 555_000, 'Roof structural reinforcement, Bays 1–4', { tax_treatment: 'inclusive', tax_amount: 55_000 }),
];
const woBilling = (r: (typeof WO_ROWS)[number], invoiced: number, pending: number, paid: number) => {
  const net = r.tax_treatment === 'inclusive' ? r.order_value - (r.tax_amount as number) : r.order_value;
  return {
    work_order_id: r.id, org_id: WO_ORG, project_id: WO_PID, status: r.status, currency: 'USD', order_net: net, invoiced, pending,
    paid, remaining: net - invoiced - pending, figures_complete: true, line_count: invoiced || pending ? 1 : 0,
    unpaid_count: invoiced > paid ? 1 : 0,
  };
};
const WO_BILL = [woBilling(WO_ROWS[0], 60_000, 0, 0), woBilling(WO_ROWS[1], 0, 0, 0), woBilling(WO_ROWS[2], 0, 0, 0), woBilling(WO_ROWS[3], 0, 300_000, 0),
  woBilling(WO_ROWS[4], 300_000, 50_000, 100_000)];

/** The current project_orders_table payload (rows with openTaskCount, areas, groups) for one project. */
async function stubProjectOrdersTable(page: Page, projectId: string) {
  await page.route('**/rest/v1/rpc/project_orders_table', async (r) => {
    const args = r.request().postDataJSON() as { p_billing?: boolean; p_cost?: boolean };
    const rows = WO_ROWS.map((order) => {
      const billing = WO_BILL.find((entry) => entry.work_order_id === order.id)!;
      const orderNet = order.tax_treatment === 'inclusive' ? order.order_value - Number(order.tax_amount) : order.order_value;
      return {
        id: order.id, wo_number: order.wo_number, title: order.title, status: order.status, project_id: projectId,
        project_name: 'Layout project', end_date: order.end_date, disciplineIds: [], progress: null,
        billing: args.p_billing ? { currency: 'USD', invoiced: billing.invoiced, orderNet, complete: true } : null,
        cost: args.p_cost ? { currency: 'USD', direct: null, plan: null } : null,
        openSteps: 0, late: 0, openTaskCount: 0,
      };
    });
    await r.fulfill({ json: { rows, disciplines: [], areas: [], groups: [], costError: false } });
  });
}

async function stubWorkOrders(page: Page, bahasa: boolean) {
  await page.route('**/rest/v1/work_orders?**', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: WO_ROWS }) : r.fallback()));
  await page.route('**/rest/v1/work_order_billing?**', (r) => r.fulfill({ json: WO_BILL }));
  await stubProjectOrdersTable(page, WO_PID);
  await page.route('**/rest/v1/external_domain_ownership?**', (r) =>
    r.fulfill({ json: [{ id: 'own-1', org_id: WO_ORG, external_tier: 'erpnext', domain: 'revenue' }] }));
  // The Invoice action needs a project client; the seed project has one, this only guarantees it on READ.
  await page.route('**/rest/v1/projects?**', async (r) => {
    if (r.request().method() !== 'GET' || !r.request().url().includes(WO_PID)) return r.fallback();
    const res = await r.fetch();
    let body = await res.json();
    const patch = (o: Record<string, unknown>) => (o && o.id === WO_PID ? { ...o, currency: 'USD', client_id: o.client_id ?? '30000000-0000-0000-0000-000000000001' } : o);
    body = Array.isArray(body) ? body.map(patch) : patch(body);
    return r.fulfill({ response: res, json: body });
  });
  if (bahasa) {
    await overrideProfile(page, localePatch('id'));
  }
}


test('menus per row', async ({ page }) => {
  await stubWorkOrders(page, false);
  await page.setViewportSize({ width: 1024, height: 900 });
  await signIn(page, 'finance@acme.test');
  await page.goto(`/projects/${WO_PID}/orders`);
  await page.getByRole('table', { name: 'Work order', exact: true }).waitFor();
  await waitForFonts(page);
  const rows = page.getByRole('table', { name: 'Work order', exact: true }).getByRole('row');
  const n = await rows.count();
  for (let i = 1; i < n; i++) {
    const row = rows.nth(i);
    const label = ((await row.textContent()) ?? '').slice(0, 40);
    await row.getByRole('button', { name: 'Row actions', exact: true }).click();
    const items = await page.getByRole('menuitem').allTextContents();
    console.log(`MENU ${label} => ${JSON.stringify(items)}`);
    await page.keyboard.press('Escape');
  }
});
