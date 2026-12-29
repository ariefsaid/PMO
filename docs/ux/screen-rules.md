# Screen rules (binding for every UI change)

`DESIGN.md` owns shared visual choices and tokens; their values live in `pmo-portal/index.css`.
These rules own screen content and behaviour. `docs/ui-catalog.md` owns the reusable library
inventory. Follow the ordered review in [`screen-workflow.md`](screen-workflow.md).
Read [lessons](lessons.md) for recurring failures. Shared style never requires a route to download code it
does not use.

**Minimal code on a screen means the library.** The shortest correct change composes a vendored or
shared component. A hand-written control, table or layout is the over-build. Every harness's UI
brief carries this line (`node scripts/brief.mjs --kind field|redesign`).

A person works by sight and habit: position, size, colour and icon first, words last. Every rule below
removes reading or makes the same thing identical everywhere.

## Order on any screen
1. What waits on this person (a decision, a return, something late), as rows that link to the fix.
2. What is off track, worst first.
3. Position figures.
4. Everything else lives on its own page and is linked, not repeated.

## Words
- No sentence explaining the page or how to use it under a page title. No sentence inside a figure tile. No running commentary in toolbars.
- Allow ONE data finding line directly under the title or directly under the figures band: today's facts from the data, each clause linking to its place ("3 of 11 projects off track · 1 invoice 120 days overdue"). Omit it when there is nothing to report; it never describes the page or how to use it.
- At most ONE help control per screen (page level). Per-tile and per-column "?" icons go; a definition that
  matters moves into that one page-level help.
- A caption is at most 6 words and at most one per figure.
- Empty state: one line saying what is absent, plus the one control that fixes it. The control it names must exist on that screen.
- One create action per list. A truly empty list (no rows, no filter or search) keeps the create button in the empty state, and the header hides its copy (`action.create` on `ListState`, `emptyAction.create` on `DataTable`). When a filter hides every row, the header keeps its button and the empty state offers the clear control.
- A screen never gains words. A cut never removes a statement of scope, consequence or optionality that a user acts on. Cut decoration first.
- Overdue is for tasks and invoices past their due date ("8 tasks overdue", "5 days overdue"); late is for phases. Never cross them.

## Numbers
- Money always carries its currency. Tiles: 2–3 significant digits ("IDR 7.7B"). Tables: full amount, right-aligned, tabular. Read-only money uses the currency symbol and whole units; inputs, exports and editable values keep their exact value. Never show a non-zero amount or difference as zero: show its exact value or “under $1” (in its currency).
- One currency per figure: the organisation's currency is the figure; another currency sits on a second line ("+ USD 5,300"). Never "A · B" in one figure.
- A count never sits in a row of money figures. Counts go in the "waits on you" rows.
- Unknown is not zero and never a sentence in a tile: the tile keeps its place and reads "—" with the caption "Unknown" (`keepWhenUnknown`). The screen's one figures line names the figure, the reason and the fix link. A figure hidden for the role is not drawn: that line names it, the reason and the fix. A real zero keeps "0" and a caption that says why.
- A partly drawn chart or table may keep one short line directly beneath it. State the same missing fact once in each screen region; don't repeat it in neighboring cards.
- A column that is blank on every row is not rendered.
- Two different quantities never share a name, and one quantity never has two. Where two screens show different figures under one word (two populations, two clocks), give each its own short name ("Invoice age" / "Waiting to pay") or show the same one on both; do not explain the difference in a sentence.
- No verdict words from thin data: a trend needs 3+ data points, else no chart and no "Rising/Falling".

## One name, one look
- Send back for correction = **Return**, always asks for a reason, reason is shown to the person who gets it back. **Reject** = final refusal, also with a reason. Same dialog layout for both: reason field, quiet Cancel, filled confirm.
- Dates: `10 Nov 2026`; within the current year `10 Nov`; never numeric-only, never "Nov 26" for a month and year (write `Nov 2026`). Relative age only as a number with unit ("118 days overdue").
- Date inputs: one `DateField` everywhere, never the browser's own date control (a phone keeps its system picker). It shows `10 Nov 2026`, takes typed `10 Nov 2026`, `10/11/2026`, `10-11-2026` or `2026-11-10`, and hands the form an ISO day.
- Time and month inputs: `TimeField` and `MonthField`, with the same rules. A time shows `07:00` in English and `07.00` in Indonesian and hands the form `HH:mm`. A month shows `November 2026` and hands the form `yyyy-mm`.
- Status colour means exception only: overdue / over budget / rejected = red; due soon / waiting on someone = amber; done = green; everything normal = neutral grey. Same state, same colour on every screen.
- One name per state per record type, from one shared map; lists, records, filters and menus all read it.
- Record pages: one header (title 20px+, status pill, key facts row, one filled primary action, the rest in a menu).
- A row opens its record in the side drawer over the list; "Open full page" inside it. Creating a record uses the form dialog unless the form needs more than one screen of fields.
- Navigation icons are unique per item.

## Choices and entry
- A short, fixed vocabulary uses a labeled governed select or radio group. A typed value must not
  become a new business term; “none” appears only when the workflow permits it.
- A growing list of records uses the shared searchable picker. Search familiar names and optional
  codes, show permitted distinguishing context, and save the stable identity. Similar names remain
  distinguishable in the option, selected value and saved result. Keep restricted records out.
- A picker has explicit loading, no-match, retryable-error and selected states. Search and selection
  work by keyboard with visible focus and announced results; phone hit targets follow the 44px rule.
- A quantity unit or currency derived from a catalogue, project, transaction or organisation is
  shown beside the value after its source loads. Do not ask someone to type it. Preserve a record's
  currency while editing, and do not silently convert or relabel it. A missing source is unknown,
  not zero, and cannot be submitted as a guessed default.
- Use narrative text for a reason, note or description that has no governing list. When a controlled
  reason matters, pair it with optional detail. Text is not a substitute for a governed identity,
  state, unit or currency.
- Keep labels, selected values, errors and recovery understandable in English and Indonesian and in
  both themes. The owner approves the target picture. A fresh reviewer checks the result.
  A waiver of a visual requirement needs separate product owner approval. Record the reason and affected
  consumers privately. Business exceptions remain with the domain owner.

## Layout
- One dominant thing per screen: the first "waits on you" row, or the worst item. Filled blue is for the screen's one main action.
- A card heading sits 16px above its content. No empty bands.
- A tab row that links to other pages appears, unchanged, on every page it links to, with that page's tab current. A walk through the tabs never changes the frame around them.
- Type: 14px floor for anything read; 12px only for chart ticks, count badges, shortcut hints, timestamps, version footer; nothing below 12. Figure tile: label 14 medium dark, value, one caption.

## Graphics (owner, 11 Nov: a calm screen must not be a bare one)
Remove words, never information. Where the data calls for a picture, draw it:
- A trend over time with 3 or more points: a line or column chart.
- A comparison across items (projects, stages, clients): bars, sorted, values labelled on the bars.
- Parts of a whole (stages, categories, hours by project): one stacked bar.
- A funnel (sales stages): a funnel or descending bars on ONE scale.
- A single number stays a figure; three items or fewer stay rows. No chart without a decision behind it.
- A chart is labelled directly (no legend to decode), 12px ticks allowed, one neutral series colour plus one
  accent; red only marks an exception (over budget, overdue). A chart whose data is fully unknown is not drawn: it joins the page-level hidden line. When it is partly unknown, draw the known series and state the gap in one line under the chart. Use recharts and the `dataviz` skill.
- A full-width card is for a table or a wide chart. A short list ("Waits on you") takes a third of the row
  beside related content.
- Encode the comparison's unit, baseline and direction with labels, scale and alignment; colour alone
  never carries the meaning. Put a row action beside the record it affects and preserve secondary
  actions in the existing menu. A comparison over one item is a value with a record link, not a bar
  that implies a ranking. Sparse data keeps only the useful content height; busy data keeps relevant
  columns, filters and actions instead of clipping or hiding them.

## Phone (390)
- The list or the task comes first; summary figures sit behind a tap or below.
- Touch targets 44px high minimum. Form inputs 16px text.
- The action bar for a decision (Approve / Return) stays in view with its evidence.

## Feature floor
Nothing a screen can do today is deleted. A block removed from a screen must have a home it is linked to;
name that home in your notes. If it has none, keep it lower on the page under a plain heading and say so.

## Hierarchy (added 11 Nov after blind re-review C: "everything is 14px grey in white boxes; 87% of text is one size")
The 14px floor fixed legibility and flattened the page. Levels must differ by more than one step, using size
for figures, weight for titles and ONE muted grey for secondary text:
1. Page title: 24px / 600.
2. Key figure: 30px / 600, tabular: the largest thing in its card, larger than the page title's neighbours
   and never styled like a title.
3. Card or section title: 16px / 600, foreground.
4. Body and table cells: 14px / 400, foreground. Body text is never 600; only titles, figure labels (500)
   and the one emphasised row are heavier.
5. Secondary (captions, meta, table header labels): 14px / 400 in ONE muted grey that still passes AA
   (4.5:1). Collapse the near-identical dark greys to two text colours: foreground and muted.
6. 12px only for the allowed list (chart ticks, count badges, shortcut hints, timestamps, version).
Emphasis:
- The block that waits on the person ("Waits on you", a return, an approval to decide) sits on a tinted
  surface (the waiting tone's soft surface) so it is the heaviest block at a glance; its count is a figure.
- Exception colour appears ONCE per group: on the group's count or pill ("14 overdue"), and on the single
  most urgent row of the screen. Rows below it state lateness in plain foreground text ("263 days late").
  A list where every row is red tells nothing.
- A money exception gets size, not just colour: an overdue amount is shown as a figure with its age beside it.
- No decorative bar: a bar that always reads 100% (e.g. "Contract") is removed; bars compare at least two values.

## Layout
Run `node scripts/proof.mjs /route --ref <live-url> --as <seed-role-email>` for both themes at
1440 and 390 px and all three text sizes. Use `--click <selector> --expect '[role=dialog]'` to
require the open dialog. The Impeccable detector sees that state. Taste checks the base route
in app mode. Keep the pictures and `findings.json` private and record the tested application
revision alongside the proof tool revision. A failed detector or wrong page blocks the proof.
Review the result against all five audit dimensions. An allowed finding still needs its scoped decision.

To check the detector locally, `node scripts/proof-dialog.mjs` exits 0 for the valid control.
Add `--plant-dark-defect` and expect exit 1 with `side-tab` on `#summary` in the six dark renders
only. This browser fixture stays outside routine CI.
1. One left edge per surface (measured): every block in a panel starts at the same x (the panel inset); on the
   page, flat content and panels share the gutter. Tables stay flush; their cells keep the 16px cell inset.
   Selectable record text shares a rail within its card; the selection control and gutter belong to the card inset.
   A KPI tile is its own surface with a 16px inset, so its inset is not a page-column edge.
   Structural indents (table columns after the first, nested list levels, trees, chart internals, a chip's or
   field's own padding, a row's leading checkbox, avatar or swatch, a centred or right-aligned control) are exempt; mark one deliberate exception `data-layout-ignore`. The proof reports the
   markers per route and fails one that covers a panel or more than 30% of `main`. `data-layout-surface` makes
   an element count as a panel when it has no border or shadow of its own.
2. Spacing follows the relationship (measured, between painted content, not box edges): a heading sits 12 to
   16px above its content (±2); intervening prose or notices are content, not part of the heading; sibling sections or panels sit 16, 24 or 32px apart (±2): panels 24px on
   desktop and 16px on a phone, sections 32px; divided-group siblings may also use gaps from 24 to 48px; no block is more than 48px of white space from the next while
   content follows. Gaps under 12px inside one group (label to value, icon to text) are not judged. Paddings
   never stack: a panel inside a panel, or a padded wrapper around a panel, adds no second inset; stacked
   padding shows up as one gap above 48px.
3. No section for one value (warning): a heading over a single label and value becomes a line in the block above.
4. Every action has a place: the header action slot, or a sticky bar on a phone. None floats in the
   page flow under unrelated content.
5. One surface language per page: bordered panels or flat sections, not a mix with different insets.
6. Rows share a baseline (measured): in a record row the figure and its action are centred on one line, unless
   the figure sits in its own right-aligned numeric column shared by every row. A figure has a currency or ISO
   prefix, a separator or a %, or is set in tabular numerals; a date or a count badge is not one.
7. Columns end level in every state (measured). Columns of one row end within one panel gap (24px) of their
   tallest neighbour while the page continues below. Error and empty states are designed to that height, not
   collapsed to a line. The height is kept by pinning the action to the foot (`flex-col` with `mt-auto`) or by
   stretching the card: the gap check does not judge the children of a flex or grid item stretched to its row's
   height, nor a child pushed down by `margin-top:auto`.
8. A message fits its cell: one line plus its action, or the action under the text. It never wraps into a
   narrow column beside a button.
9. Removing words re-flows the screen: when copy goes, the blocks below close up to the scale; no hole is
   left where text was.
10. Secondary text under a figure uses the supporting token: 14px, regular weight, muted colour.
11. Long lists use numbered pages with Previous / Next and "Showing a–b of n"; the page is kept in the
    address so Back and a shared link return to it.
