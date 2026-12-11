# UI catalog

Every screen is built in five tiers. Each tier uses only the tier directly below it. Build a screen
from the pieces on this page. Do not rebuild a piece by hand.

## The five tiers

| Tier | What it holds | Where it lives |
|---|---|---|
| Tokens | A raw colour ramp, then named roles for colour, text size, spacing, radius and height | The theme files in `pmo-portal/` |
| Parts | Free shadcn and ReUI components, unchanged | `pmo-portal/src/components/shadcn/`, `pmo-portal/src/components/reui/` |
| Blocks | Parts put together for one job | `pmo-portal/src/components/blocks/` |
| Page templates | A whole page frame with its phone layout | `pmo-portal/src/components/templates/` |
| Screens | Columns, fields, data, actions and permissions only | `pmo-portal/pages/`, and the feature folders of `pmo-portal/src/components/` |

## Where a new piece goes

- A block is one `.tsx` file in `blocks/`. A page template is one `.tsx` file in `templates/`.
- A piece with helper files gets a folder. The folder holds an `index.tsx` that exports the piece.
- The file name, or the folder name, is the piece name. Use one name everywhere.
- A new piece needs a row in the tables below in the same commit. `npm run check:catalog` fails
  without it. The first cell of the row is the name in backticks.
- A block imports parts. A page template imports parts and blocks. A screen imports blocks and
  page templates. A screen does not import a part where a block or template covers the job.
  `npm run check:screen-imports` fails a new breach. Add a line to `COVERS` in
  `scripts/check-screen-imports.mjs` when a new piece takes over a part.
- Existing breaches are listed once in `scripts/screen-imports-baseline.json`. The list only
  shrinks. Run `node scripts/check-screen-imports.mjs --update` after you fix one.

## Existing shared pieces

The page templates live in `pmo-portal/src/components/templates/` and the newer blocks live in
`pmo-portal/src/components/blocks/`. `KPITile` and `StatTiles` still sit in `pmo-portal/src/components/ui/`
until their move lands.

### Page templates

| Name | Tier | What it does | Use when | Example screen |
|---|---|---|---|---|
| `form` | Block | The form grid, sections, errors, footer and controlled-form helper | A screen assembles a record form | `pages/Companies.tsx` |
| `ActionButton` | Block | A library button with the app's variants, loading state and icon-only control | An action needs a button or matching link classes | `pages/Companies.tsx` |
| `Icon` | Block | A named icon with the app's existing size and accessibility defaults | A control or label needs an icon | `pages/Companies.tsx` |
| `ListPage` | Page template | The list frame: header, figure cards (`summary.cards`), one toolbar row (view menu with counts, search, filter, group-by, column menu, layout switch), grouped rows, table or cards at 390 px, pagination | A screen shows a list of records | `pages/Procurement.tsx` |
| `ListPageSummary` | Page template | The summary strip above a list toolbar: figure cards, clickable exception counts, and figure tiles, collapsed behind a tap on a phone | `ListPage` renders its summary band | `pages/Procurement.tsx` |
| `ListBody` | Page template | The body region of a list page: qualifying notes above the list, the list itself, its footnote, and following sections (`CardGrid` lays out record cards) | A list page wraps its table, cards, notes, and footnote | `pages/Companies.tsx` |
| `PageHeader` | Page template | The page title row: title, optional count chip, one help popover, and one primary action on the right | A screen starts with a title row outside `ListPage` or `RecordShell` | `pages/ManagementPack.tsx` |
| `RecordShell` | Page template | The record frame: header, tabs and the body of one record, as a page or a panel | A screen shows one record | `pages/ImprestFloatDetail.tsx` |
| `RecordMenu` | Page template | The overflow action menu for a record, on Base UI Menu with a divider before destructive items | A record header or bar holds secondary actions | `pages/ProcurementDetails.tsx` |
| `RecordActionZone` | Page template | The canonical placement wrapper for a record's advance, approve, or decide actions, sticky at the bottom on desktop | A record page offers lifecycle or approval decisions | `pages/IncidentDetail.tsx` |
| `EntityFormModal` | Page template | The form dialog: a side sheet on desktop and full screen on a phone, a large title, fields in a two-column grid, the footer fixed at the bottom, the error summary and the discard check | A user creates or edits one record | `pages/sales-invoices/SalesInvoiceFormModal.tsx` |
| `Drawer` | Page template | A side panel that opens over a list and closes back to the same place: a header with the name, status chip and actions, a scrolling body, a footer band | A user reads or edits a record without leaving the list | `pages/sales-invoices/SalesInvoicePanelDrawer.tsx` |
| `MobileActionBar` | Page template | Fixed bottom-anchored mobile action bar wrapper that publishes its height so toasts clear it | A phone view pins a bottom action bar | `pages/finance/FinanceHub.tsx` |
| `MobileActionStrip` | Page template | Fixed phone action strip with weekly hours summary and Save draft / Submit week buttons | The timesheets screen offers phone completion actions | `pages/Timesheets.tsx` |
| `MobileDecisionBar` | Page template | Fixed phone decision bar above the bottom navigation for record approval actions | A record page exposes approval decisions on a phone | `pages/ExpenseClaimDetail.tsx` |
| `SettingsPage` | Page template | The settings frame: title, a list of the sections on the page, sections with labelled rows in one frame card, one save place, and its phone layout | A screen holds the settings of one area, saved together | `pages/MaterialRequestSettings.tsx` |
| `DashboardPage` | Page template | The dashboard frame: a header slot (title, period, refresh), one strip of figure tiles (a hidden tile takes no cell), one chart block beside one summary panel from 1100 px, then full-width rows (`DashboardPair` puts two cards on a row). One column on a phone, with the summary panel optionally above the figures | A screen shows company figures, one chart and short lists together | `pages/ExecutiveDashboard.tsx` (through `CompanyDashboard`) |
| `table` | Page template | The data table and its helpers (`DataTable`, `RowMenu`, `Toolbar`, `SearchMini`, `PaginationFooter`, `ColumnChooser`, `useColumnVisibility`): rows on the library grid at desktop width, cards at 390 px, sorting, column sizing, selection, row menus and paging | A screen shows records in rows | `pages/Companies.tsx` |

### Blocks

| Name | Tier | What it does | Use when | Example screen |
|---|---|---|---|---|
| `Toast` | Block | Announces brief notices and persistent warnings in a stack | An action needs feedback | `pages/Companies.tsx` |
| `RecordHeader` | Block | The record name, status, key figures and actions in one header | The top of a record page, inside `RecordShell` | `pages/ImprestFloatDetail.tsx` |
| `ActivityPanel` | Block | The side panel of a record page: a titled card with a count, one muted line, a scrolling list of events and an optional footer | A record page shows its activity or notes beside the tabs, in the `sidePanel` slot of `RecordShell` | `pages/ProcurementDetails.tsx` |
| `ActivityTimeline` | Block | A dated timeline: a rail with one dot per entry, and the entry's content beside it (`ActivityTimeline` and `ActivityTimelineItem`) | A record page lists what happened to it, in an `ActivityPanel` | `pages/procurement/detail/ProcurementDetailPanels.tsx` |
| `PanelCard` | Block | A plain padded card for the side panel of a record page, hidden when its content is empty | A record page shows a summary such as budget impact or money beside the tabs | `pages/ProcurementDetails.tsx` |
| `Card` | Block | The framed card on the library card, with `CardHead` (heading, optional subline, actions beside it) and `CardPad` (the padded body). A `bare` variant drops the frame | A screen groups content in a panel | `pages/Companies.tsx` |
| `RecordSection` | Block | One titled, labelled section of a record page: heading, optional subline and actions, a padded or flush body. `RecordStack` spaces sections apart | A record page shows a section of lines, receipts or details | `pages/ProcurementDetails.tsx` |
| `SectionHeader` | Block | A section title row with an optional action on the right | An administration section opens with a title and one action | `pages/AdministrationFeatures.tsx` |
| `KPITile` | Block | One figure with a label, a delta and an optional colour highlight | A dashboard or summary shows one number | `pages/ManagementPack.tsx` |
| `StatTiles` | Block | A row of figure tiles with equal widths. A tile that sets `highlight` is drawn tinted from the figure roles, with an optional icon and bar | A page shows three to five figures together | `pages/procurement/ProcurementOverviewTab.tsx` |
| `StatusBadge` | Block | A status as one coloured chip, with an optional icon, from the badge highlight roles | A row or a record shows a status | `pages/Procurement.tsx` |
| `StatusPill` | Block | A record's state mapped to a label and a colour, through the status map. It does not replace `StatusBadge`: `StatusBadge` draws a tone you give it | A row or a record shows its own state (for example a billing or task status) | `pages/BillingBoard.tsx` |
| `FigureCard` | Block | One figure with a coloured dot, a count chip and a caption. It is a button when it filters the list | A list page shows what needs you, what waits and what is next | `pages/Procurement.tsx` |
| `GroupHeader` | Block | The line that opens a group of rows: a coloured dot, the name, a hint and the row count | A list groups its rows (for example by next step) | `pages/Procurement.tsx` |
| `TwoLineCell` | Block | The first cell of a row: a name over one grey line, each line cut to one row | A table cell holds a name and a small fact | `pages/Procurement.tsx` |
| `OwnerCell` | Block | The person who owns a row: an avatar, the name and a grey line. `size="md"` gives the people-list size (larger avatar, medium-weight name) | A table cell shows who owns a row | `pages/Procurement.tsx` |
| `VarianceCell` | Block | An amount that is a difference, in equal-width digits. Below zero it takes the warning variance role | A table cell shows what is left, over or under | `pages/project-budget/BudgetBoard.tsx` |
| `ProgressCell` | Block | A small bar with its number, filled from the bar highlight roles | A table cell shows how much of a limit is used | `pages/project-budget/BudgetBoard.tsx` |
| `SettingsSection` | Block | One group of settings: a title and description on the frame, a notice line, and rows divided by a line in a white card | A group of related settings, inside `SettingsPage` | `pages/MaterialRequestSettings.tsx` |
| `SettingRow` | Block | One setting: label and help on the left, the field on the right, stacked on a phone | One setting inside a `SettingsSection` | `pages/MaterialRequestSettings.tsx` |
| `ListState` | Block | The loading, empty, partial and error states of a list or panel: a loading silhouette (lines, table, cards, detail, chart, rows, items, figure, bars), an empty state with an icon, text and one action, and an error with a Retry button | A screen waits for data, has none to show, or failed to read it. Use it in place of a spinner or a hand-written message | `pages/Companies.tsx` |
| `FormLines` | Block | The priced lines of a form dialog: one grid row per line under column headings from tablet width, a stack on a phone (with `FormLine` and `FormLineFigure`) | A form holds lines with a quantity, a price and an amount | `pages/sales-invoices/SalesInvoiceFormModal.tsx` |
| `DrawerSection` | Block | A titled group in a drawer body, divided from the next group by a line (with `DrawerTotals`, a right-aligned totals block) | The body of a `Drawer` holds more than one group, or money figures | `pages/sales-invoices/SalesInvoicePanelDrawer.tsx` |
| `dialogs` | Block | Confirmation and decision modals built on the library dialog (`ConfirmDialog`, `ReasonDialog`, `UnsavedChangesDialog`): desktop modal and phone bottom sheet, focus trap, Escape/scrim dismissal, destructive tone, required reason entry and unsaved-work warning | A user confirms a consequential action, enters a return/reject reason, or leaves a form with unsaved changes | `pages/MaterialRequestDetail.tsx` |

| `TextField` | Block | A labelled single-line field with validation and optional secret entry | A form collects short text | `pages/Companies.tsx` |
| `TextArea` | Block | A labelled multi-line field with validation | A form collects longer text | `pages/Companies.tsx` |
| `SelectField` | Block | A labelled native select with validation | A form offers a short fixed list | `pages/Companies.tsx` |
| `Combobox` | Block | A searchable picker with asynchronously loaded options | A form selects a record | `pages/Companies.tsx` |
| `DateField` | Block | A locale-aware date entry with a calendar | A form collects a date | `pages/Companies.tsx` |
