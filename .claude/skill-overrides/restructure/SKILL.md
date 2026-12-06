---
name: restructure
description: Use when composing or recomposing a PMO app screen, restructuring its information and actions, or responding to an owner's complaint about hierarchy, density or layout.
---

# Restructure

Compose the whole screen around the person's job, from library parts, toward the owner's reference image, with the owner as judge.
A calm screen is information-rich: less reading and fewer competing marks, with every useful fact
and action still there.

## Steps

1. **Job.** Write one line: who arrives, what they need to do, how they know it is done. Quote the
   owner's words beside it. Render the current screen in its busiest useful state and walk the job.
   *Done when* the job line and the points where the walk stalled are written down.
2. **Feature floor.** Before changing anything, list every figure, chart, filter, action, menu,
   drawer and export on the screen with `keep / move / drop`. A moved item names its new home and a
   working link to it. A drop needs the owner's words naming that item; "simplify" is not permission.
   The old screen's behaviour tests are part of the list: name each one that a drop would turn red.
   Send the list to the owner and stop.
   *Done when* the owner has answered the list. Nothing is built before that.
3. **Reference, then library.** Get the owner's reference image for this screen (ask if there is
   none; images live in the main checkout's `docs/private/`). List what it promises: density, tabs,
   filter bar, badges, row actions, pager. For each, name the library part that gives it
   (`src/components/shadcn`, `src/components/reui`; `scripts/ui-add.sh <part>` adds a missing one).
   *Done when* every promise has a library part, or is named as a gap for the owner.
4. **Compose the whole screen once.** Read [references/compose.md](references/compose.md). Decide the
   one question the screen answers, the dominant block that answers it, and one grid; then build it
   in a new file from those library parts, wire the existing data and handlers into it, and delete
   the hand-built parts it replaces. Card-by-card patches do not decide hierarchy, and restyling a
   hand-built part is the standing mistake.
   *Done when* the running screen answers the job, every floor item has its home, and
   `npm run check:ui-library` passes.
5. **Side by side.** Capture the screen at the reference's size and put the two images next to each
   other. Write each visible difference (row height, spacing, weight, colour, missing control) and
   close it. *Done when* the list is empty or each remaining line has a reason.
6. **Phone and states.** Compose 390 separately around the phone job: task and evidence first,
   summary figures below. Render 1440 and 390, both themes, both languages, the top role and a
   restricted role, and the empty, loading, error and long-content states.
   *Done when* each of those has been looked at, and any not looked at is named.
7. **Polish and measure.** Read [references/craft.md](references/craft.md), then run
   [references/checks.md](references/checks.md).
   *Done when* each check is clean or its finding is explained.
8. **Owner judges.** Show the reference, before and after at actual size with the local URL, claiming only what is
   visible. One review, one fix round; if the shape still fails, return to step 3.
   *Done when* the owner accepts the rendered result and the floor.

## Boundaries
- The look follows the owner's reference; `docs/ux/screen-rules.md` still governs what a screen
  must contain.
- New data, calculations or routes are scope questions for the owner; a screenshot cannot
  authorize business logic.
- Reference images, product names and comparisons stay in `docs/private/`; the repository is public.

## Gotchas
- The app scrolls in an inner pane: capture the first viewport and the whole pane.
- A shared screen can fail for one role only; render the restricted role.
- Log any seed rows you create for screenshots and delete exactly those; the local database is shared.

## Lessons
- Keeping the old page blocks fixed produced a reshuffle; recompose blocks.
- Six redesign rounds restyled the hand-built parts and none looked like the reference; the rounds
  that worked started from a library part.
- Stacked quieting rules once produced a plain table with fewer features; information is the floor.
- A better card can still leave an accidental dashboard; compose the whole before polishing parts.
- A full reviewer battery on every small edit spent time without deciding composition.
