// @e2e-isolation: self-isolated — unique meeting title (Date.now() plus random digits, generated per attempt) + afterEach service-role cleanup of the created task + meeting rows; signs in as the shared engineer seed user but mutates no shared seed row.
/**
 * AC-MTG-060 — Meeting module curated cross-stack journey (#526, ADR-0010: ONE e2e for the
 * module's cross-stack story; everything else lives at unit/pgTAP).
 *
 * The journey, as the user would walk it (BDD authoring rule — the app conforms to the test):
 * an ENGINEER (the whole point of OD-MTG-1 — the role locked out of every master-data surface
 * may minute a meeting) creates a meeting from /meetings, types a minute line, and turns that
 * line into an action item **through the task-create modal (DD-MTG-8: an informed authoring
 * act, never a silent copy — the task name is org-visible, so publishing it is the author's
 * explicit choice)**. GOAL ORACLE: the task exists in the meeting's "Action items" list — which
 * renders ONLY tasks carrying `tasks.meeting_id = <this meeting>` (migration 0206), read back
 * from the server — and survives a full page reload (server truth, not client cache).
 *
 * Then the DD-MTG-5 find story (the spec's designated journey, I5): back on the list, a search
 * for a term that exists ONLY in the minute's notes finds the meeting through the DB-side
 * `notes_search` projection, and the term-less list still shows it, newest-first.
 *
 * Cross-stack surface proven in one pass: meetings insert RLS with NO role list (0205/OD-MTG-1) →
 * author-stamped created_by_id → Engineer task create (0204/DD-TASK-8) with meeting_id + a NULL
 * project (0199/DD-TASK-1 — a project-less action item under a project-less meeting is legal,
 * and the 0206 same-org/same-project trigger admits it) → the /meetings/:id read-back through
 * the attendance∪author select policy → websearch over the trigger-maintained tsvector.
 *
 * ISOLATION NOTE (conventions §2): every row this spec touches is created inside the test with a
 * per-attempt unique suffix — no shared seed row (P001/P002/SP-2401/shared users) is written, so
 * the spec is ordering-independent under workers:4 and safe under retries (a retry generates a
 * fresh suffix and finds no leftover state with its own name). afterEach deletes the task first,
 * then the meeting — the 0206 FK is NO ACTION on purpose (FR-MTG-016), so the meeting cannot be
 * deleted while its action item exists. Cleanup no-ops locally without the service key (the
 * rows are unique-named and the next `db reset` clears them); in CI the helper throws instead of
 * silently skipping (M14 — helpers.requireServiceRoleKey, never a hand-rolled env read).
 */
import { test, expect } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { signIn, requireServiceRoleKey, waitForFonts } from './helpers';

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.setTimeout(120_000);

test.describe('AC-MTG-060: meeting → minute → /action → task linkage → found by notes search', () => {
  let meetingId: string | undefined;

  test.afterEach(async () => {
    if (!meetingId) return;
    const key = requireServiceRoleKey();
    if (!key) return;
    const admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
    // Task first: the meeting FK-blocks (23503) while its action items exist (FR-MTG-016).
    await admin.from('tasks').delete().eq('meeting_id', meetingId);
    await admin.from('meetings').delete().eq('id', meetingId);
    meetingId = undefined;
  });

  test('AC-MTG-060: an Engineer minutes a meeting, publishes an /action task via the modal, and finds the meeting by its notes', async ({
    page,
  }) => {
    // Unique per ATTEMPT (inside the test body), so a retry never collides with attempt 1. Date.now() alone
    // collided when two parallel repeats started in the same millisecond (#3323): six random digits follow it.
    // Digits only, so the notes search below still reads the suffix as one plain term.
    const suffix = `${Date.now()}${randomInt(1_000_000).toString().padStart(6, '0')}`;
    const meetingTitle = `E2E Minute Journey ${suffix}`;
    // "flange" deliberately appears ONLY in the minute body, never in the title — so the search
    // step below proves the NOTES projection, not an accidental title match.
    const minuteLine = `Order flange samples ${suffix}`;
    // The line /action is invoked on: it is REPLACED by the action-item block (the block renders the
    // task's own name, so keeping the line would show the same words twice).
    const actionLine = `Samples follow-up ${suffix}`;
    const taskName = `Chase flange samples ${suffix}`;

    // ── 1. The Engineer signs in and opens Meetings from the rail (OD-MTG-1: the nav exists
    //       for every role, Engineer included). ─────────────────────────────────────────────
    await signIn(page, 'engineer@acme.test');
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Meetings', exact: true }).click();
    await page.waitForURL('**/meetings');

    // ── 2. Create the meeting (no project — the project-less path is the strictest one:
    //       DD-TASK-1 makes the downstream action item project-less too). The list may show
    //       seeded rows or an empty state — use the header CTA explicitly. ─────────────────
    await page
      .getByTestId('list-page-header')
      .getByRole('button', { name: 'New meeting' })
      .click();
    await page.waitForURL('**/meetings/new');
    // The visible label carries the required marker; the textbox's accessible name is Title.
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill(meetingTitle);
    await page.getByRole('button', { name: 'Save meeting', exact: true }).click();

    // Creation lands on the detail route — capture the id for cleanup.
    await page.waitForURL(/\/meetings\/[0-9a-f-]{36}/);
    meetingId = page.url().match(/\/meetings\/([0-9a-f-]{36})/)?.[1];
    await expect(page.getByRole('heading', { name: meetingTitle })).toBeVisible();

    // ── 3. Minute a line. The author sees the editor (attendance-keyed read, author-keyed
    //       write — 0205); a fresh meeting starts with no lines. ──────────────────────────
    //       #805: the minutes are a BlockNote editor — the author just types into it.
    // Scope to the detail page's editor: the create page's editor stays on screen while the detail route loads.
    const editor = page.getByTestId('minutes-editor').getByTestId('minutes-blocknote').locator('.bn-editor');
    await editor.click();
    // Type only once the editor holds focus — keys sent before BlockNote mounts are lost.
    await expect(editor).toBeFocused();
    await page.keyboard.type(minuteLine);
    await expect(editor).toContainText(minuteLine);
    await page.keyboard.press('Enter');
    await page.keyboard.type(actionLine);
    const save = page.getByTestId('minutes-save');
    await expect(save).toBeEnabled();
    await save.click();
    // The save round-trips: the button re-disables only when the saved copy equals the editor.
    await expect(save).toBeDisabled();

    // ── 4. /action — DD-MTG-8: the STANDARD task-create modal opens, prefilled from the line
    //       and fully editable. The author edits the name before publishing (the informed act:
    //       what they submit — and only that — reaches the org-visible tasks system). ───────
    //       #805: invoked as the slash command at the end of the line; the line's text prefills
    //       and, once the task exists, the line is replaced by the action-item block.
    // Save took focus, so the author clicks back to the end of the action line first.
    // Clicking the block's far right puts the caret at the end of the line on every platform.
    // Read the signed-in name from the banner BEFORE the modal opens: an open dialog makes the
    // shell behind it inert, so the banner cannot be queried while the modal is up (release trace).
    const currentUserName = (await page.getByRole('button', { name: 'Account menu' })
      .locator('span.block.max-w-full').innerText()).trim();
    const actionBlock = editor.locator('.bn-block-content', { hasText: actionLine });
    await waitForFonts(page);
    const box = await actionBlock.boundingBox();
    await actionBlock.click({ position: { x: box!.width - 4, y: box!.height / 2 } });
    await page.keyboard.type(' /action');
    await page.getByRole('option', { name: /Action item/ }).first().click();
    const actionModal = page.getByRole('dialog');
    await expect(actionModal).toBeVisible();
    const nameBox = actionModal.getByRole('textbox', { name: 'Task name' });
    await expect(nameBox).toHaveValue(actionLine); // prefilled from the minute line
    await nameBox.fill(taskName); // …and consciously edited before publishing
    const ownerPicker = actionModal.getByRole('combobox', { name: /^Owner$/ });
    await ownerPicker.click();
    await expect(page.getByTestId('combo-loading')).toHaveCount(0, { timeout: 30_000 });
    // The BlockNote slash menu also has a listbox in the DOM after the modal opens; scope to
    // the task-owner picker so selecting a person cannot accidentally target the editor menu.
    const ownerOptions = page.getByRole('listbox', { name: 'persons' });
    const ownerOption = ownerOptions.getByRole('option', {
      name: new RegExp(`^${escapeRegExp(currentUserName)}(?:\\s|$)`),
    });
    await expect(ownerOption).toBeVisible({ timeout: 30_000 });
    await ownerOption.click();
    await expect(ownerPicker).toContainText(currentUserName);
    await actionModal.getByLabel('Due date').fill('2099-12-31');
    await actionModal.getByRole('button', { name: 'Create task' }).click();

    // ── 5. GOAL: the task exists in the meeting's Action items list. This list renders only
    //       tasks whose meeting_id is THIS meeting (0206) read back from the server — the
    //       linkage oracle, not a DOM detail. It carries the EDITED name, never the raw line.
    await page.getByRole('tab', { name: /^Action items(?:\s+\d+)?$/ }).click();
    const actionItems = page.getByRole('tabpanel', { name: /^Action items/ }).getByRole('table');
    await expect(actionItems.getByText(taskName)).toBeVisible({ timeout: 15_000 });
    await expect(actionItems).toContainText(currentUserName);
    await expect(actionItems).toContainText('Due date');
    //       …and the minutes carry an actionItem block that renders the LIVE task (id-only, DD-MTG-2).
    await page.getByRole('tab', { name: /^Minutes(?:\s+\d+)?$/ }).click();
    await expect(page.getByTestId('minutes-blocknote').getByTestId('action-item').getByText(taskName)).toBeVisible();
    //       The block REPLACED the line — the same words are not shown twice (the other minute stays).
    await expect(page.getByTestId('minutes-blocknote')).not.toContainText(actionLine);
    await expect(page.getByTestId('minutes-blocknote')).toContainText(minuteLine);
    // Persist it.
    await save.click();
    await expect(save).toBeDisabled();

    // ── 6. And it is server truth, not optimistic client cache: a full reload re-reads the
    //       meeting, the minute line, and the linked task through RLS from a cold cache. ────
    await page.reload();
    await expect(page.getByRole('heading', { name: meetingTitle })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('minutes-blocknote')).toContainText(minuteLine); // the persisted minute
    await expect(page.getByTestId('minutes-blocknote').getByTestId('action-item').getByText(taskName)).toBeVisible();
    await page.getByRole('tab', { name: /^Action items(?:\s+\d+)?$/ }).click();
    await expect(page.getByRole('tabpanel', { name: /^Action items/ }).getByRole('table').getByText(taskName)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('tabpanel', { name: /^Action items/ }).getByRole('table')).toContainText(currentUserName);

    // ── 7. The same persisted task appears in the assignee's focused personal queue.
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'My Tasks', exact: true }).click();
    await page.waitForURL('**/my-tasks');
    await page.getByRole('searchbox', { name: 'Search your tasks' }).fill(taskName);
    await expect(page.getByRole('link', { name: taskName })).toBeVisible({ timeout: 15_000 });

    // ── 8. The DD-MTG-5 find story (I5): back on the list, search a term that lives ONLY in
    //       the minute's NOTES ("flange" — the title never contains it), so the hit can only
    //       come from the DB-side notes_search projection. ─────────────────────────────────
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Meetings', exact: true }).click();
    await page.waitForURL('**/meetings');
    await page.getByLabel('Search meetings').fill(`flange ${suffix}`);
    await expect(page.getByRole('table').getByText(meetingTitle)).toBeVisible({
      timeout: 15_000,
    });

    // ── 8. …and the term-less list still shows it, newest-first (FR-MTG-028/035): this
    //       meeting was created moments ago, so it outranks every seeded row. ──────────────
    await page.getByLabel('Search meetings').fill('');
    //    Parallel specs also create meetings, so "first row" is not ours alone: assert the claim itself,
    //    that this fresh meeting sorts above the seeded (older) one.
    const rows = page.getByRole('table').locator('tbody tr');
    await expect(rows.filter({ hasText: meetingTitle })).toHaveCount(1, { timeout: 15_000 });
    const titles = await rows.allInnerTexts();
    const own = titles.findIndex((t) => t.includes(meetingTitle));
    const seeded = titles.findIndex((t) => t.includes('Meridian PV — weekly site coordination'));
    expect(seeded === -1 || own < seeded).toBe(true);
  });
});
