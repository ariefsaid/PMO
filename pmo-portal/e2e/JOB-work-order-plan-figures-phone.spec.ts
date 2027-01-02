// @e2e-isolation: self-isolated — owns an organisation, its Project Control Manager, work order, revenue plan and performance switch.
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { ORG_TIMEZONE, orgToday } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { waitForFonts } from './helpers';
import { openWorkOrderArea } from './support/workOrderArea';
import { cardFigure } from '../src/lib/format';

test.setTimeout(150_000);

const AMOUNT = 97_271_964_000;
const FIGURES = ['revenueToDate', 'revenueTotal', 'scheduled', 'targetToDate', 'targetMonth'];

test('on a phone the Project Control Manager reads every large plan figure whole, and its exact amount', async ({ page }) => {
  const db = serviceClient('plan figures on a phone');
  const orgId = crypto.randomUUID();
  const run = runId('plan-phone');
  let actor: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    const today = orgToday();
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, default_currency: 'IDR', default_timezone: ORG_TIMEZONE, built_in_roles_enabled: true, performance_indices_enabled: true }));
    ok('revenue plan enabled', await db.from('org_revenue_plan_settings').update({ enabled: true }).eq('org_id', orgId));
    actor = await createJobRoleUser(db, orgId, 'project_control_manager');
    const project = need('project', await db.from('projects').insert({ org_id: orgId, project_manager_id: actor.id, name: `${run} project`, status: 'Ongoing Project', currency: 'IDR', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single());
    // The work order starts and ends today, so the whole order value is scheduled by now.
    const work = need('work order', await db.from('work_orders').insert({ org_id: orgId, project_id: project.id, title: `${run} work`, status: 'Issued', order_value: AMOUNT, tax_treatment: 'exclusive', tax_amount: 0, currency: 'IDR', start_date: today, end_date: today }).select('id').single());
    ok('plan of the day', await db.from('work_order_revenue_plan').insert({ org_id: orgId, project_id: project.id, work_order_id: work.id, plan_date: today, amount: AMOUNT }));

    await actor.signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/work-orders/${work.id}`);
    await openWorkOrderArea(page, 'cost');
    const strip = page.getByTestId('wo-plan-figures');
    const { value, exactValue } = cardFigure(AMOUNT, 'IDR');
    for (const key of FIGURES) {
      const tile = strip.getByTestId(`wo-plan-figure-${key}`);
      await expect(tile.getByText(value!, { exact: true }), key).toBeVisible({ timeout: 30_000 });
      // The exact amount stays with the short one, for hover, focus, touch and a screen reader.
      await expect(tile, key).toContainText(exactValue!);
    }
    await waitForFonts(page);
    // Every drawn line of text, measured against the inside of its own tile.
    await expect.poll(() => strip.locator('[data-kpi-tile]').evaluateAll((tiles) => tiles.flatMap((tile) => {
      const edge = tile.getBoundingClientRect();
      const walker = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
      const cut: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) if (line.right > edge.right || line.left < edge.left) cut.push(node.textContent);
      }
      return cut;
    })), { message: 'text drawn past the edge of its tile' }).toEqual([]);
  } finally {
    removeJobOrganization(orgId);
    if (actor) await actor.remove();
  }
});
