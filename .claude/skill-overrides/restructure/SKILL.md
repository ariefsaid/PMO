---
name: restructure
description: Use when composing or recomposing a PMO app screen, restructuring its information and actions, or responding to an owner's complaint about hierarchy, density or layout.
---

# Restructure

Compose the whole screen around the person's job, inside PMO's tokens, with the owner as judge.
A calm screen is information-rich: less reading and fewer competing marks, with every useful fact
and action still there.

## Steps

1. **Job.** Write one line: who arrives, what they need to do, how they know it is done. Quote the
   owner's words beside it. Render the current screen in its busiest useful state and walk the job.
   *Done when* the job line and the points where the walk stalled are written down.
2. **Feature floor.** Before changing anything, list every figure, chart, filter, action, menu,
   drawer and export on the screen with `keep / move / drop`. A moved item names its new home and a
   working link to it. A drop needs the owner's words naming that item; "simplify" is not permission.
   *Done when* every existing item has a disposition.
3. **Compose the whole screen once.** Read [references/compose.md](references/compose.md). Decide the
   one question the screen answers, the dominant block that answers it, and one grid; then build it
   in real code from the component library and shared components. Card-by-card patches do not decide
   hierarchy: past about five fixes on one screen, recompose.
   *Done when* the running screen answers the job and every floor item has its home.
4. **Phone and states.** Compose 390 separately around the phone job: task and evidence first,
   summary figures below. Render 1440 and 390, both themes, both languages, the top role and a
   restricted role, and the empty, loading, error and long-content states.
   *Done when* each of those has been looked at, and any not looked at is named.
5. **Polish and measure.** Read [references/craft.md](references/craft.md), then run
   [references/checks.md](references/checks.md).
   *Done when* each check is clean or its finding is explained.
6. **Owner judges.** Show before and after at actual size with the local URL, claiming only what is
   visible. One review, one fix round; if the shape still fails, return to step 3.
   *Done when* the owner accepts the rendered result and the floor.

## Boundaries
- `DESIGN.md` tokens and shared controls stay; `docs/ux/screen-rules.md` applies. An outside
  product shows craft, never a new identity.
- New data, calculations or routes are scope questions for the owner; a screenshot cannot
  authorize business logic.
- Reference images, product names and comparisons stay in `docs/private/`; the repository is public.

## Gotchas
- The app scrolls in an inner pane: capture the first viewport and the whole pane.
- A shared screen can fail for one role only; render the restricted role.
- Log any seed rows you create for screenshots and delete exactly those; the local database is shared.

## Lessons
- Keeping the old page blocks fixed produced a reshuffle; fix tokens and controls, recompose blocks.
- Stacked quieting rules once produced a plain table with fewer features; information is the floor.
- A better card can still leave an accidental dashboard; compose the whole before polishing parts.
- A full reviewer battery on every small edit spent time without deciding composition.
