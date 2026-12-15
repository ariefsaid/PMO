# PMO Portal design standard

This file is the visual authority for every screen. `docs/ux/screen-rules.md` holds what a screen says
and in which order. This file holds how it looks. Where the two disagree, the owner decides and both
files change.

## Where the standard comes from

| Source | What it gives | Rank |
|---|---|---|
| The owner's rulings | Decisions on this product, listed in "Owner rulings" below | First |
| ReUI templates and blocks (reui.io) | The look, taken whole: frame, surfaces, borders, radius, type scale, badges, rows, density | Second |
| `docs/ux/screen-rules.md` | Order, words, numbers, hierarchy, phone, the measured layout rules | Second (content) |
| impeccable (Operate mode), taste (app screens), Emil Kowalski's skills | Craft rules where the first two are silent: cognitive load, motion, honest states | Third |

The owner ruled on 2 Dec 2026 that ReUI's look is taken whole, and that only the brand accent is ours.
Paid ReUI blocks and templates are look-only: copy the look with the free parts in
`src/components/shadcn` and `src/components/reui`, never the code. Reference pictures live in the
untracked `docs/private/references/`.

## What good taste means here

- **Trained, not invented.** Each screen is built beside its reference picture at the same size, and a
  person judges the pair. A screen is done when it does not look cheaper than its reference.
- **Decisions, not defaults.** Every value below is chosen once and used everywhere. A new value needs a
  reason in the pull request.
- **Unseen details compound.** Alignment, equal row heights, tabular figures, honest empty states and
  quick feedback are most of the quality, though nobody names them.
- **A correction becomes a rule.** When the owner corrects a look, the rule and its reason go into this
  file. When code can find a violation, the rule also becomes a failing check.

## Psychology the screens must respect

- **Working memory holds about four things.** A decision point shows four choices or fewer. Groups hold
  four items or fewer, or they are split.
- **Recognition beats recall.** One look per meaning everywhere: the same badge, the same row, the same
  tile, the same tab. A person learns a pattern once.
- **Position, size, colour and icon come before words.** The thing that waits on the person is the
  heaviest block on the screen.
- **Colour means something.** Colour marks data and exceptions, not the frame. Red, amber and green keep
  the meanings in `docs/ux/screen-rules.md`.
- **Motion has a purpose or none.** Feedback, a state change, or where something came from. Anything a
  person does many times a day does not animate.

## Owner rulings that override the references

| Ruling | Date |
|---|---|
| Summary figure tiles keep their coloured icons. | Dec 2026 (exact day not recorded) |
| A figure band on a list screen is one strip of cells joined to the table card, about 55 px tall, label on top, figure with its context on one line, no progress bars. | 10 Dec 2026 |
| Every table defaults to an All view and shows "Showing x of y". | Nov 2026 |
| An em dash is allowed only as the empty marker in table cells and empty figure tiles. | 29 Oct 2026 |
| Money converted from another currency is shown in rupiah with its rate. | 15 Nov 2026 |
| Bahasa keeps "Supplier". | 16 Nov 2026 |
| Nothing is dropped from a screen without the owner's words naming it. | standing |

## Tokens

The values below are measured from the ReUI templates at 1440 px wide. A value marked "PMO now" is
today's app, so the gap is visible until it closes.

| Token | Standard | PMO now |
|---|---|---|
| Font | Inter (variable), tabular figures for numbers | Hanken Grotesk |
| Base text | 14px / 20px, weight 400 | same |
| Caption and meta | 12px to 14px, muted `#737373`-equivalent token that passes AA | 14px |
| Page title | 20px / 600 | 24px / 700 |
| Card and section title | 16px / 600 (hierarchy rule in `docs/ux/screen-rules.md`) | 16px / 600 |
| Field label | 14px / 500 | 14px / 600 |
| Brand accent | Indigo, on the primary button, links, focus ring and the main data series only | Indigo, also on outline text and the sidebar |
| Outline and ghost button text | Foreground ink, never the brand colour | Blue |
| Control height | 32px; 28px in a dense table toolbar; 44px touch targets on a phone | 28px to 38px, four heights on one page |
| Control radius | 10px; 8px for dense controls | 6px |
| Button and tab text | 14px / 500 | 14px / 600 |
| Card | 1px border `#e5e5e5`-equivalent, radius 14px, no shadow at rest | radius 8px |
| Framed card (list, record) | Grey outer frame (muted at 50%) holding the white inner panel; the header row sits in the frame | one white card |
| Page background | White; sidebar on the same white | grey main area |
| Gap between cards | 16px across and down | 16px across, 24px down |
| Sidebar | 256px wide, items 32px tall, 14px / 400, radius 8px, current item neutral grey fill | 224px, 38px, 500, indigo fill |
| Table header | 40px tall, 32px in dense finance tables, 14px / 500 | 40px to 52px |
| Table row | One height per table: 56px with a second line, 40px single line | 50px to 77px within one table |
| Badge | 20px tall, radius 6px, 12px / 500, colour at 10% fill with a 15% border and dark text | radius 4px; finance status pills larger |
| Input | 32px tall, radius 10px, 14px text (16px on a phone) | 38px, radius 6px |
| Tabs | Underline, 14px / 500, one height app-wide; a segmented control only for a view switch (Table / Board, Month / Quarter) | underline on records, segmented on lists |

Measured on 13 Dec 2026 from the ReUI templates (roster-hr, atlas-admin, surge-commerce, margin-finance)
with a computed-style probe. Dense values come from the finance template.

## Parts

Each part has one look. A screen uses the part. It never restyles the part locally.

| Part | The standard |
|---|---|
| App frame | The sidebar and the page are separate panels on a tinted canvas, with a gap between them and rounded corners. The top bar sits inside the page panel. |
| Sidebar | Product mark and name at the top. Plain group labels in the muted colour, no fold arrows. Items one line with an icon. The current item is a neutral grey pill, not the brand colour. The signed-in person sits at the foot. |
| Page header | Title, one line of description or the data finding line, actions on the right. The title is the section-title size of the reference, not a hero. |
| Figure tiles | One style app-wide: coloured icon (owner ruling), label, figure, one caption. A tile that waits on the person may take its state's soft tint, as in the reference's "Needs you" tile. Tiles in a row share the full width equally. |
| Figure band on a list | The owner's 10 Dec strip: cells joined to the table card. |
| Table | One card: toolbar row (view, search, filter, group, columns), header row on a faint tint with vertical dividers as the reference shows, rows of equal height, figures right-aligned and tabular, group rows tinted by their state, numbered pager in the footer. |
| Row content | The first cell carries an icon or avatar tile, a bold name and a muted second line. People appear with their avatar. |
| Next-step button in a row | Outline button with an icon, coloured by the step's state. A closed row shows no action. |
| Status badge | Small rounded rectangle, light fill, thin border in the same hue, optional leading icon. Never a full pill taller than its text. One colour map for every record type. |
| Tabs | Underline tabs, one height, one left edge across screens. Never filled pills. A tab strip is stable: a page reached from an action does not add a tab. |
| Record page | Header card with title, status badge, key facts row, one filled primary action, the rest in a menu. Main column plus an activity panel. |
| Activity panel | Shows a skeleton while loading, then either the entries or one empty line. Never both. |
| Empty state | One line saying what is absent, plus the one control that fixes it. The frame keeps its height. |
| Settings | Section list on the left, one card per section on the right, label and help on the left of each row, control on the right. |
| Forms | Side sheet for create and edit. Large name field, small pickers, actions fixed at the bottom. |
| Phone | Lists become cards with the same badge and row content. Figures stack without overlap. Touch targets 44 px. |

## Motion

From Emil Kowalski's design-engineering rules:

- Enter and exit use ease-out, `cubic-bezier(0.23, 1, 0.32, 1)`. On-screen movement uses ease-in-out.
  Never ease-in.
- Menus and popovers open from their trigger and take 150 to 200 ms. Dialogs and sheets take 200 to
  300 ms.
- Keyboard actions, the command palette and anything used many times a day do not animate.
- A pressed button scales to 0.97. Nothing animates from scale 0.
- Every animation can be interrupted, and honours reduced motion.

## How a screen is checked

1. The screen is captured at 1440 and 390 beside its reference picture.
2. A separate reviewer judges the pair against this file and the cognitive-load checklist of impeccable.
3. The measurable rules run as checks: `npm run check:ui-library`, `scripts/ux-proof.sh`, and the
   token checks listed in "Tokens".
4. Every visual promise works: a chevron opens, an arrow goes somewhere, a tab switches, a pointer means
   a click.
