// @e2e-isolation: self-isolated — creates its own Procurement Manager, project and purchases, and removes them afterwards.
import { test, expect, type Page } from '@playwright/test';
import { decisionOutcome, waitForFonts } from './helpers';
import { cleanupAll, need, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';

/**
 * #2058 — a Procurement Manager works the approvals queue: the most urgent group comes first, the preview says who asked and
 * how long it waits, Approve takes a note beside its button and Return takes a reason. The record then tells the same story.
 * Goal oracle: the note and the reason are stored with their purchases.
 */
const REQUESTER = '00000000-0000-0000-0000-0000000000a4';
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();

test.setTimeout(180_000);

/** Three purchases, one per group: waiting 5 days, 2 days and under 1 day. */
async function withQueue(name: string, run: (ctx: { run: string; titles: string[]; ids: string[]; db: ReturnType<typeof serviceClient>; open: (page: Page) => Promise<void> }) => Promise<void>) {
  const db = serviceClient(name);
  const tag = runId('q2058');
  const buyer = await roleJobUser(db, 'procurement_manager', `${tag}-pcm`);
  const titles = ['rebar', 'cement', 'paint'].map((item) => `${tag} ${item}`);
  const ids: string[] = [];
  let project: string | undefined;
  try {
    project = need('project', await db.from('projects').insert(managedProject(buyer.id, {
      org_id: ORG_ID, name: `${tag} project`, status: 'Ongoing Project', currency: 'USD',
    })).select('id').single()).id as string;
    for (const [i, title] of titles.entries()) {
      ids.push(need('purchase', await db.from('procurements').insert({
        org_id: ORG_ID, project_id: project, title, requested_by_id: REQUESTER, status: 'Requested',
        currency: 'USD', total_value: 100 + i, created_at: daysAgo([5, 2, 0][i]),
      }).select('id').single()).id as string);
    }
    await run({ run: tag, titles, ids, db, open: async (page) => {
      await buyer.signIn(page);
      await page.goto(`/approvals?scope=procurement&q=${encodeURIComponent(tag)}`);
      await expect(page.getByTestId('approvals-queue-list')).toBeVisible({ timeout: 20_000 });
    } });
  } finally {
    await cleanupAll(db, [
      ...['purchase_orders', 'purchase_requests', 'procurement_status_events'].map((table): [string, string, string[]] => [table, 'procurement_id', ids]),
      ['notifications', 'metadata->entity->>id', ids],
      ['procurements', 'id', ids], ['projects', 'id', project ? [project] : []],
    ]);
    await buyer.cleanup();
  }
}

test('#2058 a Procurement Manager approves with a note and returns with a reason, with the chain in view', async ({ page }) => {
  await withQueue('#2058 queue', async ({ titles, ids, db, open }) => {
    await open(page);
    const list = page.getByTestId('approvals-queue-list');
    const row = (title: string) => list.locator('button[data-queue-key]').filter({ hasText: title });
    await expect(list.getByTestId('queue-group-line')).toHaveText([/^Overdue.*Waited 3 days or more.*1 overdue/, /^Today.*Waited 1 or 2 days/, /^Later.*Waited under 1 day/]);
    await expect(row(titles[0]).getByTestId('queue-row-age')).toHaveText('5 days');
    await expect(row(titles[2]).getByTestId('queue-row-age')).toHaveText('Under 1 day');

    await row(titles[0]).click();
    const pane = page.getByTestId('approvals-preview-region');
    const chain = pane.getByRole('region', { name: 'Approval chain' });
    await expect(chain.getByRole('listitem')).toHaveCount(2);
    await expect(chain).toContainText('Waiting 5 days');

    // Escape keeps nothing and gives the focus back to the button.
    const bar = page.getByTestId('decision-bar');
    const approve = bar.getByRole('button', { name: 'Approve', exact: true });
    await approve.click();
    const box = page.getByRole('dialog', { name: `Approve ${titles[0]}?` });
    await box.getByRole('textbox', { name: 'Note (optional)' }).fill('Thrown away');
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(approve).toBeFocused();
    await approve.click();
    await expect(box.getByRole('textbox')).toHaveValue('');
    await box.getByRole('textbox').fill('Within the plan.');
    await box.getByRole('button', { name: 'Approve', exact: true }).click();
    const line = decisionOutcome(page, titles[0]);
    await expect(line).toContainText(titles[1], { timeout: 15_000 });

    await expect(line.getByRole('button', { name: /^Open next/ })).toBeFocused();
    await line.getByRole('button', { name: /^Open next/ }).click();
    await bar.getByRole('button', { name: 'Return', exact: true }).click();
    const back = page.getByRole('dialog', { name: `Return ${titles[1]}` });
    await expect(back.getByRole('button', { name: 'Return', exact: true })).toBeDisabled();
    await back.getByRole('textbox').fill('Split it in two.');
    await back.getByRole('button', { name: 'Return', exact: true }).click();
    await expect(decisionOutcome(page, titles[1])).toBeVisible({ timeout: 15_000 });

    const saved = need('purchases', await db.from('procurements').select('id,status,approval_notes,rejection_notes').in('id', ids)) as Array<{ id: string } & Record<string, unknown>>;
    expect(saved.find((purchase) => purchase.id === ids[0])).toMatchObject({ status: 'Approved', approval_notes: 'Within the plan.' });
    expect(saved.find((purchase) => purchase.id === ids[1])).toMatchObject({ status: 'Rejected', rejection_notes: 'Split it in two.' });
    expect(saved.find((purchase) => purchase.id === ids[2])).toMatchObject({ status: 'Requested' });

    // The records tell the same story.
    await page.goto(`/procurement/${ids[0]}`);
    const done = page.getByRole('region', { name: 'Approval chain' });
    await expect(done).toContainText('Approved by 1 person', { timeout: 20_000 });
    await expect(done).toContainText('“Within the plan.”');
    await page.goto(`/procurement/${ids[1]}`);
    await expect(page.getByRole('region', { name: 'Approval chain' })).toContainText('“Split it in two.”', { timeout: 20_000 });

    // The same box on the record page.
    await page.goto(`/procurement/${ids[2]}`);
    await page.getByRole('button', { name: 'More procurement actions' }).click();
    await page.getByRole('menuitem', { name: 'Return', exact: true }).click();
    const onRecord = page.getByRole('dialog', { name: `Return ${titles[2]}` });
    await expect(onRecord.getByRole('textbox')).toBeFocused();
    await page.keyboard.press('Escape');
    await page.getByTestId('record-header').getByRole('button', { name: 'Approve', exact: true }).click();
    const last = page.getByRole('dialog', { name: `Approve ${titles[2]}?` });
    await expect(last).toContainText(/requested by/);
    await expect(last.getByRole('textbox', { name: 'Note (optional)' })).toBeVisible();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('#2058 the queue starts with the first group open, and the note box fits above the bar', async ({ page }) => {
    await withQueue('#2058 phone', async ({ titles, open }) => {
      await open(page);
      const list = page.getByTestId('approvals-queue-list');
      const rows = list.locator('button[data-queue-key]');
      const line = (name: RegExp) => list.getByTestId('queue-group-line').filter({ hasText: name });
      await expect(rows).toHaveCount(1);
      await line(/^Today/).click();
      await expect(rows).toHaveCount(2);
      await waitForFonts(page);
      for (const button of await list.getByTestId('queue-group-line').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);

      await rows.filter({ hasText: titles[0] }).click();
      const pane = page.getByTestId('approvals-preview-region');
      await expect(pane.getByRole('region', { name: 'Approval chain' })).toContainText('Step 2 of 2');
      await pane.getByText('All steps').click();
      await expect(pane.getByRole('region', { name: 'Approval chain' }).getByRole('listitem')).toHaveCount(2);

      const approve = page.getByTestId('decision-bar').getByRole('button', { name: 'Approve', exact: true });
      await approve.click();
      const box = page.getByRole('dialog', { name: `Approve ${titles[0]}?` });
      await expect(box).toBeInViewport({ ratio: 1 });
      await expect.poll(async () => { const b = (await box.boundingBox())!; return [Math.round(b.x), Math.round(b.width)]; }).toEqual([16, 358]);
      expect((await box.boundingBox())!.y).toBeLessThan((await approve.boundingBox())!.y);
      for (const name of ['Cancel', 'Approve']) expect((await box.getByRole('button', { name, exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
});
