# UI catalog

This catalog is authoritative for reusable parts, blocks, templates and their examples.
[`DESIGN.md`](../DESIGN.md) owns visual tokens; [`screen-rules.md`](ux/screen-rules.md) owns
required screen behaviour; the [`screen-owner workflow`](ux/screen-workflow.md) owns review order.
Reusing a component means its appearance and behaviour stay shared. Route imports remain scoped to
the route or interaction that needs them.

A part that stores a record id, a label or a currency is checked by the [field binding check](ux/field-bindings.md). Declare a new picker or source in `scripts/field-meanings.json`.

Every screen is built in five tiers. Each tier uses only the tier directly below it. Build a screen
from the pieces on this page. Do not rebuild a piece by hand.

See every part, block and template at `/component-gallery` on the development server. A new piece needs an
entry in `pmo-portal/src/gallery/parts/`. `ComponentGallery.source.test.ts` names a piece that is missing.

## The five tiers

| Tier | What it holds | Where it lives |
|---|---|---|
| Tokens | A raw colour ramp, then named roles for colour, text size, spacing, radius and height | The theme files in `pmo-portal/` |
| Parts | Free shadcn and ReUI components, unchanged | `pmo-portal/src/components/shadcn/`, `pmo-portal/src/components/reui/` |
| Blocks | Parts put together for one job | `pmo-portal/src/components/blocks/` |
| Page templates | A whole page frame with its phone layout | `pmo-portal/src/components/templates/` |
| Screens | Columns, fields, data, actions and permissions only | `pmo-portal/pages/`, and the feature folders of `pmo-portal/src/components/` |

## Tiers and screen levels

The tiers say how a screen is built, from the bottom up. The screen levels say what a person sees,
from the outside in: application shell, module, page, section, component, control. The two lists
are not the same. The middle rungs match one to one.

| Screen level | Built from | How they meet |
|---|---|---|
| 1. Application shell | No tier | The shell is its own code in `src/components/shell/`, built from parts and blocks. |
| 2. Module | No tier | A module is a group in the navigation (`src/components/shell/navRegistry.ts`), not screen code. |
| 3. Page | A page template, filled by a screen | The template sets the page layout. The screen fills it with the content for one job. |
| 4. Section | A block, or a slot in the page template | A section card, a settings group or a record section. |
| 5. Component | A block (the data table is a page template) | A table, a chart, a form or a toolbar. |
| 6. Control | A part | A button, a search field or a filter. |
| No level | Tokens | Colour, text size and spacing sit under every level. A person does not see them as a thing. |

A page template holds sections. It must give each kind of section its own spacing. A table runs edge
to edge in its card. Any other section gets padded space. Fix spacing in the template, not in each
screen.

## Where a new piece goes

- A block is one `.tsx` file in `blocks/`. A page template is one `.tsx` file in `templates/`.
- A piece with helper files gets a folder. The folder holds an `index.tsx` that exports the piece.
- The file name, or the folder name, is the piece name. Use one name everywhere.
- A hook or a plain function that more than one piece uses is one file, named for what it does. It
  needs no row below, and it does not import `src/components/ui/`. A hook goes in
  `pmo-portal/src/hooks/` (for example `useIsDesktop.ts`). A plain function or a shared class
  string goes in `pmo-portal/src/lib/ui/` (for example `pageWindow.ts` and `menuStyles.ts`).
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
| `form` | Block | The form grid, sections, linked-record frames, errors, footer and controlled-form helper | A screen assembles a record form | `pages/Companies.tsx` |
| `FormBar` | Block | The docked bottom bar of a capture form: ghost Cancel, the primary that names its result, and the muted next-missing-step reason linked to the disabled primary | A capture form shows its one primary action from the first paint | `pages/stock/StockMovementForm.tsx` |
| `ActionButton` | Block | A library button with the app's variants, loading state and icon-only control | An action needs a button or matching link classes | `pages/Companies.tsx` |
| `Icon` | Block | A named icon with the app's existing size and accessibility defaults | A control or label needs an icon | `pages/Companies.tsx` |
| `ListPage` | Page template | The list frame: header, figure cards (`summary.cards`), one toolbar row (view menu with counts, search, filter, group-by, column menu, layout switch), grouped rows, table or cards at 390 px, pagination | A screen shows a list of records | `pages/Procurement.tsx` |
| `ListPageSummary` | Page template | The summary strip above a list toolbar, including clickable exception counts and figures | `ListPage` renders its summary band | `pages/work-orders/WorkOrdersBoard.tsx` |
| `ListFigureBand` | Page template | Equal-width figure cells with optional filter actions and an optional frame. `ListFigureBandFrame` supports custom cells, `FigureBandPanel` encloses a band with a toolbar, and `ListFigureBandComposition` joins figure groups | A list shows summary figures in its frame | `pages/projects/ProjectsFinding.tsx` |
| `ListBody` | Page template | The body region of a list page: qualifying notes above the list, the list itself, its footnote, and following sections (`CardGrid` lays out record cards) | A list page wraps its table, cards, notes, and footnote | `pages/Companies.tsx` |
| `PageHeader` | Page template | The page title row: title, optional count chip, one help popover, and one primary action on the right | A screen starts with a title row outside `ListPage` or `RecordShell` | `pages/ManagementPack.tsx` |
| `CreateShell` | Page template | The frame of a create screen: a back link on narrow screens, one title row with an optional action, then the panels in a column of at most 880 px | A screen creates one record on its own page | `pages/MeetingCreate.tsx` |
| `RecordShell` | Page template | The record frame: header, tabs and the body of one record, as a page or a panel | A screen shows one record | `pages/ImprestFloatDetail.tsx` |
| `RecordPageState` | Page template | The Back bar with the loading, failed or missing state of one record, before its `RecordShell` can draw | A record page waits for its record, cannot read it or cannot find it | `pages/CompanyDetail.tsx` |
| `RecordSectionPicker` | Page template | One full-width button that opens a bottom sheet of a record's sections, with counts, on a phone | A record page opts in through `RecordShell` `phonePicker` | `pages/project-detail/ProjectSections.tsx` |
| `RecordMenu` | Page template | The overflow action menu for a record, on Base UI Menu with a divider before destructive items | A record header or bar holds secondary actions | `pages/ProcurementDetails.tsx` |
| `RecordActionZone` | Page template | The canonical placement wrapper for a record's advance, approve, or decide actions, sticky at the bottom on desktop | A record page offers lifecycle or approval decisions | `pages/IncidentDetail.tsx` |
| `EntityFormModal` | Page template | The form dialog: a side sheet on desktop and full screen on a phone, a large title, fields in a two-column grid, the footer fixed at the bottom, the error summary and the discard check | A user creates or edits one record | `pages/sales-invoices/SalesInvoiceFormModal.tsx` |
| `Drawer` | Page template | A side panel that opens over a list and closes back to the same place: a header with the name, status chip and actions, a scrolling body, a footer band | A user reads or edits a record without leaving the list | `pages/sales-invoices/SalesInvoicePanelDrawer.tsx` |
| `MobileActionBar` | Page template | Fixed bottom-anchored mobile action bar wrapper that publishes its height so toasts clear it | A phone view pins a bottom action bar | `pages/finance/FinanceHub.tsx` |
| `MobileActionStrip` | Page template | Fixed phone action strip with weekly hours summary and Save draft / Submit week buttons | The timesheets screen offers phone completion actions | `pages/Timesheets.tsx` |
| `MobileDecisionBar` | Page template | Fixed phone decision bar above the bottom navigation for record approval actions | A record page exposes approval decisions on a phone | `pages/ExpenseClaimDetail.tsx` |
| `SettingsPage` | Page template | The settings frame: title, a list of the sections on the page, sections with labelled rows in one frame card, one save place, and its phone layout | A screen holds the settings of one area, saved together | `pages/MaterialRequestSettings.tsx` |
| `SettingsRecordList` | Page template | A list of settings records as labelled rows, with its sortable table still available | A settings page shows records with several values and actions | `pages/admin/CostAttribution.tsx` |
| `DashboardPage` | Page template | The dashboard frame: a header slot (title, period, refresh), one strip of figure tiles (a hidden tile takes no cell), one chart block beside one summary panel from 1100 px, then full-width rows (`DashboardPair` puts two cards on a row). One column on a phone, with the summary panel optionally above the figures | A screen shows company figures, one chart and short lists together | `pages/ExecutiveDashboard.tsx` (through `CompanyDashboard`) |
| `table` | Page template | The data table and its helpers (`DataTable`, `RowMenu`, `Toolbar`, `SearchMini`, `PaginationFooter`, `ColumnChooser`, `useColumnVisibility`): rows on the library grid at desktop width, cards at 390 px, sorting, column sizing, selection, row menus and paging | A screen shows records in rows | `pages/Companies.tsx` |

### Blocks

| Name | Tier | What it does | Use when | Example screen |
|---|---|---|---|---|
| `Toast` | Block | Announces brief notices and persistent warnings in a stack | An action needs feedback | `pages/Companies.tsx` |
| `RecordHeader` | Block | The record name, status, key figures and actions in one header | The top of a record page, inside `RecordShell` | `pages/ImprestFloatDetail.tsx` |
| `RecordHeaderIcon` | Block | The record identity's decorative icon, with a quiet outlined option | A list row uses the record header's icon | `pages/Companies.tsx` |
| `RecordHolderLine` | Block | The held line of a record header: "Held by X. Next: Y.", who can act, and a History link | Under the title of a record page that has a holder and a next step | `pages/WorkOrderDetail.tsx` |
| `ToolbarRow` | Page template | The dividing toolbar row for filters or tabs; `ToolbarPanel` supplies the enclosing library card | A framed list or figure band needs a toolbar | `pages/stock/StockSetup.tsx` |
| `SettingsContentFrame` | Page template | The settings editor's optional framed content area | Settings content needs a single frame | `pages/Administration.tsx` |
| `FigureDetailsGrid` | Page template | Responsive definition-list layouts for receipt and contract-to-payment details | A record shows related figure details | `pages/project-detail/ProjectBlocks.tsx` |
| `ActivityPanel` | Block | The side panel of a record page: a titled card with a count, one muted line, a scrolling list of events and an optional footer | A record page shows its activity or notes beside the tabs, in the `sidePanel` slot of `RecordShell` | `pages/ProcurementDetails.tsx` |
| `RecordDateActivity` | Block | A dated event already available on a record, with its source described in an activity panel | A record has a date but no complete change history | `pages/IncidentDetail.tsx` |
| `RecordEmptyState` | Block | A centered icon, title, explanation and optional action | A record section has no rows or its source has not reported them | `pages/incoming-payments/ReceiptRecord.tsx` |
| `RecordActivity` | Block | A deferred record history card with a count and timeline | A record's history belongs beside its content | `pages/sales-invoices/SalesInvoiceDetail.tsx` |
| `ComingSoonAction` | Block | A disabled action with an optional intent signal on its wrapper | A visible future action is not available yet | `pages/procurement/VendorQuotesTab.tsx` |
| `ActivityTimeline` | Block | A dated timeline: a rail with one dot per entry, and the entry's content beside it (`ActivityTimeline`, `ActivityTimelineItem` and the decorative `TimelineDot`) | A record page lists what happened to it, in an `ActivityPanel` | `pages/procurement/detail/ProcurementDetailPanels.tsx` |
| `PanelCard` | Block | A plain padded card for the side panel of a record page, hidden when its content is empty | A record page shows a summary such as budget impact or money beside the tabs | `pages/ProcurementDetails.tsx` |
| `Card` | Block | The framed card on the library card, with `CardHead` (heading, optional subline, actions beside it) and `CardPad` (the padded body). A `bare` variant drops the frame | A screen groups content in a panel | `pages/Companies.tsx` |
| `BreakdownTable` | Block | Rows with plan, actual, difference and status. A chevron opens a category to items and an item to dated lines. One row takes the danger tone. A screen without a plan leaves the plan columns out | A reader compares categories with plan and opens one to see what is behind it | `pages/work-order-detail/PlanVsActualSection.tsx` |
| `ExpandableBreakdown` | Block | An expandable category, item quantities, optional actual amounts and source lines, with four lines shown initially | A reader follows an item quantity to its source activity | `pages/work-order-detail/ClientMaterialSection.tsx` |
| `RecordSection` | Block | One titled, labelled section of a record page: heading, optional subline and actions, a padded or flush body. `RecordStack` spaces sections apart | A record page shows a section of lines, receipts or details | `pages/ProcurementDetails.tsx` |
| `SectionHeader` | Block | A section title row with an optional action on the right | An administration section opens with a title and one action | `pages/AdministrationFeatures.tsx` |
| `KPITile` | Block | One figure with a label, a delta and an optional colour highlight | A dashboard or summary shows one number | `pages/ManagementPack.tsx` |
| `StatTiles` | Block | A row of figure tiles with equal widths. A tile that sets `highlight` is drawn tinted from the figure roles, with an optional icon and bar | A page shows three to five figures together | `pages/procurement/ProcurementOverviewTab.tsx` |
| `StatusBadge` | Block | A status as one coloured chip, with an optional icon, from the badge highlight roles | A row or a record shows a status | `pages/Procurement.tsx` |
| `Marked` | Block | Text with the parts a search matched drawn as a mark. The parts come from `splitHighlight` in `src/hooks/useLocalSearch.ts` | A list or a picker narrows by typed text and shows why a row matched | `pages/project-detail/RateCatalogue.tsx` |
| `StatusPill` | Block | A record's state mapped to a label and a colour, through the status map. It does not replace `StatusBadge`: `StatusBadge` draws a tone you give it | A row or a record shows its own state (for example a billing or task status) | `pages/BillingBoard.tsx` |
| `FigureCard` | Block | One figure with a coloured dot, a count chip and a caption. `plain` draws it without the dot and the frame, inside another card. It is a button when it filters the list | A list page shows what needs you, what waits and what is next | `pages/Procurement.tsx` |
| `GroupHeader` | Block | The line that opens a group of rows: a coloured dot, the name, a hint and the row count | A list groups its rows (for example by next step) | `pages/Procurement.tsx` |
| `GroupLabel` | Block | A quiet capital label over one group of a hub (Off track, Position, Links) | A hub names its groups in the approved order | `pages/SafetySummary.tsx` |
| `TwoLineCell` | Block | The first cell of a row: a name over one grey line, each line cut to one row | A table cell holds a name and a small fact | `pages/Procurement.tsx` |
| `RecordNameCell` | Block | The first cell of a record list: the name first, the record code muted under it | A list row leads with a client or record name and has a code | `pages/incoming-payments/receiptColumns.tsx` |
| `OwnerCell` | Block | The person who owns a row: an avatar, the name and a grey line. `size="md"` gives the people-list size (larger avatar, medium-weight name) | A table cell shows who owns a row | `pages/Procurement.tsx` |
| `VarianceCell` | Block | An amount that is a difference, in equal-width digits. Below zero it takes the warning variance role | A table cell shows what is left, over or under | `pages/project-budget/BudgetBoard.tsx` |
| `ProgressCell` | Block | A small bar with its number, filled from the bar highlight roles | A table cell shows how much of a limit is used | `pages/project-budget/BudgetBoard.tsx` |
| `SettingsSection` | Block | One group of settings: a title and description on the frame, a notice line, and rows divided by a line in a white card | A group of related settings, inside `SettingsPage` | `pages/MaterialRequestSettings.tsx` |
| `SettingRow` | Block | One setting: label and help on the left, the field on the right, stacked on a phone | One setting inside a `SettingsSection` | `pages/MaterialRequestSettings.tsx` |
| `ListState` | Block | The loading, empty, partial and error states of a list or panel: a loading silhouette (lines, table, cards, detail, chart, rows, items, figure, bars), an empty state with an icon, text and one action, an error with a Retry button, and a quiet line for a read the role may not make | A screen waits for data, has none to show, or failed to read it. Use it in place of a spinner or a hand-written message | `pages/Companies.tsx` |
| `figures` | Block | The parts that show a number: a strip of figure tiles (`StatTiles`), a bordered description list for figures (`FigureFrame`), a scroll-aware chart label (`ChartFigureLabel`), a progress bar (`ProgressBar`), the scope that hides a figure with no value and reports it in one page line (`FigureScope`, `FigureHiddenLine`), the tax basis beside a money figure (`TaxBasisLabel`), the note that prices are withheld (`WithheldPrice`) and the chart colours (`chartTheme`). Import them from `@/src/components/blocks/figures` | A screen shows figures, a progress bar or a money figure with its tax basis | `pages/project-detail/ProjectDetailHeader.tsx` |
| `FormLines` | Block | The priced lines of a form dialog: one grid row per line under column headings from tablet width, a stack on a phone (with `FormLine` and `FormLineFigure`) | A form holds lines with a quantity, a price and an amount | `pages/sales-invoices/SalesInvoiceFormModal.tsx` |
| `DrawerSection` | Block | A titled group in a drawer body, divided from the next group by a line (with `DrawerTotals`, a right-aligned totals block) | The body of a `Drawer` holds more than one group, or money figures | `pages/sales-invoices/SalesInvoicePanelDrawer.tsx` |
| `DisclosurePanel` | Block | Native framed disclosures and an inline choice picker (`DisclosurePicker`) | A page offers secondary content or choices behind an expandable label | `pages/ProjectBudget.tsx` |
| `MenuOnDemand` | Block | The button of a menu that is repeated per row. It builds the real menu only when somebody opens it | A list repeats one menu on every row or card | `components/SalesKanbanBoard.tsx` |
| `Tooltip` | Block | A hover and keyboard-focus tooltip built on Base UI with an optional bold title | A compact label, icon or metric needs a short non-interactive explanation | `pages/ProcurementDetails.tsx` |
| `Avatar` | Block | A circular photo or initials badge in four sizes (`xs`, `sm`, `md`, `lg`), built on shadcn `Avatar` | A row, comment or header shows a person's picture or initials | `src/components/comments/CommentsSection.tsx` |
| `ViewToggle` | Block | A segmented pill strip or underlined tab strip (`tabs` or `toggle` semantics) with optional icons and count badges | A toolbar switches between views, stages or filter scopes | `pages/ApprovalsQueue.tsx` |
| `Tabs` | Block | A scrollable horizontal tab strip (`line` or `pill`) built on Base UI `Tabs` with overflow scroll buttons and edge fades | A page or record splits its content into named tab panels | `pages/Crews.tsx` |
| `Switch` | Block | An immediate on/off toggle built on Base UI `Switch` with 44 px coarse-pointer hit area | A setting takes effect as soon as the user toggles it | `pages/AdministrationFeatures.tsx` |
| `Checkbox` | Block | A checked, unchecked or mixed (`'mixed'`) checkbox built on Base UI `Checkbox`, icon-only or with inline copy | A form, filter or table row offers a boolean or select-all choice | `pages/Procurement.tsx` |
| `FileInput` | Block | A localized file picker that hides the native file input behind a shared button and chosen-file label | A form or dialog lets the user attach one or more files | `pages/ExpenseClaimNew.tsx` |
| `GateNotice` | Block | A readiness or separation-of-duties notice banner (`blocked` alert or `ready` advisory), full or inline | An action is withheld by a rule or ready to proceed | `pages/ProcurementDetails.tsx` |
| `TextLink` | Block | A quiet link inside a line of text: a native link with `to`, a button with `onClick`, in the link colour with an underline on hover | A sentence, a caption or a table row names a page to open or an action to run | `pages/dailySales/DailySales.tsx` |
| `ReasonLine` | Block | One quiet sentence with an information icon, an optional link and an optional close button | An action or a part of the page is missing and the person needs the cause: their role, the state of the record, or a setting and who owns it | `pages/work-order-detail/CloseoutSection.tsx` |
| `AttentionRow` | Block | A compact framed row pairing a person's details with a status or recovery action | An attention queue needs consistent rows with their actions | `pages/approvals/PushAttentionSection.tsx` |
| `SlideToConfirm` | Block | A slide that acts only when the thumb reaches the end, with a button for people who cannot slide | A phone act that a stray tap must not trigger, such as a clock-in | `src/components/my/ClockInForm.tsx` |
| `SelectableTile` | Block | A keyboard-accessible queue choice with an announced selected state | A queue opens the selected item beside or below its list | `pages/approvals/ApprovalQueue.tsx` |
| `InlinePreviewPanel` | Block | A framed surface for details revealed beneath a list row | A disclosure opens a record or approval preview in place | `pages/procurement/ProcurementListRow.tsx` |
| `DecisionNotice` | Block | An announced decision with its date or source and reason | A returned or withdrawn record explains the decision | `pages/quantityChanges/QuantityChangeDetail.tsx` |
| `ActiveContextFilter` | Block | An announced contextual filter value with its clear action | A list is scoped to a customer, project or other context | `pages/sales-invoices/SalesInvoicesFilters.tsx` |
| `FramedList` | Block | A divided list with a shared boundary | A short group of settings or record rows needs one frame | `pages/admin/OrderJobRolesSection.tsx` |
| `DecisionOutcomeBanner` | Block | An announced success line after a decision that names the item and the next one, with a dismiss action | A queue decision succeeds and one message must replace the toast | `pages/Approvals.tsx` |
| `decisionOutcomeContext` | Block | A context and `useDecisionSuccess` hook that route one decision message to the queue banner, or to a toast outside a queue | A decision component reports its success | `pages/approvals/ProcurementApprovalRow.tsx` |
| `StatusNotice` | Block | A framed plain, neutral, warning or error message with caller-controlled announcement semantics. `icon` takes an element and stands before the text. `title` is a bold line above the text. `end` holds a time or a button after the text | A status or error needs a short message and optional recovery action | `pages/project-budget/DistributionGrid.tsx` |
| `AccessDenied` | Block | A centred page-level access-denied or not-found card with a single Back action | A role reaches a page it cannot open or a record is missing | `src/components/finance/FinanceAccessDenied.tsx` |
| `HelpPopover` | Block | A `?` trigger button backed by shadcn `Popover` that opens a short explanation | A figure, column or setting needs an interactive help note | `pages/ExecutiveDashboard.tsx` |
| `ErrBanner` | Block | A destructive-tinted polite status banner with title, supporting line and optional action button | A recoverable problem (such as a returned submission) sits inline in the page flow | `pages/Timesheets.tsx` |
| `ReturnedBanner` | Block | A decision banner showing who returned or rejected a record, when, why and an optional follow-up action | A timesheet, expense, equipment usage or imprest record was returned or rejected | `pages/ExpenseClaimDetail.tsx` |
| `LateText` | Block | An overdue label in default foreground text, switching to emphasised destructive text only when marked | A list or dashboard shows how many days a record is overdue | `src/components/dashboard/hub/company/CompanyDashboard.tsx` |
| `LifecycleStepper` | Block | A stage progression strip (`inline` pips or scrollable `bar` steps) and detailed step cards (`LifecycleStepCard`) | A screen shows where a project, budget or procurement case sits in its lifecycle | `pages/ProcurementDetails.tsx` |
| `ApprovalChainStrip` | Block | Who approved a record, who it waits on and since when: one bar of steps, one folded line once everyone approved, and one line with “All steps” on a phone | A record or a queue preview shows an approval chain | `pages/MaterialRequestDetail.tsx` |
| `Funnel` | Block | A horizontally scrollable stage summary band with amounts, weighted figures and a shared-scale bar | A pipeline or dashboard summarizes totals across ordered stages | `pages/SalesPipeline.tsx` |
| `Kanban` | Block | A horizontal-scroll board wrapper with sticky-header `KanbanColumn` and activatable `KanbanCard` | A screen lets the user scan or move records across stage columns | `pages/SalesPipeline.tsx` |
| `KanbanStageIndicator` | Block | A mobile-only stage progress bar that highlights the visible column and jumps to any column on tap | A kanban board is shown on a phone viewport | `pages/SalesPipeline.tsx` |
| `ProjectNameLink` | Block | A link to a project record (with optional legal-name description) that falls back to plain text or an em-dash | A table cell, card or header displays a project name | `pages/Procurement.tsx` |
| `CompanyNameLink` | Block | A link to a company record built on `EntityNameLink`, with plain-text and em-dash fallbacks | A table cell or detail header displays a company name | `pages/ContactDetail.tsx` |
| `ContactNameLink` | Block | A link to a contact record built on `EntityNameLink`, with plain-text and em-dash fallbacks | A table cell or detail view displays a contact name | `pages/ContactDetail.tsx` |
| `EntityNameLink` | Block | A shared link affordance for an entity name with accessible open label and missing-target fallbacks | A typed entity-name link block points at a record route | `src/components/blocks/CompanyNameLink.tsx` |
| `RecordReference` | Block | A collapsed `Reference` disclosure that reveals raw system identifiers on demand | An admin screen needs to expose raw record IDs without putting them ahead of the name | `pages/AdminUsers.tsx` |
| `ReadState` | Block | A query-state wrapper that renders loading, retryable error (keeping loaded data), empty or loaded content | A screen renders data from a read query and must never treat failure as empty | `pages/MyHome.tsx` |
| `ApprovalRow` | Block | A single approval queue row with optional disclosure, avatar, title, subtitle, status and action controls | An approvals list shows submitted timesheets or requests awaiting a decision | `pages/ApprovalsQueue.tsx` |
| `DecisionBar` | Block | Places a selected item’s decision controls in a shared queue bar | A queue presents decisions for one selected item | `pages/Approvals.tsx` |
| `DecisionPopover` | Block | The small box a decision button opens, anchored to that button: an optional note for Approve, a required reason for Return and Reject | A single decision takes a note or a reason | `pages/approvals/ProcurementApprovalRow.tsx` |
| `IndividualDecisionNotice` | Block | Explains that decisions or purchase requests must be handled individually | A list does not offer a bulk decision | `pages/MaterialRequests.tsx` |
| `SelectionActionBar` | Block | Shows a selection summary and its actions in a shared bar | A list offers actions for selected records | `pages/Approvals.tsx` |
| `DecisionContextSummary` | Block | A bordered summary card showing record identity, formatted amount and optional consequence note | A confirmation or decision dialog needs the authoritative amount beside the action | `pages/ApprovalsQueue.tsx` |
| `Crossfade` | Block | A smooth overlap transition when a small icon or status indicator swaps between states | A status glyph changes in place without a blank frame | `src/components/panel/ActivityTrail.tsx` |
| `WhenNearViewport` | Block | An `IntersectionObserver` wrapper that mounts children once they approach the scroll viewport | A below-the-fold section defers its query until the user nears it | `pages/WorkOrderDetail.tsx` |
| `RowOpenControl` | Block | A full-width row opener that renders a native link when given an `href` or a button otherwise | A table or list row needs click-to-open with native middle-click and open-in-new-tab support | `pages/project-detail/WorkOrderPlanVsActual.tsx` |
| `OverlaySurface` | Block | Shared visual shell classes and backdrop styles for modal, sheet and viewer overlays | A dialog or viewer shares the standard scrim, container, header, body and footer look | `src/components/documents/DocumentViewer.tsx` |
| `FilterBar` | Block | A search input, segment/select filters, clear-all control and count that collapse into a drawer on narrow screens | A list surface needs search and secondary filters outside `ListPage` | `pages/MyTasks.tsx` |
| `MobileToolbarDisclosure` | Block | An inline collapsible toolbar panel built on Base UI `Collapsible` with Escape and outside-click dismissal | A narrow toolbar groups secondary filters or actions without clipping | `components/ProjectClassificationFilters.tsx` |
| `TimesheetGrid` | Block | A weekly project-by-day hours grid (read-only or editable) with a stacked phone layout below 768 px | A screen displays or edits a weekly timesheet | `pages/Timesheets.tsx` |
| `TaxRateFields` | Block | Nominal tax rate and tax base (DPP) inputs with validation and optional read-only project basis note | A form edits standalone tax rate and DPP fraction fields | `pages/sales-invoices/SalesInvoiceFormModal.tsx` |
| `dialogs` | Block | Confirmation and decision modals built on the library dialog (`ConfirmDialog`, `ReasonDialog`, `UnsavedChangesDialog`): desktop modal and phone bottom sheet, focus trap, Escape/scrim dismissal, destructive tone, required reason entry and unsaved-work warning | A user confirms a consequential action, enters a return/reject reason, or leaves a form with unsaved changes | `pages/MaterialRequestDetail.tsx` |

| `TextField` | Block | A labelled single-line field with validation and optional secret entry | A form collects short text | `pages/Companies.tsx` |
| `TextArea` | Block | A labelled multi-line field with validation | A form collects longer text | `pages/Companies.tsx` |
| `SelectField` | Block | A labelled native select with validation | A form offers a short fixed list | `pages/Companies.tsx` |
| `Combobox` | Block | A searchable picker with asynchronously loaded options. The chosen record keeps its distinguishing line in the field. Its intent and states are in [`record-selection.md`](ux/record-selection.md) | A form selects a record | `pages/MaterialRequestNew.tsx` |
| `DateField` | Block | A locale-aware date entry with a calendar | A form collects a date | `pages/Companies.tsx` |
| `TimeField` | Block | A locale-aware 24-hour time entry with a clock | A form collects a time | `pages/safetyDays/PermitsPart.tsx` |
| `MonthField` | Block | A locale-aware month entry with a month grid | A form collects a month | `pages/subcontractCertificates/SubcontractCertificates.tsx` |
| `FormDialog` | Block | A centred window with a title, a body that scrolls and buttons | A small form or table opens over its page | `pages/payment-requests/lists/NewListDialog.tsx` |
