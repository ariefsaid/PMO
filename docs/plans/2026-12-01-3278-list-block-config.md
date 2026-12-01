# List block (#3278) — canonical config shape and rollout mapping

The assembled `ListPage` + `DataTable` + `useColumnVisibility` + `sortTableRows` API in
`pmo-portal/src/components/ui/` is the **one** list-block contract for every list page and
embedded record collection tab (#3277 rule 2).

Two provisional page-side config types were created during parallel phase-A rollout work before
`#3278` landed:

1. `pmo-portal/src/lib/collections/spec.ts` (`CollectionSpec<Row>`) on `origin/feat/3288-record-rollout`
2. `pmo-portal/src/lib/listBlockConfig.ts` (`DeliveryListConfig<Row>`) on `origin/feat/3284-delivery-lists`

Every field in both types has a direct 1:1 home in `ListPage` + `DataTable`. Phase B converts
callers to the `ListPage` props below and deletes both provisional files.

## 1. `CollectionSpec<Row>` (`src/lib/collections/spec.ts`) → `ListPage` + `DataTable`

| `CollectionSpec` field | Target in `#3278` list block | Notes |
| --- | --- | --- |
| `key` | `DataTable.tableId`, `useColumnVisibility(key, columns)` | Stable per-person, per-list persistence key (column widths & visibility) and saved-views namespace (#3280). |
| `title` | `ListPage.title` (+ `embedded` on record tabs) | Embedded mode renders a compact `h2` while keeping every header/toolbar/pager control. |
| `count(rows)` | `ListPage.count` and `ListPage.showing: { shown, total }` | Header count chip shows the scoped set; toolbar shows `"Showing n of N"`. |
| `search(row)` | Client predicate feeding `ListPage.searchConfig: { value, onChange, ariaLabel, placeholder }` | Page holds search text (or URL param) and filters rows before passing to `DataTable`. |
| `filters` (`CollectionFilter<Row>[]`) | `ListPage.filterBuilder` (or `ListPage.viewsConfig` for status pills) | Long option lists render as `+ Add filter` chips; short status-like lists render as view pills. |
| `sorts` (`CollectionSort<Row>[]`) | `DataTable` default sort (`Column.sortValue` / `exportValue` / `sortTableRows`), or controlled `sort` + `onSort` | Sorting is on by default for every data column; custom comparators use `sort` + `onSort` on `DataTable`. |
| `groups` (`CollectionGroup<Row>[]`) | `ListPage.groupConfig: { label, value, onChange, options, hidden }` + `DataTable.groupBy` | Renders between `+ Add filter` and `Columns`; hidden when no options are passed or on non-table layouts. |
| `columns` | `DataTable.columns` + `useColumnVisibility(key, columns)` → `ListPage.columnsConfig` & `DataTable.hiddenColumns` | Primary/identity columns stay locked; hide/show choice persists per person, per list. |
| `narrowCollection` / `groupCollection` | Page filter + `sortTableRows` + `DataTable.groupBy` | `DataTable` natively renders collapsible grouped sections via `groupBy` / `groupOrder` / `groupLabel`. |

## 2. `DeliveryListConfig<Row>` (`src/lib/listBlockConfig.ts`) → `ListPage` + `DataTable`

| `DeliveryListConfig` field | Target in `#3278` list block | Notes |
| --- | --- | --- |
| `key` | `DataTable.tableId`, `useColumnVisibility(key, columns)`, `searchConfig.searchSurface` | Single stable identity for widths, hidden columns, analytics, and saved views (#3280). |
| `title` | `ListPage.title` | Standalone `h1`, or `h2` when `embedded` is set. |
| `columns` | `DataTable.columns` + `useColumnVisibility(key, columns)` → `ListPage.columnsConfig` & `DataTable.hiddenColumns` | Export reuses the same column definitions (`exportValue`, `exportType`, `exportOnly`). |
| `filters` (`kind: 'pills'`) | `ListPage.viewsConfig: { options, value, onChange, ariaLabel, semantics }` | Rendered as the toolbar view-pill strip. |
| `filters` (`kind: 'select'`) | `ListPage.filterBuilder` | Rendered as `+ Add filter` removable chips + `Clear all`. |
| `views` (`ListViewDef[]`) | `ListPage.viewsConfig.options` (presets) + `ListPage.viewsConfig.savedViewsSlot` (#3280) | Presets live in `viewsConfig.options`; personal saved views plug into `savedViewsSlot`. |
| `sortKeys` (`ListSortDef<Row>[]`) | `DataTable` default sort (`Column.sortValue` / `sortTableRows`) or controlled `sort` + `onSort` | Client-paged lists sort the full filtered set with `sortTableRows` before slicing `pageRows`. |
| `groupBy` (`ListGroupDef<Row>[]`) | `ListPage.groupConfig` + `DataTable.groupBy` | Group selector sits between `+ Add filter` and `Columns`. |
| `export` (`{ entity, columns, scope }`) | `ListPage.exportImport: { label?, icon?, open?, onOpenChange?, content }` | Outlined icon + visible label button in the header (#3270); moves into `Options` on narrow viewports. |
| `search` (`{ server, missingRead }`) | `ListPage.searchConfig` | Works identically for server-filtered and client-filtered reads. |
| `exceptions` | `ListPage.help` or `ListPage.banner` (where user-facing) and ticket/spec notes | Missing baseline controls remain explicitly documented per map #3277 rule 3. |
| `sortRows` / `groupRows` / `filterRows` | `sortTableRows` + `DataTable.groupBy` + page filter state | Delete `src/lib/listBlockConfig.ts` once `#3284` phase B migrates onto `ListPage`. |

## Reference implementation

- `pmo-portal/pages/Projects.tsx` + `pmo-portal/pages/projects/ProjectsToolbar.tsx` + `pmo-portal/pages/projects/projectTableColumns.tsx`
- Header: title + count, layout switch (`Table / Cards / Calendar / Board`), `Export & import` (outlined icon + label), primary `New project`
- Toolbar: search, view pills (`All / My Projects / Ongoing / Completed / At risk`), `+ Add filter`, `Group` (`None / Status / PM / Client`), `Columns`, `"Showing n of N"`
- Body: `DataTable` with default sortable headers, no controls above the headers, bottom `PaginationFooter`
