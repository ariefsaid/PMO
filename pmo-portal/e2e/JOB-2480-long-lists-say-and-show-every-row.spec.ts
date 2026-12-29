// @e2e-isolation: self-isolated — owns a disposable organisation, its two logins and all its rows; removes them all in finally.
/**
 * JOB-2480 — in a firm with hundreds of projects and thousands of purchases and invoices:
 * a Project Manager opens a saved view that counts 517 projects, and its table says that it shows 500 of them;
 * the same person finds the oldest purchase, and a Finance person the oldest invoice, in lists of several server pages.
 * The pages after the first must be on the way at the same time (four at most), and every row must arrive once.
 */
import { expect, test, type Page } from '@playwright/test';
import { ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

const PROJECTS = 517;
const ROWS = 3200;

/** Record every list page: how many were in flight together, and the ids that arrived. */
function watchPages(page: Page, isPage: (url: string) => boolean) {
  let live = 0;
  const seen = { together: 0, ids: [] as string[] };
  page.on('request', (r) => { if (r.method() !== 'OPTIONS' && isPage(r.url())) seen.together = Math.max(seen.together, ++live); });
  page.on('requestfailed', (r) => { if (isPage(r.url())) live--; });
  page.on('response', async (r) => {
    if (r.request().method() === 'OPTIONS' || !isPage(r.url())) return;
    const body = await r.json().catch(() => null) as { id: string }[] | { rows: { id: string }[] } | null;
    live--;
    for (const row of Array.isArray(body) ? body : body?.rows ?? []) seen.ids.push(row.id);
  });
  return seen;
}

test('JOB-2480 a cut table names its total, and long purchase and invoice lists show every row', async ({ page, browser }) => {
  const db = serviceClient('JOB-2480');
  const orgId = crypto.randomUUID();
  const tag = runId('long-lists');
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  let finance: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  const insert = async (table: string, rows: Record<string, unknown>[]) => {
    for (let i = 0; i < rows.length; i += 1000) ok(table, await db.from(table).insert(rows.slice(i, i + 1000)));
  };
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    manager = await createJobRoleUser(db, orgId, 'project_manager');
    finance = await createJobRoleUser(db, orgId, 'finance_manager');
    const managerId = manager.id;
    const projects = Array.from({ length: PROJECTS }, (_, i) => ({
      id: crypto.randomUUID(), org_id: orgId, name: `Long list site ${i + 1}`, status: 'Ongoing Project', currency: 'IDR', project_manager_id: managerId,
    }));
    await insert('projects', projects);
    const customerId = crypto.randomUUID();
    await insert('companies', [{ id: customerId, org_id: orgId, name: `${tag} client`, type: 'Client' }]);
    const day = (i: number) => new Date(Date.UTC(2026, 0, 1) - i * 3_600_000).toISOString();
    await insert('procurements', Array.from({ length: ROWS }, (_, i) => ({
      org_id: orgId, project_id: projects[i % PROJECTS].id, requested_by_id: managerId, status: 'Draft', currency: 'IDR', total_value: i + 1,
      title: i === ROWS - 1 ? `${tag} oldest purchase` : `Purchase ${i + 1}`, created_at: day(i),
    })));
    await insert('sales_invoices', Array.from({ length: ROWS }, (_, i) => ({
      org_id: orgId, project_id: projects[i % PROJECTS].id, customer_id: customerId, status: 'Draft', currency: 'IDR', amount: i + 1, tax_amount: 0,
      tax_treatment: 'exclusive', si_number: i === ROWS - 1 ? `${tag}-OLDEST` : `SI-${i + 1}`, invoice_date: day(i).slice(0, 10), pmo_native: false,
    })));
    const viewId = crypto.randomUUID();
    ok('view', await db.from('user_views').insert({
      id: viewId, org_id: orgId, user_id: managerId, scope: 'private', name: `${tag} view`,
      spec: { version: 1, panels: [
        { id: 'count', primitive: 'KPITile', querySpec: { entity: 'projects', select: ['id'], aggregate: { fn: 'count', column: 'id', alias: 'total' } }, props: { icon: 'doc', tone: 'blue', label: 'Project count' } },
        { id: 'table', primitive: 'DataTable', querySpec: { entity: 'projects', select: ['name', 'status'] } },
      ] },
    }));

    // The view counts every project; its table stops at 500 and says so.
    await manager.signIn(page);
    await page.goto(`/views/${viewId}`);
    await expect(page.getByText(String(PROJECTS), { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(`Showing 500 of ${PROJECTS}`, { exact: true })).toBeVisible();

    // The purchase list: every row once, the later pages together, and the oldest purchase is found.
    const purchases = watchPages(page, (url) => url.includes('/rpc/purchase_list_page'));
    await page.goto('/procurement?groupBy=none');
    await expect.poll(() => new Set(purchases.ids).size, { timeout: 60_000 }).toBe(ROWS);
    expect(purchases.together).toBeGreaterThan(1);
    expect(purchases.together).toBeLessThanOrEqual(4);
    await page.getByRole('searchbox', { name: 'Search procurements' }).fill(`${tag} oldest purchase`);
    await expect(page.getByText(`${tag} oldest purchase`).first()).toBeVisible({ timeout: 30_000 });

    // The invoice list, as Finance.
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    try {
      const desk = await context.newPage();
      await finance.signIn(desk);
      const invoices = watchPages(desk, (url) => url.includes('/rest/v1/sales_invoices?') && url.includes('sales_invoice_authors'));
      await desk.goto('/sales-invoices');
      await expect.poll(() => invoices.ids.length, { timeout: 60_000 }).toBe(ROWS);
      expect(new Set(invoices.ids).size).toBe(ROWS);
      expect(invoices.together).toBeGreaterThan(1);
      expect(invoices.together).toBeLessThanOrEqual(4);
      await desk.getByRole('searchbox', { name: /search/i }).first().fill(`${tag}-OLDEST`);
      await expect(desk.getByText(`${tag}-OLDEST`).first()).toBeVisible({ timeout: 30_000 });
    } finally { await context.close(); }
  } finally {
    try { removeJobOrganization(orgId); } finally { if (manager) await manager.remove(); if (finance) await finance.remove(); }
  }
});
