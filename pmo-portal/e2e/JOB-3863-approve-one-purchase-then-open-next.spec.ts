// @e2e-isolation: self-isolated — creates its own Procurement Manager, project and purchases, and removes them afterwards.
import { test, expect } from '@playwright/test';
import { decisionOutcome } from './helpers';
import { cleanupAll, need, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';

/**
 * #3863 — a Procurement Manager approves one purchase. The approved row leaves the list, nothing is selected and no
 * Approve button is on screen until they press "Open next".
 * Goal oracle: only the first purchase is approved in the database, and the next one opens on the deliberate press.
 */
const REQUESTER = '00000000-0000-0000-0000-0000000000a4';
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const APPROVE = /^(approve|setujui)$/i;

test.setTimeout(180_000);

test('#3863 a Procurement Manager approves one purchase and opens the next one deliberately', async ({ page }) => {
  const db = serviceClient('#3863 approve then open next');
  const run = runId('q3863');
  const buyer = await roleJobUser(db, 'procurement_manager', `${run}-pcm`);
  const titles = [1, 2, 3].map((n) => `${run} purchase ${n}`);
  let project: string | undefined;
  const ids: string[] = [];
  try {
    project = need('project', await db.from('projects').insert(managedProject(buyer.id, {
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    })).select('id').single()).id as string;
    for (const [i, title] of titles.entries()) {
      ids.push(need('purchase', await db.from('procurements').insert({
        org_id: ORG_ID, project_id: project, title, requested_by_id: REQUESTER, status: 'Requested',
        currency: 'USD', total_value: 100 + i, created_at: daysAgo(10 - i),
      }).select('id').single()).id as string);
    }

    await buyer.signIn(page);
    await page.goto(`/approvals?scope=procurement&q=${encodeURIComponent(run)}`);
    const rows = page.getByTestId('approvals-queue-list').locator('button[data-queue-key]');
    const row = (title: string) => rows.filter({ hasText: title });
    const pane = page.getByTestId('approvals-preview-region');
    const bar = page.getByTestId('decision-bar');
    await expect(rows).toHaveCount(3, { timeout: 20_000 });
    await row(titles[0]).click();
    await expect(pane.getByRole('heading', { name: titles[0] })).toBeVisible();

    await bar.getByRole('button', { name: APPROVE }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(titles[0]);
    await dialog.getByRole('button', { name: APPROVE }).click();

    // The line names what was decided and what is next. Nothing is open and nothing can be approved by a second press.
    const line = decisionOutcome(page, titles[0]);
    await expect(line).toContainText(titles[1], { timeout: 15_000 });
    const openNext = line.getByRole('button', { name: /^(open next|buka berikutnya)/i });
    await expect(openNext).toBeFocused();
    await expect(row(titles[0])).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await expect(rows.and(page.locator('[aria-pressed="true"]'))).toHaveCount(0);
    await expect(page.getByRole('button', { name: APPROVE })).toHaveCount(0);

    await openNext.click();
    await expect(row(titles[1])).toHaveAttribute('aria-pressed', 'true');
    await expect(pane.getByRole('heading', { name: titles[1] })).toBeVisible();
    await expect(bar.getByRole('button', { name: APPROVE })).toBeVisible();

    const saved = need('purchases', await db.from('procurements').select('id,status').in('id', ids)) as { id: string; status: string }[];
    expect(ids.map((id) => saved.find((purchase) => purchase.id === id)?.status)).toEqual(['Approved', 'Requested', 'Requested']);
  } finally {
    await cleanupAll(db, [
      ...['purchase_orders', 'purchase_requests', 'procurement_status_events'].map((table): [string, string, string[]] => [table, 'procurement_id', ids]),
      ['notifications', 'metadata->entity->>id', ids],
      ['procurements', 'id', ids], ['projects', 'id', project ? [project] : []],
    ]);
    await buyer.cleanup();
  }
});
