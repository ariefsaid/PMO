# Stock and Equipment lists — feature floor and where each control lands (#3285)

Map: #3277 (rules 1–3, 10). Ticket: #3285. Base: `origin/batch/1201-hierarchy`.
Branch: `feat/3285-stock-equipment-lists`.

This is Phase A: the floor is written down, every control a Stock or Equipment list has today
is mapped to its place in the list block (#3278), and each page's config is expressed as data
(`pages/stock/stockLists.ts`, `pages/equipment/equipmentLists.ts`). Phase B is the move onto
the block itself.

**Rule 1 decides the shape.** A *collection* is a list whose rows open their own record; it
gets the whole block (header, summary strip, toolbar, body, pager). A *line list* holds rows
that belong to a parent (a status grid, a week grid, an approval group); it gets the table
only. A *tool* (a single-plan editor, an import wizard, a movement form) is not a list at all.
Every exception below names its reason, per the map's "missing control is either built or
written down as an exception".

## At a glance

| Page | Route | Kind | Block controls |
|---|---|---|---|
| Equipment — machines and today's status | `/equipment` | line list (status grid) | header only (count, Import, New equipment) |
| Equipment — Assets | `/equipment/assets` | collection | search, filter, sort, group, columns, views, export, import |
| Equipment — Availability | `/equipment/availability` | tool + line lists | header; two views as page views |
| Equipment — Hours log (usage) | `/equipment?view=hours` | line list (week grid) + approvals | table only |
| Equipment — Monthly plan | `/equipment-plans` | tool (one plan editor) | header, project/month pickers |
| Stock — On hand | `/stock` | collection | search (server), filter, sort, group, columns, views, export |
| Stock — Documents | `/stock/documents` | collection | search, filter, sort, group, columns, views, export |
| Stock — Ledger | `/stock/ledger` | collection | search, filter, sort, group, columns, views, export |
| Stock — Reorder | `/stock/reorder` | collection + editor panel | search, filter, sort, group, columns, views, export |
| Stock — At risk | `/stock/at-risk` | collection (report) | search, filter, sort, group, columns, views, export |
| Stock — Usage standards | `/stock/usage-standards` | collection | search, filter, sort, group, columns, views, export |
| Stock — Transfers | `/stock/transfers` | collection | search, filter (views), sort, group, columns, views, export |
| Stock — Opening history | `/stock/opening` | tool (import wizard) | header only |
| Stock — SPK transfer | `/stock/work-order-transfer` | tool (form) | header only |
| Equipment — Expiring documents | `/equipment/expiring` | moved out | #3275 (HR), not this ticket |

## Equipment

### `/equipment` — machines and today's status (`pages/equipment/EquipmentHome.tsx`)

**Today.** `ListPage` with the title "Equipment", a count of assets, and one primary action,
*New equipment* (create-gated on `equipmentAsset`), plus the bulk importer (#3268: outline
button *Import*, same template/preview/validation as Assets, visible only to a permitted
writer). A nav row of links: Hours log, Availability, Monthly equipment plan (feature + plan
on) or Turn on the monthly equipment plan (writer), Expiring documents, All equipment and
rental terms. Body: `MachineStatusSection` — one row per machine with today's status, a note
and a proof photo set in one step (a bulk write per day). First page only, with a status line
saying the rest are under Availability.

**Lands.** Header: title + count, *Import*, *New equipment* in the block header (icon + label,
#3270) and the Export & import menu holding Import. The nav row is a section link list and
stays as the page's own row above the body (it is navigation between pages, not a list
control). The body stays the status grid: **line list, table only** (rule 1).

**Exceptions.** No search, filter, sort, group, columns, saved views or export on this page:
the rows are a status editor keyed by machine for one day, and the machine register itself is
the Assets collection below, which carries the full baseline. The pager is replaced by the
existing "first N machines" line plus the link to Availability, unchanged.

### `/equipment/assets` — Assets (`pages/equipment/EquipmentAssets.tsx`)

**Today.** `ListPage` (title, exact count, primary group: *Import* outline button + *New
asset* filled). Body `DataTable`, columns Code (primary, row header), Name, Owned or rented,
Default unit, ERP reference. Row opens `/equipment/assets/:assetId`; row menu Edit / Archive /
Delete (permission-gated; archive over delete, 23503 → "in use"). Infinite paging with
*Load more*, `total`, truncated line at `LIST_LIMIT`, empty state with *New asset*. No search,
no filters, no export.

**Lands.** Block toolbar: search (code, name, ERP reference), + Add filter chips (Owned or
rented; Default unit), sort on every column (code, name, ownership, unit, reference), Group by
Owned or rented, Columns chooser (the five columns above), personal saved views, one Export &
import menu (Import = the same `EquipmentAssetImport`; Export = the five columns). Header keeps
*New asset* as the one primary action; Import moves into the menu. Body keeps the row menu and
the archive/delete dialogs.

**Exceptions.** None.

### `/equipment/availability` — Availability (`pages/equipment/EquipmentAvailability.tsx`)

**Today.** `ListPage` with one help control (what each status does to planning). One view
toggle: Equipment status | Rental invoice check (the second only for a role that may check).
Status view: the same `MachineStatusSection` with a date picker, previous/next equipment page,
and a "This month" section: metric interval (day/week/month), period from/to, the assets
included in the metrics, and a metrics table (machine, period, availability %, days available,
utilisation %, awaiting approval, unrecorded days), each figure red and labelled when under its
target. Writers get "Targets and hours" (a drawer: working hours per day, availability and
utilisation targets). Check view: `RentalInvoiceCheck` over the rented machines.

**Lands.** Header with the one help control; the two views become the block's view pills. The
metrics table is a **line list** (its rows are a machine's period, not a record) so it keeps
the table only, with the section controls above it. `RentalInvoiceCheck` is a tool view.

**Exceptions.** No search / filter chips / group / columns / saved views / export on this page:
it is a status editor plus a computed report bounded to the period chosen, and its one
"filter" is the period control that already scopes the figures. Written down, not dropped.

### `/equipment?view=hours` — Hours log (`pages/equipment/EquipmentUsage.tsx`)

**Today.** `ListPage` titled Hours log with a week stepper (previous / this week / next), an
equipment picker filter, a nav row, two tabs (My usage; Approvals for a reader who may view
usage). Log tab: a week grid (asset × project × day, plus fuel/trips lines opened under a row),
inline cell editing, Add row, Submit week, returned-entry banners, clash and over-24h warnings.
Approvals tab: submitted entries grouped by machine, each group with *Approve week*, a table of
date / project / logged by / quantity / fuel · trips / decision.

**Lands.** Header keeps the week stepper and equipment picker as the block's page controls; the
two tabs stay tabs (rule 10) and both bodies are **line lists** (a week grid and per-machine
approval groups), so table only.

**Exceptions.** No search / group / columns / saved views / export: the grid's columns are the
seven days of one week and its rows are the person's own entries; changing columns or grouping
would break the grid's only job. Approvals inherit the same. Written down.

### `/equipment-plans` — Monthly equipment plan (`pages/EquipmentPlans.tsx`)

**Today.** Back bar, `ListPage` with a help control, two pickers (Project, Month) and, for an
Admin, a link to Plan settings. Body: the one plan for that project and month — a line table
(description, work order, vendor, rate, amount, dates, actions) with per-line editing, Save
draft / Submit / Approve / Reject / Reopen, the waiting-for line and the month total.

**Lands.** Header with the project and month pickers (the block's filters slot), the plan
settings link in the record actions area. The plan body is a line list of one record.

**Exceptions.** No search / filter chips / sort / group / columns / saved views / export /
import: the page edits one plan, keyed by the two pickers; there is no collection here. Written
down.

## Stock

Shared: every `/stock` page draws `StockTabs` (On hand, Documents, Ledger, Reorder, Usage
standards, At risk, Transfers when two-step transfers are on, Setup for master-data writers)
and `StockFilters` as its filter row. In the block, `StockTabs` stays a section strip directly
under the header (sections, not list controls); `StockFilters`' children become the toolbar's
filter chips. `StockTabs` is hidden on `/stock/opening`.

### `/stock` — On hand (`pages/stock/StockOnHand.tsx`)

**Today.** `ListPage` whose title carries the balance count ("Showing 21 of 340 balances").
Primary: *Receive goods* (filled) + a *More movements* menu (transfer, issue, return, count,
adjustment, and the SPK transfer entry when the setting is on). `ProofChaseCard` above the
filters. Filters (all URL-owned, search debounced): warehouse (select), tag (select, only when
tags exist), search (server read), Below reorder (toggle: merges the reorder worklist), Include
zero (toggle), withheld-price notice when the reader may not see cost. Summary figures above
the table: value of shown balances, items, warehouses, central, site counts. Body: `DataTable`
with item (code + name + tag, sticky, links to the ledger), warehouse (code when names collide,
vendor suffix), quantity, and — per data — Free, Reserved, Average cost, Value; a restock
*Request* action per row in the below-level view, and a *Reserve* action when reservations are
on. Pager at the bottom (`page` in the URL) in the default view; the below-level view lists the
worklist merged into the balances. Mobile card rebuilt per row. Empty / error / too-many states.

**Lands.** Header: title + count, *Receive goods* primary, More movements in the record menu
(now the block's secondary actions). Summary strip: value of shown balances; the Central and Site
figures apply the warehouse-kind filter, the slots/warehouse figures apply the warehouse filter;
the item and warehouse counts are counts of what is already shown and do not filter. Toolbar:
search (server), view pills (All / Below reorder / With zero stock), + Add filter chips (Warehouse,
Tag, Warehouse kind), sort on every column the row carries (item, warehouse, quantity, average
cost, value), Group by Warehouse or Item, Columns chooser (the per-data set: free/reserved/cost
columns appear only when the server sends them), personal saved views, Export (the visible
columns), pager at the bottom. Row actions stay (Request, Reserve) as row-level actions.

**Exceptions.** No baseline control is missing. The two count figures (items, warehouses) do not
filter: each counts the rows the list is already showing, so narrowing by it would only repeat the
same number. The below-level view keeps its own read (it merges the worklist into the balances in
the browser) — the block's view pill switches it, no separate page.

### `/stock/documents` — Documents (`pages/stock/StockDocuments.tsx`)

**Today.** `ListPage` (title, count, primary *New document* menu: receive, transfer, issue,
return, count, adjustment, and the SPK transfer entry when the setting is on). `StockTabs`.
Filters (URL-owned): kind, status. Body `DataTable`: number (with kind beneath, links to the
document), status pill, warehouse (from → to, codes beneath when they differ from names),
project (hidden below md), date, by (hidden below lg). Newest movement first, same-day by
number. Cursor paging via *Load more*, count read separately (count unavailable state), failed
next page reported under the table. Empty / no-match states.

**Lands.** Header: title + count, *New document* primary with its kind menu. Toolbar: search
(document number; client-side over the loaded pages until the read gains a search arg — see
exceptions), view pills (All / Draft / Posted / Cancelled), + Add filter chips (Kind, Status,
Warehouse, Project), sort (number, status, warehouse, project, date, by), Group by Kind,
Columns chooser (number, status, warehouse, project, date, by), personal saved views, Export.

**Exceptions.** *Server search*: the documents read (`repositories.stock.documents.list`)
filters by kind/status/warehouse/project and cursors on `(created_at, id)`; it has no text
argument. Phase A leaves search client-side over the pages already loaded, with the block's
"showing n of N" telling the person the register is larger. Adding `p_search` (number, item
code) to the read is the follow-up; it is not a page defect.

### `/stock/ledger` — Ledger (`pages/stock/StockLedger.tsx`)

**Today.** `ListPage` (title, count when fully read). `StockTabs`. Filters (URL-owned): item,
warehouse, from, to, and a pin saying "one document" when the address carries `document`.
Body `DataTable` (built by `buildLedgerColumns`): occurred (with the posting day beneath when
different; a hidden `when` column for the export), document (number + kind + the actor under it
below 2xl), item (code, name, tag), warehouse, project (+ contract-line code), change, balance,
and per data Value change, Value balance; By on screen only from 2xl. Cursor paging, "end" line,
failed next page under the table. **Embedded mode** (`embedded` prop) renders the same body
without the page shell — used by the project Materials tab; it must keep working unchanged.

**Lands.** Header: title + count, Export. Toolbar: search (item code/name, document number —
client-side over loaded pages), + Add filter chips (Item, Warehouse, From, To, the pinned
document), sort (occurred, document, item, warehouse, project, change, balance, value change,
value balance, by), Group by Document kind or Warehouse, Columns chooser (including the
export-only `when` column), personal saved views. Embedded mode takes the block's embedded
variant; every control stays, the title shrinks.

**Exceptions.** *Server search*: the ledger read takes item/warehouse/project/document/from/to
and pages by cursor; no text argument. Client-side over the loaded pages, stated in "showing n
of N", with `p_search` on the read as the follow-up.

### `/stock/reorder` — Reorder (`pages/stock/StockReorder.tsx`)

**Today.** `ListPage` (title, worklist count). `StockTabs`. A read-only hint for a reader who
cannot edit. Worklist table: item (code + name, sticky), warehouse, on hand, level, order
quantity, and an actions column (Request purchase; Edit / Clear for a writer). Below it, the
level panel: item picker + warehouse select (both URL-owned), the current level, the suggestion
with its basis (usage, window, average daily, lead time, safety, cycle) or the
insufficient-history line, Accept / Edit / Set manually / Clear, the edit form with its
validation, clear confirmation, unsaved-changes guard.

**Lands.** Header: title + count, Export. Toolbar: search (item code/name), + Add filter chips
(Warehouse, Below level only is the page itself so no chip), sort (item, warehouse, on hand,
level, order quantity), Group by Warehouse, Columns chooser, personal saved views. The panel
stays a section under the list (it edits the reorder level of the picked item and warehouse)
with its two pickers as the block's page-level filters.

**Exceptions.** The panel's item/warehouse pickers are not list filters: they choose the record
being edited. The list keeps its own filter chips (Warehouse). Written down.

### `/stock/at-risk` — At risk (`pages/stock/StockAtRisk.tsx`)

**Today.** `ListPage` whose title carries the location count. `StockTabs`. Withheld-price
notice when cost is withheld. A scope line. Summary figures: total at risk, total held, how
many locations are exposed. Body `DataTable`: location (code + name, sticky), kind, project,
and — per data — Guard cover (money-free readers) or Stock value, Cover, At risk (money
readers). Rows arrive sorted worst first. Empty / error states.

**Lands.** Header: title + count, Export. Summary strip: the at-risk figure filters to exposed
locations, the held figure clears it. Toolbar: search (location code/name, project), + Add
filter chips (Kind, Project, Exposed only), sort (location, kind, project, stock value, cover,
at risk), Group by Project or Kind, Columns chooser, personal saved views.

**Exceptions.** None (the read is one bounded report; search runs over it).

### `/stock/usage-standards` — Usage standards (`pages/stock/UsageStandards.tsx`)

**Today.** `ListPage` with the one help control, count, primary *New standard*. `StockTabs`.
Filter row: item select, work unit text, Show archived checkbox (all URL-owned). Body
`DataTable`: item, per unit of work, contract line code, quantity, waste margin, matches now,
status; paged (`USAGE_STANDARDS_PAGE_SIZE`), row menu Edit / Archive / Restore, archive
confirmation, create/edit form modal.

**Lands.** Header: title + help, count, *New standard*. Toolbar: search (item code/name, work
unit, code prefix), + Add filter chips (Item, Work unit, Show archived), sort (item, unit,
prefix, quantity, margin, matches), Group by Work unit, Columns chooser, personal saved views,
Export.

**Exceptions.** *Server search*: the list read pages with `includeArchived`/item/workUnit; the
search is client-side over the current page until the read gains a text argument. "Showing n
of N" carries the page size, so the person is never told the list is smaller than it is.

### `/stock/transfers` — Transfers (`pages/stock/StockTransfers.tsx`)

**Today.** `PageHeader` with *Send* (when two-step transfers are on and the role is the real
one), `StockTabs`, and one table in three groups in the order a person acts: short (a received
transfer with an open shortfall), in transit, closed. Columns: transfer number (+ shortfall /
missing-proof flags), from, to, lines, sent, status. Row opens the transfer. Off state when the
setting is off.

**Lands.** Header: title + count, *Send transfer* primary, Export. Toolbar: search (transfer
number, warehouse names), view pills (All / Short / In transit / Closed — today's groups),
sort (number, from, to, lines, sent, status), Group by Status (default, keeping today's order),
Columns chooser, personal saved views. Body keeps one table.

**Exceptions.** None. The three groups are the default grouping, so nothing is lost when the
view pills replace the fixed grouping.

### `/stock/opening` — Opening history (`pages/stock/StockOpeningHistory.tsx`)

**Today.** `ListPage` with `StockTabs` hidden. For a warehouse writer: the template table with
*Download template*, the date field, the file chooser, the client-error table, the preview
table and closing balances, and *Load initial stock* with its blocker line. Loaded state points
to the ledger. Not-a-writer state.

**Lands.** Not a list: an import wizard. Header only; its inner tables are line lists of the
file being previewed.

**Exceptions.** No search / filter / sort / group / columns / saved views / export: it is a
one-file import with its own preview and confirm. Written down.

### `/stock/work-order-transfer` — SPK transfer (`pages/stock/StockWorkOrderTransfer.tsx`)

**Today.** A form (project, from/to work order, location, lines of item + quantity, note) with
validation against what the source work order holds, a confirm dialog, posting as one document
with two halves. Off state and view-as read-only state. Its detail page lists the two halves.

**Lands.** A tool; header only.

**Exceptions.** None of the block's controls apply: it creates one document, it does not list a
collection. Written down.

## Out of scope

- `/equipment/expiring` — Expiring documents moves to HR (#3275); this ticket neither wires it
  to the block nor changes it.
- Shared saved views (later, per the map); saved views here are personal.

## Where the config lives now

Phase A expressed each page's floor as a page-side config module. Phase B replaced that with the
list block's own props (#3278) — one config shape app-wide — so those modules and their duplicate
types were deleted, and every page now passes plain values:

- `pages/lists/ListFilterChips.tsx` — the shared `+ Add filter` chip builder (the reui `Filters`
  component) that every migrated page hands to `ListPage.filterBuilder`; a page supplies its field
  definitions as plain values and keeps the values in its own URL working set.
- `pages/stock/*.tsx` and `pages/equipment/EquipmentAssets.tsx` — each page passes `searchConfig`,
  `viewsConfig` (its named views), `filterBuilder` (its chip fields), `groupConfig`,
  `columnsConfig` (`useColumnVisibility`), `exportImport` (its `Column<Row>[]`, which carry
  `exportValue`), `showing`, and on Stock and Stock at risk a `summary` strip whose figures filter.
- Role-job tests, one per page, per job role (`*.jobrole.test.tsx`). In Phase A each pins the job as
  the page serves it today (it finds the record, narrows with the control that exists — the page's own
  select, search field or grouping — and does the job's action: opens the record, the ledger, the
  status). The half that needs the block — the search box on the collections that lack one, the
  `+ Add filter` chips, the Columns chooser and the Export & import menu — is added to these same
  tests in Phase B; a test cannot be green on a control the app does not render yet.

## Phase B — how each page moves onto the block

Waiting on #3278 (list block) and #3279 (record shell). The config already carries everything the
block asks for, so the move per page is wiring, not redesign:

1. Replace the page's `ListPage` + hand-built toolbar with the block, passing
   `STOCK_LISTS.<id>` / `EQUIPMENT_LISTS.<id>`, the rows, the `Column<Row>[]` the page already
   builds (they carry `exportValue`), and the page's own query state.
2. Search: on-hand keeps its server read (`p_search`, debounced through `useDebouncedUrlFilters`);
   the other three paged lists (documents, ledger, usage standards) search the loaded rows and say
   so in "showing n of N" until the read gains a text argument.
3. Filters keep their URL keys (`useUrlFilters` / `useDebouncedUrlFilters` stay the writers), so
   every current deep link still resolves; `presets` become view pills over the same keys.
4. Column chooser: the per-data columns (free, reserved, average cost, value, request, reserve;
   guard cover vs cost; the ledger's export-only `when`) stay in the list but render only when the
   data carries them — never a fabricated zero.
5. Export: the Export & import menu's Export uses the page's `Column<Row>[]` (with `exportValue`)
   and `exportEntity`; Import appears only where `importEntity` is set (Assets and the machines
   screen, both on the one `equipmentAsset` importer from #3268).
6. Every `exceptions` entry is rendered as the block's stated exception (a disabled control with
   its reason, or no control and the reason in the page's one help), never silently absent.
7. The role-job tests are the acceptance gate: they already sign in as each page's job role and find
   and narrow the list; Phase B adds the search box, the filter chips, the Columns chooser and the
   Export & import step to each of them as the page lands on the block.
