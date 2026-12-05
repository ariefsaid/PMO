// @e2e-isolation: self-isolated — creates its own work order, item, site location and DRAFT request per run (stock and request history are append-only, so none is deleted); it sets no org-wide state, so it cannot race the journeys that configure the request chain.
/** #3403 — goal: on a phone, a tap in the middle of a material-request card opens the request — the
 *  work-order number link is a bounded line at the card's foot, off the centre, and still opens the
 *  work order when tapped itself. */
import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { signIn, waitForFonts } from './helpers';
import { SEED_PROJECT_ID, makeItem, runSuffix, userClient } from './support/stockFixture';
import { inDays } from './support/jobJourney';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test.setTimeout(180_000);

/** An issued work order on the seed project, a DRAFT request against it by the engineer (no approval chain, so no org-wide state), findable by its unique work-order number. */
async function fixture() {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const orgId = (await admin.from('projects').select('org_id').eq('id', SEED_PROJECT_ID).single()).data?.org_id as string;
  const item = await makeItem(admin, sfx, 'M');
  // The app's own path: insert the client-writable columns (a Draft), then issue through transition_work_order,
  // which mints wo_number and stamps issued_at.
  const draft = await admin.from('work_orders').insert({
    org_id: orgId, project_id: SEED_PROJECT_ID, title: `E2E 3403 ${sfx}`, order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0,
  }).select('id').single();
  if (draft.error) throw new Error('work order: ' + draft.error.message);
  let issue = await admin.rpc('transition_work_order', { p_id: draft.data.id, p_to: 'Issued' });
  if (issue.error && /acknowledg/i.test(issue.error.message)) issue = await admin.rpc('transition_work_order', { p_id: draft.data.id, p_to: 'Issued', p_over_commit_ack: true });
  if (issue.error) throw new Error('work order issue: ' + issue.error.message);
  const wo = await admin.from('work_orders').select('id, title, wo_number').eq('id', draft.data.id).single();
  if (wo.error) throw new Error('work order: ' + wo.error.message);
  // A delivery location of the project's own, so the request always names one.
  const site = await admin.from('stock_warehouses').insert({ code: `E2E-34${sfx}`, name: `E2E 3403 site ${sfx}`, kind: 'site', project_id: SEED_PROJECT_ID }).select('id').single();
  if (site.error) throw new Error('site warehouse: ' + site.error.message);
  const engineer = await userClient('engineer@acme.test');
  const saved = await engineer.rpc('mrq_save_draft', {
    p_request_id: null,
    p_header: { work_order_id: wo.data.id, needed_by: inDays(3), to_warehouse_id: site.data.id, note: null },
    p_lines: [{ item_id: item.id, quantity: '2', over_plan_reason: null }], p_client_request_id: randomUUID(),
  });
  if (saved.error) throw new Error('draft: ' + saved.error.message);
  return { wo: wo.data as { id: string; wo_number: string }, requestId: saved.data as string };
}

/** The element a tap at (x, y) would land on, and whether it sits inside a card and on a control. */
async function hitTest(page: Page, x: number, y: number) {
  return page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px, py);
    if (!el) return null;
    return {
      tag: el.tagName,
      text: (el.textContent || '').slice(0, 60),
      inCard: Boolean(el.closest('[data-record-row]')),
      onControl: Boolean(el.closest('a, button, input, select, textarea, label')),
    };
  }, [x, y]);
}

test('#3403 on a phone a tap at the card centre opens the request, and the work-order link is a bounded foot line', async ({ page }) => {
  const { wo, requestId } = await fixture();

  // The requester opens the list on their phone, filtered to their own request's work order.
  await signIn(page, 'engineer@acme.test');
  await page.goto(`/material-requests?view=all&q=${wo.wo_number}`);
  const card = page.locator('[data-record-row]').filter({ hasText: wo.wo_number }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });

  // The card's exact centre is plain field area — not the link, not any control.
  await card.scrollIntoViewIfNeeded();
  await waitForFonts(page);
  const box = await card.boundingBox();
  if (!box) throw new Error('card has no bounding box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const hit = await hitTest(page, cx, cy);
  expect(hit, `the card centre at (${cx}, ${cy}) hit nothing`).not.toBeNull();
  expect(hit!.inCard, `the card centre landed outside the card: ${JSON.stringify(hit)}`).toBe(true);
  expect(hit!.onControl, `a control still sits on the card centre: ${JSON.stringify(hit)}`).toBe(false);

  // A tap there opens the REQUEST.
  await page.mouse.click(cx, cy);
  await expect(page).toHaveURL(new RegExp(`/material-requests/${requestId}$`), { timeout: 20_000 });

  // Back to the list: the work-order link is its own bounded line at the card's foot,
  // and tapping THAT still opens the work order.
  await page.goto(`/material-requests?view=all&q=${wo.wo_number}`);
  const card2 = page.locator('[data-record-row]').filter({ hasText: wo.wo_number }).first();
  await expect(card2).toBeVisible({ timeout: 20_000 });
  const foot = card2.locator('[data-card-foot="workOrder"]');
  await expect(foot).toBeVisible();
  await waitForFonts(page);
  const link = foot.getByRole('link', { name: wo.wo_number });
  await expect(link).toBeVisible();
  const linkBox = await link.boundingBox();
  if (!linkBox) throw new Error('link has no bounding box');
  const coversCentre = cx >= linkBox.x && cx <= linkBox.x + linkBox.width && cy >= linkBox.y && cy <= linkBox.y + linkBox.height;
  expect(coversCentre, 'the work-order link must not sit on the card centre').toBe(false);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/work-orders/${wo.id}$`), { timeout: 20_000 });
});
