---
name: restructure
description: Use when redesigning, composing or recomposing a PMO app screen, when the owner asks for a better look or names ReUI as the model, or complains about hierarchy, density or layout.
---

# Restructure

Compose the whole screen around the person's job using library parts and the agreed reference.
Verify the result against the screen rules and [UX evidence requirements](../chief-of-staff/ux-delivery.md).
A calm screen is information-rich: less reading and fewer competing marks, with every useful fact
and action still there.

Use `DESIGN.md` for visual identity and tokens, `docs/ux/screen-rules.md` for required behaviour,
`docs/ui-catalog.md` for the reusable library, and `docs/ux/screen-workflow.md` for the screen-owner
sequence. Before review, run `node scripts/check-field-bindings.mjs --changed <rev>` (`docs/ux/field-bindings.md`):
an `invalid` use is fixed, an `advisory` or `unknown` use goes to the screen owner. This skill's whole-screen composition applies to a redesign; a focused correction to a
known defect can stay focused. A shared visual pattern does not make every route import its code.

## Steps

1. **Job.** Write one line: who arrives, what they need to do, how they know it is done. Quote the
   owner's words beside it. Render the current screen in its busiest useful state and walk the job.
   *Done when* the job line and the points where the walk stalled are written down.
2. **Feature floor.** Before changing anything, list every figure, chart, filter, action, menu,
   drawer and export on the screen with `keep / move / drop`. A moved item names its new home and a
   working link to it. A drop needs the owner's words naming that item; "simplify" is not permission.
   The old screen's behaviour tests are part of the list: name each one that a drop would turn red.
   Keep any proposed removal in place while seeking the owner's decision. Continue the other work.
   *Done when* every item has a home or explicit permission for removal.
3. **Reference, then library.** Open the reference picture for this screen: the owner's own, or the
   one for its screen type in the main checkout's `docs/private/references/` (`reui/index.md` maps
   screen types to the approved pictures; the folders beside it hold older captures). With neither,
   save one with `node scripts/screen-shot.mjs <url> <out.png> 1440x1300`, or ask. A paid ReUI
   block is look-only: copy its look with the free parts. Write the **promise list**: every control
   and region visible in the picture, top to bottom (title band, counts, search, filters, column
   chooser, badges, row actions, rows per page, pager), each marked `build`, `have` or `skip` with
   the reason for a skip. Then list what the screen has today that the picture lacks, each marked
   `kept`, `moved` (name the one control that still reaches it) or `proposed drop`. A proposed drop
   stays on the screen until the owner names it. Check the list before building.
   Save the picture and the list in the main checkout as
   `docs/private/look-proof/<screen>/reference.png` and `promise.md`, and capture `before.png` now.
   Copy the shape of a finished screen: Users (`pages/admin-users/UserDirectory.tsx`) or project
   Tasks (`pages/project-detail/tabs/TasksGrid.tsx`): one card, title band, one toolbar row, grid,
   footer. For each promise, name the library part that gives it
   (`src/components/shadcn`, `src/components/reui`; `scripts/ui-add.sh <part>` adds a missing one).
   *Done when* every promise has a library part or a recorded gap to resolve.
4. **Compose the whole screen once.** Read [references/compose.md](references/compose.md). Decide the
   one question the screen answers, the dominant block that answers it, and one grid; then build it
   in a new file from those library parts, wire the existing data and handlers into it, and delete
   the hand-built parts it replaces. Card-by-card patches do not decide hierarchy, and restyling a
   hand-built part is the standing mistake.
   *Done when* the running screen answers the job, every floor item has its home, and
   `npm run check:ui-library` passes.
5. **Side by side.** Capture the screen with `node scripts/screen-shot.mjs <local url> <out.png>`
   (signed in as a seed user; `--as <email>` for another role) and put it next to the reference.
   Walk the promise list against the capture: every `build` line is on screen, and every `moved` line is reached through its named control. Write each visible difference (row height, spacing, weight, colour, missing control) and
   close it. *Done when* the list is empty or each remaining line has a reason.
6. **Phone and states.** Compose 390 separately around the phone job: task and evidence first,
   summary figures below. Render 1440 and 390, both themes, both languages, the top role and a
   restricted role, and the empty, loading, error and long-content states.
   *Done when* each of those has been looked at, and any not looked at is named.
7. **Polish and measure.** Read [references/craft.md](references/craft.md), then run
   [references/checks.md](references/checks.md).
   Then run the `impeccable` skill's audit on the finished screen and save its five scores and the
   findings you leave open as `audit.md` beside the pictures. The gallery refuses a screen without it.
   *Done when* each check is clean or its finding is explained.
8. **Verify the result.** Save `after.png` and `after-390.png` beside the reference and run
   `node scripts/screen-gallery.mjs <screen>`. Compare before and after with the live example.
   Can the intended role see the next action, complete the job and still reach every kept feature?
   Fix gaps and retest. Include the private page and local URL in the daily gallery.
   *Done when* the coordinator verifies the rendered result, feature list and current evidence.
   Shared patterns and screens that meet the baseline need no owner sign-off.

## Boundaries
- The look follows the owner's reference; `docs/ux/screen-rules.md` still governs what a screen
  must contain.
- New data, calculations or routes are scope questions for the owner; a screenshot cannot
  authorize business logic.
- Reference images, product names and comparisons stay in `docs/private/`; the repository is public.

## Gotchas
- Run the screen's own tests before you change its frame: they name the headings, buttons and test
  ids the screen must keep.
- A screen built on `ListPage` gets phone layout, export and import, and tab and search wiring from
  it. Until a library-built list template exists, copy the Users screen's card and keep those
  behaviours working; say in your report which hand-built parts remain.
- With few columns, give them fixed widths from the left. Two columns stretched over a full-width
  card leave an empty middle.
- The app scrolls in an inner pane: capture the first viewport and the whole pane.
- A shared screen can fail for one role only; render the restricted role.
- Log any seed rows you create for screenshots and delete exactly those; the local database is shared.

## Look decisions (owner, 7 Dec 2026)
| Decision | What it means on a screen |
|---|---|
| Neutral greys, blue accent | Greys come from the library theme. Links, primary buttons and data marks stay blue. |
| Light grey page behind white cards | The page background is `--surface-canvas`; a list sits in one white card on it. |
| Badges may carry colour | A role or status badge uses the light tinted variants. This replaces the monochrome rule in ADR-0068 for badges only. |
| ReUI is the reference | Free parts are installed; a paid block is copied by eye with the free parts. |

## Lessons
- Keeping the old page blocks fixed produced a reshuffle; recompose blocks.
- The first Users rebuild skipped the promise list and shipped without filters, a column chooser
  and rows per page; the owner found all three in one look at the reference.
- One night, twelve agents replaced what the shared parts are made of and edited no screen. Every
  screen kept its layout and plain screens looked worse. No agent had opened a reference picture.
- Six redesign rounds restyled the hand-built parts and none looked like the reference; the rounds
  that worked started from a library part.
- Stacked quieting rules once produced a plain table with fewer features; information is the floor.
- A better card can still leave an accidental dashboard; compose the whole before polishing parts.
- A full reviewer battery on every small edit spent time without deciding composition.
