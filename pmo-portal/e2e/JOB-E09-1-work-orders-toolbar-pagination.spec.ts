// @e2e-isolation: self-isolated — owns two PM projects and 56 issued work orders, removed in finally.
// JOB-E09-1 (story 9.1) — a Project Manager filters the work-order list, sees the matching-of-total count in the one
// toolbar row, changes the page size (25 default, 25/50/100 offered), opens page two and reloads: the page number,
// page size and filter stay in the address and the same filtered page returns.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from './helpers';
import { cleanupAll, ok, ORG_ID, ownProject, PM_ID, runId, serviceClient } from './support/jobFixtures';

test.setTimeout(120_000);

test('JOB-E09-1 the list toolbar keeps chips, count and numbered pages with the page in the address', async ({ page }) => {
  const admin = serviceClient('JOB-E09-1');
  const suffix = runId('E09');
  const total = 55;
  const projectId = await ownProject(admin, suffix, PM_ID);
  const projects = [projectId];
  try {
    const seeded = Array.from({ length: total }, (_, i) => ({
      org_id: ORG_ID, project_id: projectId, title: `Toolbar journey ${suffix} ${i + 1}`,
      status: 'Issued', wo_number: `WO-${suffix}-${i + 1}`, issued_at: new Date().toISOString(),
      order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));
    ok('toolbar orders', await admin.from('work_orders').insert(seeded));
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, 'pm@acme.test', { goto: '/work-orders' });
    // Filter to this run's rows: the search box is in the one toolbar row, beside the chips and the count.
    await page.getByRole('searchbox', { name: 'Search by number, title or project' }).fill(suffix);
    const count = page.getByTestId('list-page-count');
    await expect(count).toHaveText(new RegExp(`^${total} of \\d+ work orders?$`));
    await waitForFonts(page);
    const toolbar = page.getByTestId('work-orders-toolbar-row');
    const search = await toolbar.getByRole('searchbox').boundingBox();
    const countBox = await count.boundingBox();
    expect(search).not.toBeNull();
    expect(countBox).not.toBeNull();
    expect(countBox!.y).toBeLessThan(search!.y + search!.height);
    expect(countBox!.y + countBox!.height).toBeGreaterThan(search!.y);
    // The pager offers 25 by default, with 25, 50 and 100 only.
    const pageSize = page.getByRole('combobox', { name: 'Rows per page' });
    await expect(pageSize).toHaveValue('25');
    await expect(pageSize.locator('option')).toHaveCount(3);
    // Change the page size: it lands in the address and the rows follow it.
    await pageSize.selectOption('50');
    await expect(page).toHaveURL(/pageSize=50/);
    const orders = page.getByRole('row').filter({ hasText: 'WO-' + suffix + '-' });
    await expect(orders).toHaveCount(50);
    const numbers = async () => (await orders.allTextContents()).map((text) => {
      const number = text.match(new RegExp('WO-' + suffix + '-[0-9]+'))?.[0];
      if (!number) throw new Error('Work order number missing from filtered row');
      return number;
    });
    // Equal sort keys can be ordered by ID, independently of insertion order.
    const first = await numbers();
    // Open page two: the number stays in the address beside the filter.
    await page.getByRole('button', { name: 'Page 2' }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get('q') === suffix && url.searchParams.get('page') === '2' && url.searchParams.get('pageSize') === '50');
    await expect(orders).toHaveCount(total - 50);
    const second = await numbers();
    expect([...first, ...second].sort()).toEqual(seeded.map((row) => row.wo_number).sort());
    // Reload: the same filtered page returns, count unchanged, page size still 50.
    await page.reload();
    await expect(page).toHaveURL((url) => url.searchParams.get('q') === suffix && url.searchParams.get('page') === '2' && url.searchParams.get('pageSize') === '50');
    await expect(orders).toHaveCount(total - 50);
    expect(await numbers()).toEqual(second);
    await expect(count).toHaveText(new RegExp(`^${total} of \\d+ work orders?$`));
    await expect(pageSize).toHaveValue('50');

    // The project filter is offered only when more than one project has orders.
    const other = await ownProject(admin, runId('Other'), PM_ID);
    projects.push(other);
    ok('other project order', await admin.from('work_orders').insert({
      ...seeded[0], project_id: other, title: 'Outside the filter', wo_number: runId('WO-other'),
    }));
    // The full desktop row must still fit with two active chips and a search.
    await page.goto('/work-orders?project=' + projectId + '&status=Issued&q=' + encodeURIComponent(suffix));
    await expect(count).toHaveText(new RegExp(`^${total} of \\d+ work orders?$`));
    const chips = toolbar.locator('[data-slot="filter-chip"]');
    await expect(chips).toHaveCount(2);
    await waitForFonts(page);
    const busySearch = await toolbar.getByRole('searchbox').boundingBox();
    for (const control of [chips.first(), chips.last(), toolbar.getByRole('button', { name: 'Clear all' }),
      toolbar.getByRole('combobox', { name: 'Group by' }), toolbar.getByTestId('list-columns-button'), count]) {
      const bounds = await control.boundingBox();
      expect(bounds!.y).toBeLessThan(busySearch!.y + busySearch!.height);
      expect(bounds!.y + bounds!.height).toBeGreaterThan(busySearch!.y);
    }
    expect(await toolbar.evaluate(row => row.scrollWidth - row.clientWidth)).toBeLessThanOrEqual(1);
  } finally {
    await cleanupAll(admin, [
      ['work_orders', 'project_id', projects],
      ['projects', 'id', projects],
    ]);
  }
});
