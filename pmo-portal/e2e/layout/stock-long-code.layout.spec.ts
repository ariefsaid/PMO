// @e2e-isolation: self-isolated - seeds its own item, central warehouse, work item and stock; the append-only ledger cannot be cleaned (PQ-10), so every code carries a per-run suffix.
import { test, expect } from '@playwright/test';
import { signIn, waitForFonts } from '../helpers';
import { makeItem, makeWarehouse, postReceive, runSuffix, SEED_PROJECT_ID, userClient } from '../support/stockFixture';

test.setTimeout(180_000);

// AC-STOCK-LAYOUT-004 companion (#2404): the seeded codes the main stock layout spec sweeps are short. This spec
// seeds a warehouse code and a work-item code that no column can hold. Each must stay on one line, end in an
// ellipsis, keep its whole text as title, and leave a gap before the next column.
test('@layout stock ledger: long warehouse and work-item codes are cut with an ellipsis and never touch the next column @1024 @1440', async ({ page }) => {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const item = await makeItem(admin, sfx, 'L');
  // The database takes a warehouse code of at most 40 characters: `E2E-`, this tag and the suffix fill it.
  const wh = await makeWarehouse(admin, sfx, 'REARSTOREWORKSHOPNORTHGATEWAREHOUSE'.slice(0, 36 - sfx.length), 'central');
  const longCode = `E2EPIPEMWP${sfx}SEGMENT2XPIPESPOOLRUN07BETWEENTHEPUMPHOUSEANDTHETANK`;
  const boq = await admin.from('boq_items').insert({ project_id: SEED_PROJECT_ID, item_code: longCode, description: `E2E long-code work ${sfx}`, unit: 'm3', quantity: 10, rate: 1000 }).select('id').single();
  expect(boq.error, `boq: ${boq.error?.message ?? ''}`).toBeNull();

  await postReceive(admin, wh.id, item.id, '50');
  // Issue to the seed project against the long-code work item (Admin posts without being a keeper).
  // The ledger entry then carries the project name and the long work-item code in one cell.
  const issue = await admin.rpc('create_stock_document', {
    p_header: { kind: 'issue', warehouse_id: wh.id, project_id: SEED_PROJECT_ID },
    p_lines: [{ item_id: item.id, quantity: '5', boq_item_id: (boq.data as { id: string }).id }],
    p_post: true,
  });
  expect(issue.error, `issue: ${issue.error?.message ?? ''}`).toBeNull();

  await page.setViewportSize({ width: 1024, height: 900 });
  await signIn(page, 'admin@acme.test');
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    // Scope the ledger to the seeded item so the measure reads exactly these movements.
    await page.goto(`/stock/ledger?item=${item.id}`);
    const issueRow = page.getByRole('row').filter({ has: page.getByTestId('stock-ledger-boq-code').getByText(longCode, { exact: true }) });
    await expect(issueRow).toHaveCount(1, { timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    await waitForFonts(page);

    for (const [testId, code] of [['stock-ledger-warehouse-code', wh.code], ['stock-ledger-boq-code', longCode]] as const) {
      const cell = issueRow.getByTestId(testId);
      await expect(cell).toBeVisible();
      await expect(cell).toHaveText(code);
      await expect(cell).toHaveAttribute('title', code);
      // The table settles its column widths a frame after it paints, so read until the measure holds.
      await expect.poll(() => cell.evaluate((e) => {
        const box = e.getBoundingClientRect();
        const next = (e.closest('td') as HTMLElement).nextElementSibling as HTMLElement;
        const style = getComputedStyle(e);
        const range = document.createRange();
        range.selectNodeContents(e);
        return {
          oneLine: new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size === 1,
          cutWithEllipsis: e.scrollWidth > e.clientWidth + 1 && style.textOverflow === 'ellipsis' && style.overflowX === 'hidden',
          gapBeforeNextColumn: next.getBoundingClientRect().left - box.right >= 8,
        };
      }), { message: `${testId} @${width}` }).toEqual({ oneLine: true, cutWithEllipsis: true, gapBeforeNextColumn: true });
    }
  }
});
