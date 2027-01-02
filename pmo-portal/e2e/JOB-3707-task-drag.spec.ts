// @e2e-isolation: self-isolated — service-role inserts its own project and tasks and deletes them; no shared seed row is touched.
import { managedProject } from './support/managedProject';
import { PM_ID } from './support/jobFixtures';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { signIn, requireServiceRoleKey, waitForFonts } from './helpers';

// JOB-3707 (#3707): a project manager drags a task to its place in the List and on the Board.
// The saved order is the same in both views after a reload. A touch long press does the same on a phone
// and the page does not scroll.

const ORG_ID = '00000000-0000-0000-0000-000000000001';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const svcKey = requireServiceRoleKey();
if (!svcKey) throw new Error('JOB-3707: SUPABASE_SERVICE_ROLE_KEY is required for this owning journey - it must not silently skip.');
const admin = createClient(SUPABASE_URL, svcKey, { auth: { persistSession: false } });

let PROJECT_ID: string;
let TAG: string;
const ids: string[] = [];
/** Four tasks of one place, due on consecutive days. A and D belong to the project manager. */
const nameOf = (letter: string) => `${TAG} ${letter}`;

// All four cards of a column fit on screen, so the last one can be grabbed without scrolling.
test.use({ viewport: { width: 1440, height: 1100 } });

test.beforeEach(async () => {
  PROJECT_ID = crypto.randomUUID();
  TAG = `JOB3707-${crypto.randomUUID().slice(0, 6)}`;
  ids.length = 0;
  const { error: projectError } = await admin.from('projects').insert(managedProject(PM_ID, {
    id: PROJECT_ID, org_id: ORG_ID, name: `Drag ${TAG}`, status: 'Ongoing Project',
    currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
  }));
  if (projectError) throw new Error(`JOB-3707 seed project failed: ${projectError.message}`);
  for (const [i, letter] of ['A', 'B', 'C', 'D'].entries()) {
    const id = crypto.randomUUID();
    ids.push(id);
    // Due dates far ahead, so no task turns overdue while this journey stays in use.
    const { error } = await admin.from('tasks').insert({
      id, org_id: ORG_ID, project_id: PROJECT_ID, name: nameOf(letter), status: 'To Do',
      end_date: `2031-03-0${i + 1}`, assignee_id: letter === 'A' || letter === 'D' ? PM_ID : null,
    });
    if (error) throw new Error(`JOB-3707 seed task failed: ${error.message}`);
  }
});

test.afterEach(async () => {
  for (const id of ids) await admin.from('record_changes').delete().eq('entity_id', id);
  await admin.from('tasks').delete().eq('project_id', PROJECT_ID);
  await admin.from('record_changes').delete().eq('entity_id', PROJECT_ID);
  await admin.from('projects').delete().eq('id', PROJECT_ID);
});

const openTasks = async (page: Page, view: 'list' | 'board', scope: 'all' | 'mine' = 'all') => {
  await signIn(page, 'pm@acme.test');
  await page.goto(`/projects/${PROJECT_ID}/tasks`);
  // The list is the default view. A phone has no tab strip, so the address is the way in.
  if (view === 'board') await page.getByRole('button', { name: /^board$/i }).click();
  if (scope === 'mine') await page.getByRole('button', { name: /^mine$/i }).click();
  await waitForFonts(page);
};
const listNames = async (page: Page) =>
  (await page.getByRole('table', { name: 'Project tasks' }).getByRole('button', { name: new RegExp(`^Open task ${TAG}`) }).allTextContents()).map((x) => x.replace(`${TAG} `, ''));
const boardNames = async (page: Page) =>
  (await page.getByTestId('task-col-To Do').getByRole('button', { name: new RegExp(`^Open task ${TAG}`) }).allTextContents()).map((x) => x.replace(`${TAG} `, ''));
const listRow = (page: Page, letter: string) => page.getByRole('table', { name: 'Project tasks' }).getByRole('row').filter({ hasText: nameOf(letter) });
const boardCard = (page: Page, letter: string) => page.getByTestId('task-col-To Do').getByRole('button', { name: `Open task ${nameOf(letter)}`, exact: true });

/** A real pointer drag: grab `from`, hold it over the top half of `over`, release. The top half means "before". */
async function dragBefore(page: Page, from: Locator, over: Locator) {
  const a = await from.boundingBox();
  const b = await over.boundingBox();
  if (!a || !b) throw new Error('dragBefore: not visible');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + 4, { steps: 15 });
  await expect(page.getByTestId('drop-line')).toBeVisible();
  await page.mouse.up();
}

test('JOB-3707 REQ-01, REQ-03: the third task dragged to the top of the List stays first after a reload, on the Board too', async ({ page }) => {
  await openTasks(page, 'list');
  await expect.poll(() => listNames(page)).toEqual(['A', 'B', 'C', 'D']);
  await dragBefore(page, listRow(page, 'C').getByTestId('task-drag-grip'), listRow(page, 'A'));
  await expect.poll(() => listNames(page)).toEqual(['C', 'A', 'B', 'D']);
  await page.reload();
  await expect.poll(() => listNames(page)).toEqual(['C', 'A', 'B', 'D']);
  await page.getByRole('button', { name: /^board$/i }).click();
  await expect.poll(() => boardNames(page)).toEqual(['C', 'A', 'B', 'D']);
});

test('JOB-3707: a task dropped after a parent with an open subtask shows the line below the subtask and lands there', async ({ page }) => {
  // The button also names the level, for screen readers.
  const SUB = 'Subtask, level 1. A-sub';
  const id = crypto.randomUUID();
  ids.push(id);
  const { error } = await admin.from('tasks').insert({
    id, org_id: ORG_ID, project_id: PROJECT_ID, name: nameOf('A-sub'), status: 'To Do', end_date: '2031-03-01', parent_task_id: ids[0],
  });
  if (error) throw new Error(`JOB-3707 seed subtask failed: ${error.message}`);
  await openTasks(page, 'list');
  await expect.poll(() => listNames(page)).toEqual(['A', SUB, 'B', 'C', 'D']);
  const grip = await listRow(page, 'D').getByTestId('task-drag-grip').boundingBox();
  const parent = await page.locator(`tr[data-row-id="${ids[0]}"]`).boundingBox();
  const sub = await page.locator(`tr[data-row-id="${id}"]`).boundingBox();
  if (!grip || !parent || !sub) throw new Error('JOB-3707: rows not visible');
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 12, grip.y + grip.height / 2, { steps: 3 });
  await page.mouse.move(parent.x + parent.width / 2, parent.y + parent.height - 4, { steps: 15 });
  const line = await page.getByTestId('drop-line').boundingBox();
  expect(Math.abs(line!.y - (sub.y + sub.height))).toBeLessThan(6);
  await page.mouse.up();
  await expect.poll(() => listNames(page)).toEqual(['A', SUB, 'D', 'B', 'C']);
  await page.reload();
  await expect.poll(() => listNames(page)).toEqual(['A', SUB, 'D', 'B', 'C']);
});

test('JOB-3707 REQ-02, REQ-03: the last To Do card dragged to the top of its column stays first after a reload, before those tasks in the List', async ({ page }) => {
  await openTasks(page, 'board');
  await expect.poll(() => boardNames(page)).toEqual(['A', 'B', 'C', 'D']);
  await dragBefore(page, boardCard(page, 'D'), boardCard(page, 'A'));
  await expect.poll(() => boardNames(page)).toEqual(['D', 'A', 'B', 'C']);
  await page.reload();
  await expect.poll(() => boardNames(page)).toEqual(['D', 'A', 'B', 'C']);
  await page.getByRole('button', { name: /^list$/i }).click();
  await expect.poll(() => listNames(page)).toEqual(['D', 'A', 'B', 'C']);
});

test('JOB-3707 REQ-02, REQ-04: two cards dropped one after the other in the empty space below the last card both stay last', async ({ page }) => {
  await openTasks(page, 'board');
  await expect.poll(() => boardNames(page)).toEqual(['A', 'B', 'C', 'D']);
  const dropBelow = async (letter: string, last: string) => {
    const a = await boardCard(page, letter).boundingBox();
    const b = await page.locator('[data-drop-id]').filter({ hasText: nameOf(last) }).boundingBox();
    if (!a || !b) throw new Error('dropBelow: not visible');
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2, { steps: 3 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height + 4, { steps: 15 });
    await expect(page.getByTestId('drop-line')).toBeVisible();
    await page.mouse.up();
  };
  await dropBelow('A', 'D');
  await expect.poll(() => boardNames(page)).toEqual(['B', 'C', 'D', 'A']);
  await expect(page.getByTestId('task-col-To Do').locator('[aria-busy]')).toHaveCount(0);
  await dropBelow('B', 'A');
  await expect.poll(() => boardNames(page)).toEqual(['C', 'D', 'A', 'B']);
  await page.reload();
  await expect.poll(() => boardNames(page)).toEqual(['C', 'D', 'A', 'B']);
});

test('JOB-3707 REQ-05, REQ-14: with the list filtered to the manager, the newest task dragged to the top is first in the List and the Board after a reload', async ({ page }) => {
  await openTasks(page, 'list', 'mine');
  await expect.poll(() => listNames(page)).toEqual(['A', 'D']);
  await dragBefore(page, listRow(page, 'D').getByTestId('task-drag-grip'), listRow(page, 'A'));
  await expect.poll(() => listNames(page)).toEqual(['D', 'A']);
  await page.reload();
  await page.getByRole('button', { name: /^all$/i }).click();
  // The hidden tasks keep their order: B before C.
  await expect.poll(() => listNames(page)).toEqual(['D', 'A', 'B', 'C']);
  await page.getByRole('button', { name: /^board$/i }).click();
  await expect.poll(() => boardNames(page)).toEqual(['D', 'A', 'B', 'C']);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('JOB-3707 REQ-13: a long press and drag on a row reorders it and the page does not scroll', async ({ page }) => {
    await openTasks(page, 'list');
    await expect.poll(() => listNames(page)).toEqual(['A', 'B', 'C', 'D']);
    // The health pill in the page header arrives last and can move the rows: wait for it before measuring.
    await expect(page.getByTestId('project-health-pending')).toHaveCount(0);
    // The list starts below the fold on a phone: bring rows A to C on the screen first.
    await listRow(page, 'B').evaluate((row) => row.scrollIntoView({ block: 'center' }));
    const from = await listRow(page, 'C').boundingBox();
    const over = await listRow(page, 'A').boundingBox();
    if (!from || !over) throw new Error('JOB-3707: rows not visible');
    const x = from.x + 120;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const scrolled = () => page.evaluate(() => [window.scrollY, document.querySelector('main')?.scrollTop ?? 0]);
    const scrollBefore = await scrolled();
    await touch('touchStart', from.y + from.height / 2);
    await page.waitForTimeout(400); // the 250 ms press that lifts the row
    for (let step = 1; step <= 12; step++) await touch('touchMove', from.y + from.height / 2 + ((over.y + 4 - (from.y + from.height / 2)) * step) / 12);
    await expect(page.getByTestId('drop-line')).toBeVisible();
    await touch('touchEnd', 0);
    expect(await scrolled()).toEqual(scrollBefore);
    await expect.poll(() => listNames(page)).toEqual(['C', 'A', 'B', 'D']);
  });
});
