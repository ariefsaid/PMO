// @e2e-isolation: self-isolated — owns its organisation, logins, project, purchases and accounting document; removes them in finally.
import { test, expect, type Page, type Request } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3743 — the old address /erp-purchases, by role.
 *
 * The address forwards to Purchases with the "Not in a procurement" tab named in it. The Executive is not offered that
 * tab and gets the full list, but the page once skipped its quick first figures because of the tab name. The Executive
 * journey holds ONLY the full list's response and requires the total and the "need approval" figure to be on screen
 * while it is held (E03-REQ-39). Admin and Finance must still land on the tab with its documents (E03-REQ-40).
 */
// A service worker could answer a read itself, and page.route would never see it.
test.use({ serviceWorkers: 'block' });
test.setTimeout(120_000);

const FIGURES = '3 purchases, 2 need approval';

const listsMenu = (page: Page) => page.getByRole('combobox', { name: 'Procurement lists' });

/** The full purchase list: a GET with the list's own columns. The quick figures are HEAD count reads of the same source. */
function isFullPurchaseList(request: Request): boolean {
  if (request.method() !== 'GET') return false;
  const url = new URL(request.url());
  return /\/rest\/v1\/procurements(_masked)?$/.test(url.pathname) && (url.searchParams.get('select') ?? '').includes('budget_category');
}

/** One organisation with three purchases (two waiting for approval), one unlinked accounting document and one login. */
async function withPurchases(
  jobRole: string,
  journey: (fixture: { signIn: (page: Page) => Promise<void>; tag: string; invoiceName: string }) => Promise<void>,
): Promise<void> {
  const db = serviceClient('AC-3743');
  const orgId = crypto.randomUUID();
  const tag = runId('c3743');
  const invoiceName = `PINV-${tag}`;
  let user: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'USD' }));
    user = await createJobRoleUser(db, orgId, jobRole);
    const requester = user.id;
    const project = need('project', await db.from('projects').insert({
      org_id: orgId, name: `${tag} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id').single());
    ok('purchases', await db.from('procurements').insert(['Requested', 'Requested', 'Draft'].map((status, i) => ({
      org_id: orgId, project_id: project.id, requested_by_id: requester, title: `${tag} purchase ${i + 1}`, status, total_value: 100 * (i + 1), currency: 'USD',
    }))));
    // The sync is the only writer in production; the service role stands in for it here.
    ok('accounting document', await db.from('erp_purchase_documents').insert({
      org_id: orgId, erp_doctype: 'Purchase Invoice', erp_name: invoiceName, supplier_name: `${tag} supplier`, doc_date: '2026-02-01', due_date: '2026-03-01',
      currency: 'USD', grand_total: 4_321, net_total: 4_321, outstanding_amount: 0, erp_status: 'Paid', erp_docstatus: 1, project_ids: [project.id], erp_modified: '2026-02-01 10:00:00',
    }));
    await journey({ signIn: user.signIn, tag, invoiceName });
  } finally {
    removeJobOrganization(orgId);
    await user?.remove();
  }
}

test('AC-3743 the Executive opens /erp-purchases and sees the total and need-approval figures before the full list', async ({ page }) => {
  await withPurchases('executive', async ({ signIn, tag }) => {
    await signIn(page);

    // A fresh page, so every read the hold sees belongs to this address and not to the home page.
    const purchases = await page.context().newPage();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let held = 0;
    await purchases.route((url) => /\/rest\/v1\/procurements(_masked)?$/.test(url.pathname), async (route) => {
      if (isFullPurchaseList(route.request())) { held += 1; await gate; }
      await route.continue();
    });

    try {
      await purchases.goto('/erp-purchases');
      await expect(purchases).toHaveURL(/\/procurement\?tab=orphans$/);

      // The figures the Executive came for are on screen while the full list is still unanswered.
      await expect(purchases.getByText(FIGURES, { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect.poll(() => held, { message: 'the full list read is being held', timeout: 30_000 }).toBeGreaterThan(0);
      await expect(purchases.getByText(FIGURES, { exact: true })).toBeVisible();
      await expect(purchases.getByText(`${tag} purchase 1`)).toHaveCount(0);
    } finally {
      release();
    }

    // The full list then arrives and agrees with the first figures. The tab named in the address is not offered.
    await expect(purchases.getByText(`${tag} purchase 1`).first()).toBeVisible({ timeout: 30_000 });
    await expect(purchases.getByTestId('list-page-footer-count')).toHaveText(FIGURES);
    await expect(listsMenu(purchases)).toHaveValue('all');
    await expect(listsMenu(purchases).getByRole('option', { name: /Not in a procurement/ })).toHaveCount(0);
  });
});

for (const { role, jobRole } of [{ role: 'Admin', jobRole: 'administrator' }, { role: 'Finance', jobRole: 'finance_manager' }]) {
  test(`AC-3743 ${role} opens /erp-purchases on the "Not in a procurement" tab`, async ({ page }) => {
    await withPurchases(jobRole, async ({ signIn, tag, invoiceName }) => {
      await signIn(page);
      await page.goto('/erp-purchases');
      await expect(page).toHaveURL(/\/procurement\?tab=orphans$/);

      // The document with its supplier and project is the tab's content, not only its name in the menu.
      const row = page.locator('tr', { hasText: invoiceName });
      await expect(row).toContainText(`${tag} supplier`, { timeout: 30_000 });
      await expect(row).toContainText(`${tag} project`);
      await expect(listsMenu(page)).toHaveValue('orphans');
      await expect(listsMenu(page).getByRole('option', { name: /^Not in a procurement 1/ })).toHaveCount(1);
      await expect(page.getByText(`${tag} purchase 1`)).toHaveCount(0);
    });
  });
}
