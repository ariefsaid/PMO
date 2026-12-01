/**
 * The Stock module's lists as data (#3285 Phase A): every collection's search, filters, sort
 * keys, group options, column keys, presets and export entity, plus every page that is not a
 * collection with the reason each baseline control does not apply.
 *
 * The floor these mirror is `docs/plans/2026-12-01-3285-stock-equipment-floor.md`. Nothing a
 * page does today may disappear here: `stockLists.test.ts` walks the floor, and
 * `missingBaseline` fails any list that drops a control without stating it.
 */
import {
  compareCode, compareNumbers, compareText, searchText,
  type ListDefinition,
} from '@/src/lib/lists/listDefinition';
import type { StockAtRiskRow, StockLedgerRow, StockOnHandRow } from '@/src/lib/db/stockReports';
import type { BelowReorderRow } from '@/src/lib/db/stockReorder';
import type { StockDocumentListRow } from '@/src/lib/db/stockDocuments';
import type { UsageStandardRow } from '@/src/lib/db/usageStandards';
import type { StockTransfer } from '@/src/lib/db/stockTransfers';

/** The document kinds the register holds, in the order the New document menu offers them. */
export const DOCUMENT_KINDS = ['receive', 'transfer', 'issue', 'return', 'adjustment', 'count', 'opening'] as const;
/** The states a document is in; the register's filter chips. */
export const DOCUMENT_STATUSES = [
  { value: 'Draft', labelKey: 'status:stockDocument.draft' },
  { value: 'Posted', labelKey: 'status:stockDocument.posted' },
  { value: 'Cancelled', labelKey: 'status:stockDocument.cancelled' },
] as const;

/** Rule 1's three-way split, per page of this ticket. */
export const STOCK_PAGE_KINDS = {
  onHand: 'collection',
  documents: 'collection',
  ledger: 'collection',
  reorder: 'collection',
  atRisk: 'collection',
  usageStandards: 'collection',
  transfers: 'collection',
  opening: 'tool',
  workOrderTransfer: 'tool',
} as const;

const ON_HAND: ListDefinition<StockOnHandRow> = {
  id: 'stock-on-hand',
  route: '/stock',
  titleKey: 'stock:onHand.title',
  kind: 'collection',
  search: {
    placeholderKey: 'stock:onHand.filters.search',
    // The balances read takes the text (`get_stock_on_hand_page.p_search`) and pages on it.
    serverSide: true,
    text: (r) => searchText(r.itemCode, r.itemName, r.tagName, r.warehouseName, r.warehouseCode),
  },
  filters: [
    {
      key: 'warehouse', urlKey: 'warehouse', labelKey: 'stock:onHand.filters.warehouse', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.warehouseId === value,
    },
    {
      key: 'tag', urlKey: 'tag', labelKey: 'stock:onHand.filters.tag', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.tagName === value,
    },
    {
      // The summary strip's Central and Site figures apply this one, so a figure click narrows the same list.
      key: 'kind', urlKey: 'kind', labelKey: 'stock:onHand.columns.warehouse', kind: 'select',
      options: (['central', 'site', 'yard', 'staging', 'vendor'] as const).map((k) => ({ value: k, labelKey: `stock:setup.kinds.${k}` })),
      matches: (r, value) => r.warehouseKind === value,
    },
  ],
  // Today's two checkboxes are named views, not chips: each one changes the read itself.
  presets: [
    { key: 'belowReorder', labelKey: 'stock:onHand.filters.belowReorder' },
    { key: 'includeZero', labelKey: 'stock:onHand.filters.includeZero' },
  ],
  sorts: [
    { key: 'item', labelKey: 'stock:onHand.columns.item', compare: (a, b) => compareCode(a.itemCode, b.itemCode) || compareText(a.itemName, b.itemName) },
    { key: 'warehouse', labelKey: 'stock:onHand.columns.warehouse', compare: (a, b) => compareText(a.warehouseName, b.warehouseName) || compareCode(a.warehouseCode, b.warehouseCode) },
    { key: 'quantity', labelKey: 'stock:onHand.columns.quantity', compare: (a, b) => compareNumbers(a.qtyOnHand, b.qtyOnHand) },
    { key: 'avgCost', labelKey: 'stock:onHand.columns.avgCost', compare: (a, b) => compareNumbers(a.avgCost, b.avgCost) },
    { key: 'value', labelKey: 'stock:onHand.columns.value', compare: (a, b) => compareNumbers(a.valueOnHand, b.valueOnHand) },
  ],
  defaultSort: 'item',
  groups: [
    { key: 'warehouse', labelKey: 'stock:onHand.columns.warehouse', of: (r) => r.warehouseName },
  ],
  // Free and Reserved sort with the block once its row carries the reservations figure; the read
  // that supplies them (`useFreeReserved`) is per page, not per row, today.
  columns: ['item', 'warehouse', 'quantity', 'free', 'reserved', 'avgCost', 'value', 'request', 'reserve'],
  layouts: ['table'],
  exportEntity: 'Stock on hand',
  importEntity: null,
  exceptions: [],
};

const DOCUMENTS: ListDefinition<StockDocumentListRow> = {
  id: 'stock-documents',
  route: '/stock/documents',
  titleKey: 'stock:documents.title',
  kind: 'collection',
  search: {
    placeholderKey: 'stock:documents.search',
    // The register reads by kind/status/warehouse/project with a (created_at, id) cursor; no text argument yet.
    serverSide: false,
    text: (r) => searchText(r.number, r.kind, r.warehouse?.name, r.warehouse?.code, r.to_warehouse?.name, r.project?.name),
  },
  filters: [
    {
      key: 'kind', urlKey: 'kind', labelKey: 'stock:documents.filters.kind', kind: 'select',
      options: DOCUMENT_KINDS.map((k) => ({ value: k, labelKey: `stock:kinds.${k}` })),
      matches: (r, value) => r.kind === value,
    },
    {
      key: 'status', urlKey: 'status', labelKey: 'stock:documents.filters.status', kind: 'select',
      options: DOCUMENT_STATUSES,
      matches: (r, value) => r.status === value,
    },
    {
      key: 'warehouse', urlKey: 'warehouse', labelKey: 'stock:documents.columns.warehouse', kind: 'select', optionsFromData: true,
      // Both ends of a transfer: a document whose warehouse or destination is the chosen store.
      matches: (r, value) => r.warehouse_id === value || r.to_warehouse_id === value,
    },
    {
      key: 'project', urlKey: 'project', labelKey: 'stock:documents.columns.project', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.project?.name === value,
    },
  ],
  presets: [],
  sorts: [
    { key: 'number', labelKey: 'stock:documents.columns.number', compare: (a, b) => compareCode(b.number ?? '', a.number ?? '') },
    { key: 'status', labelKey: 'stock:documents.columns.status', compare: (a, b) => compareText(a.status, b.status) },
    { key: 'warehouse', labelKey: 'stock:documents.columns.warehouse', compare: (a, b) => compareText(a.warehouse?.name ?? '', b.warehouse?.name ?? '') },
    { key: 'project', labelKey: 'stock:documents.columns.project', compare: (a, b) => compareText(a.project?.name ?? '', b.project?.name ?? '') },
    { key: 'date', labelKey: 'stock:documents.columns.date', compare: (a, b) => compareText(b.occurred_on ?? '', a.occurred_on ?? '') },
    { key: 'by', labelKey: 'stock:documents.columns.by', compare: (a, b) => compareText(a.author?.full_name ?? '', b.author?.full_name ?? '') },
  ],
  defaultSort: 'date',
  groups: [
    { key: 'kind', labelKey: 'stock:documents.filters.kind', of: (r) => r.kind, order: DOCUMENT_KINDS },
  ],
  columns: ['number', 'status', 'warehouse', 'project', 'date', 'by'],
  layouts: ['table', 'cards'],
  exportEntity: 'Stock documents',
  importEntity: null,
  exceptions: [
    {
      control: 'search',
      reason: 'The register read has no text argument: search reads the pages already loaded and the block says "showing n of N", so the person is never told a larger register is smaller. Adding p_search (document number, item code) to the read is the follow-up.',
    },
  ],
};

const LEDGER: ListDefinition<StockLedgerRow> = {
  id: 'stock-ledger',
  route: '/stock/ledger',
  titleKey: 'stock:ledger.title',
  kind: 'collection',
  search: {
    placeholderKey: 'stock:ledger.columns.document',
    serverSide: false,
    text: (r) => searchText(r.documentNumber, r.itemCode, r.itemName, r.warehouseCode, r.projectName, r.boqItemCode, r.actorName),
  },
  filters: [
    {
      key: 'item', urlKey: 'item', labelKey: 'stock:ledger.filters.item', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.itemId === value,
    },
    {
      key: 'warehouse', urlKey: 'warehouse', labelKey: 'stock:ledger.filters.warehouse', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.warehouseId === value,
    },
    { key: 'from', urlKey: 'from', labelKey: 'stock:ledger.filters.from', kind: 'range', appliesTo: 'read' },
    { key: 'to', urlKey: 'to', labelKey: 'stock:ledger.filters.to', kind: 'range', appliesTo: 'read' },
    {
      key: 'document', urlKey: 'document', labelKey: 'stock:ledger.filters.oneDocument', kind: 'toggle',
      matches: (r, value) => r.documentId === value,
    },
  ],
  presets: [],
  sorts: [
    { key: 'occurred', labelKey: 'stock:ledger.columns.occurred', compare: (a, b) => compareText(b.occurredOn, a.occurredOn) || compareNumbers(b.seq, a.seq) },
    { key: 'doc', labelKey: 'stock:ledger.columns.document', compare: (a, b) => compareCode(a.documentNumber, b.documentNumber) },
    { key: 'item', labelKey: 'stock:ledger.columns.item', compare: (a, b) => compareCode(a.itemCode, b.itemCode) },
    { key: 'warehouse', labelKey: 'stock:ledger.columns.warehouse', compare: (a, b) => compareCode(a.warehouseCode, b.warehouseCode) },
    { key: 'project', labelKey: 'stock:ledger.columns.project', compare: (a, b) => compareText(a.projectName ?? '', b.projectName ?? '') },
    { key: 'delta', labelKey: 'stock:ledger.columns.change', compare: (a, b) => compareNumbers(a.qtyDelta, b.qtyDelta) },
    { key: 'after', labelKey: 'stock:ledger.columns.balance', compare: (a, b) => compareNumbers(a.qtyAfter, b.qtyAfter) },
    { key: 'vdelta', labelKey: 'stock:ledger.columns.valueChange', compare: (a, b) => compareNumbers(a.valueDelta, b.valueDelta) },
    { key: 'vafter', labelKey: 'stock:ledger.columns.valueBalance', compare: (a, b) => compareNumbers(a.valueAfter, b.valueAfter) },
    { key: 'actor', labelKey: 'stock:ledger.columns.by', compare: (a, b) => compareText(a.actorName ?? '', b.actorName ?? '') },
  ],
  defaultSort: 'occurred',
  groups: [
    { key: 'kind', labelKey: 'stock:documents.filters.kind', of: (r) => r.kind, order: DOCUMENT_KINDS },
    { key: 'warehouse', labelKey: 'stock:ledger.columns.warehouse', of: (r) => r.warehouseCode },
  ],
  // `when` is the export-only posting day; it is a column of the spreadsheet, never a column on screen.
  columns: ['occurred', 'when', 'doc', 'item', 'warehouse', 'project', 'delta', 'after', 'vdelta', 'vafter', 'actor'],
  layouts: ['table'],
  exportEntity: 'Stock ledger',
  importEntity: null,
  exceptions: [
    {
      control: 'search',
      reason: 'The trace read takes item/warehouse/project/document/from/to and pages by sequence; no text argument. Search reads the loaded trace and the block states "showing n of N"; p_search on the read is the follow-up.',
    },
  ],
};

const REORDER: ListDefinition<BelowReorderRow> = {
  id: 'stock-reorder',
  route: '/stock/reorder',
  titleKey: 'stock:reorder.worklist.title',
  kind: 'collection',
  search: {
    placeholderKey: 'stock:reorder.worklist.columns.item',
    serverSide: false,
    text: (r) => searchText(r.itemCode, r.itemName, r.warehouseCode, r.tagName),
  },
  filters: [
    {
      key: 'warehouse', urlKey: 'warehouse', labelKey: 'stock:reorder.worklist.columns.warehouse', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.warehouseId === value,
    },
  ],
  presets: [],
  sorts: [
    { key: 'item', labelKey: 'stock:reorder.worklist.columns.item', compare: (a, b) => compareCode(a.itemCode, b.itemCode) },
    { key: 'warehouse', labelKey: 'stock:reorder.worklist.columns.warehouse', compare: (a, b) => compareCode(a.warehouseCode, b.warehouseCode) },
    { key: 'onHand', labelKey: 'stock:reorder.worklist.columns.onHand', compare: (a, b) => compareNumbers(a.qtyOnHand, b.qtyOnHand) },
    { key: 'level', labelKey: 'stock:reorder.worklist.columns.level', compare: (a, b) => compareNumbers(a.reorderLevel, b.reorderLevel) },
    { key: 'qty', labelKey: 'stock:reorder.worklist.columns.orderQuantity', compare: (a, b) => compareNumbers(a.reorderQuantity, b.reorderQuantity) },
  ],
  defaultSort: 'item',
  groups: [
    { key: 'warehouse', labelKey: 'stock:reorder.worklist.columns.warehouse', of: (r) => r.warehouseCode },
  ],
  columns: ['item', 'warehouse', 'onHand', 'level', 'qty', 'actions'],
  layouts: ['table'],
  exportEntity: 'Reorder worklist',
  importEntity: null,
  exceptions: [],
};

const AT_RISK: ListDefinition<StockAtRiskRow> = {
  id: 'stock-at-risk',
  route: '/stock/at-risk',
  titleKey: 'stock:atRisk.title',
  kind: 'collection',
  search: {
    placeholderKey: 'stock:atRisk.columns.location',
    serverSide: false,
    text: (r) => searchText(r.warehouseCode, r.warehouseName, r.projectName),
  },
  filters: [
    {
      key: 'kind', urlKey: 'kind', labelKey: 'stock:atRisk.columns.kind', kind: 'select',
      options: (['central', 'site', 'yard', 'staging'] as const).map((k) => ({ value: k, labelKey: `stock:setup.kinds.${k}` })),
      matches: (r, value) => r.warehouseKind === value,
    },
    {
      key: 'project', urlKey: 'project', labelKey: 'stock:atRisk.columns.project', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.projectName === value,
    },
    {
      // The summary strip's "exposed" figure is the same narrowing, so the chip and the figure agree.
      key: 'exposed', urlKey: 'exposed', labelKey: 'stock:atRisk.columns.atRisk', kind: 'toggle',
      matches: (r, value) => value !== '1' || (r.atRisk !== undefined && /[1-9]/.test(r.atRisk)),
    },
  ],
  presets: [],
  sorts: [
    { key: 'location', labelKey: 'stock:atRisk.columns.location', compare: (a, b) => compareCode(a.warehouseCode, b.warehouseCode) },
    { key: 'kind', labelKey: 'stock:atRisk.columns.kind', compare: (a, b) => compareText(a.warehouseKind, b.warehouseKind) },
    { key: 'project', labelKey: 'stock:atRisk.columns.project', compare: (a, b) => compareText(a.projectName ?? '', b.projectName ?? '') },
    { key: 'stockValue', labelKey: 'stock:atRisk.columns.stockValue', compare: (a, b) => compareNumbers(a.stockValue, b.stockValue) },
    { key: 'cover', labelKey: 'stock:atRisk.columns.cover', compare: (a, b) => compareNumbers(a.coverValue, b.coverValue) },
    // The read's own order: worst exposure first, so opening the page needs no click.
    { key: 'atRisk', labelKey: 'stock:atRisk.columns.atRisk', compare: (a, b) => compareNumbers(b.atRisk, a.atRisk) },
  ],
  defaultSort: 'atRisk',
  groups: [
    { key: 'project', labelKey: 'stock:atRisk.columns.project', of: (r) => r.projectName ?? '' },
  ],
  columns: ['location', 'kind', 'project', 'guardCover', 'stockValue', 'cover', 'atRisk'],
  layouts: ['table'],
  exportEntity: 'Stock at risk',
  importEntity: null,
  exceptions: [],
};

const USAGE_STANDARDS: ListDefinition<UsageStandardRow> = {
  id: 'stock-usage-standards',
  route: '/stock/usage-standards',
  titleKey: 'usageStandards:title',
  kind: 'collection',
  search: {
    placeholderKey: 'usageStandards:filters.item',
    // The list read pages by page size; it takes no text argument yet.
    serverSide: false,
    text: (r) => searchText(r.workUnit, r.boqCodePrefix),
  },
  filters: [
    {
      key: 'item', urlKey: 'item', labelKey: 'usageStandards:filters.item', kind: 'select', optionsFromData: true,
      matches: (r, value) => r.itemId === value,
    },
    { key: 'unit', urlKey: 'unit', labelKey: 'usageStandards:filters.workUnit', kind: 'text', matches: (r, value) => r.workUnit.toLowerCase().includes(value.toLowerCase()) },
    {
      // The read decides this one (`includeArchived`): an archived standard is never in the list unless asked for.
      key: 'archived', urlKey: 'archived', labelKey: 'usageStandards:filters.showArchived', kind: 'toggle', appliesTo: 'read',
    },
  ],
  presets: [],
  sorts: [
    { key: 'item', labelKey: 'usageStandards:columns.item', compare: (a, b) => compareText(a.itemId, b.itemId) },
    { key: 'unit', labelKey: 'usageStandards:columns.workUnit', compare: (a, b) => compareText(a.workUnit, b.workUnit) },
    { key: 'prefix', labelKey: 'usageStandards:columns.prefix', compare: (a, b) => compareText(a.boqCodePrefix ?? '', b.boqCodePrefix ?? '') },
    { key: 'qty', labelKey: 'usageStandards:columns.qty', compare: (a, b) => compareNumbers(a.qtyPerUnit, b.qtyPerUnit) },
    { key: 'margin', labelKey: 'usageStandards:columns.margin', compare: (a, b) => compareNumbers(a.marginPct, b.marginPct) },
  ],
  defaultSort: 'item',
  groups: [
    { key: 'unit', labelKey: 'usageStandards:columns.workUnit', of: (r) => r.workUnit },
  ],
  columns: ['item', 'unit', 'prefix', 'qty', 'margin', 'matches', 'status'],
  layouts: ['table'],
  exportEntity: 'Usage standards',
  importEntity: null,
  exceptions: [
    {
      control: 'search',
      reason: 'The list read pages by USAGE_STANDARDS_PAGE_SIZE with item/work-unit/archived filters and takes no text argument. Search reads the loaded page and "showing n of N" says so; a text argument on the read is the follow-up.',
    },
  ],
};

const TRANSFERS: ListDefinition<StockTransfer> = {
  id: 'stock-transfers',
  route: '/stock/transfers',
  titleKey: 'stock:transfers.title',
  kind: 'collection',
  search: {
    placeholderKey: 'stock:transfers.columns.transfer',
    serverSide: false,
    text: (r) => searchText(r.number, r.fromWarehouseName, r.toWarehouseName),
  },
  filters: [
    {
      key: 'status', urlKey: 'status', labelKey: 'stock:receiving.status', kind: 'select',
      options: (['Received', 'Sent', 'Closed', 'Cancelled'] as const).map((s) => ({ value: s, labelKey: `stock:transfers.status.${s}` })),
      matches: (r, value) => r.status === value,
    },
  ],
  presets: [
    { key: 'short', labelKey: 'stock:transfers.groups.short' },
    { key: 'inTransit', labelKey: 'stock:transfers.groups.inTransit' },
    { key: 'closed', labelKey: 'stock:transfers.groups.closed' },
  ],
  sorts: [
    { key: 'number', labelKey: 'stock:transfers.columns.transfer', compare: (a, b) => compareCode(a.number, b.number) },
    { key: 'from', labelKey: 'stock:transfers.print.from', compare: (a, b) => compareText(a.fromWarehouseName ?? a.fromWarehouseId, b.fromWarehouseName ?? b.fromWarehouseId) },
    { key: 'to', labelKey: 'stock:transfers.print.to', compare: (a, b) => compareText(a.toWarehouseName ?? a.toWarehouseId, b.toWarehouseName ?? b.toWarehouseId) },
    { key: 'lines', labelKey: 'stock:transfers.lines', compare: (a, b) => compareNumbers(a.lines.length, b.lines.length) },
    { key: 'sent', labelKey: 'stock:transfers.columns.sent', compare: (a, b) => compareText(b.sentAt, a.sentAt) },
    { key: 'status', labelKey: 'stock:receiving.status', compare: (a, b) => compareText(a.status, b.status) },
  ],
  defaultSort: 'sent',
  groups: [
    {
      // Today's three groups, in the order a person acts on them: a shortfall waits for a decision.
      key: 'urgency',
      labelKey: 'stock:receiving.status',
      of: (r) => (r.status === 'Received' ? 'short' : r.status === 'Sent' ? 'inTransit' : 'closed'),
      order: ['short', 'inTransit', 'closed'],
    },
  ],
  columns: ['number', 'from', 'to', 'lines', 'sent', 'status'],
  layouts: ['table', 'cards'],
  exportEntity: 'Stock transfers',
  importEntity: null,
  exceptions: [],
};

/** `/stock/opening` — a one-file import wizard whose inner tables preview the file; not a list. */
const OPENING: ListDefinition<never> = {
  id: 'stock-opening',
  route: '/stock/opening',
  titleKey: 'stock:opening.title',
  kind: 'tool',
  search: null,
  filters: [],
  presets: [],
  sorts: [],
  defaultSort: '',
  groups: [],
  columns: [],
  layouts: ['table'],
  exportEntity: null,
  importEntity: 'stockOpening',
  exceptions: [
    { control: 'search', reason: 'One file is previewed and confirmed; there is no set of records to search.' },
    { control: 'filter', reason: 'The date and the file are the page’s inputs, not filters over a list.' },
    { control: 'sort', reason: 'Preview rows read in file order, so the person can compare them with the spreadsheet.' },
    { control: 'group', reason: 'The preview is one flat file; closing balances are already grouped by location and item.' },
    { control: 'columns', reason: 'The preview’s columns are the template’s columns; hiding one would hide what is being loaded.' },
    { control: 'savedViews', reason: 'The page is a tool, not a collection.' },
    { control: 'export', reason: 'It exports the blank template (the download), never a table of rows.' },
  ],
};

/** `/stock/work-order-transfer` — moves leftover stock between two work orders as one document; a form. */
const WORK_ORDER_TRANSFER: ListDefinition<never> = {
  id: 'stock-work-order-transfer',
  route: '/stock/work-order-transfer',
  titleKey: 'stock:workOrderTransfer.title',
  kind: 'tool',
  search: null,
  filters: [],
  presets: [],
  sorts: [],
  defaultSort: '',
  groups: [],
  columns: [],
  layouts: ['table'],
  exportEntity: null,
  importEntity: null,
  exceptions: [
    { control: 'search', reason: 'The page creates one transfer; the pickers search the item and work-order lists themselves.' },
    { control: 'filter', reason: 'Project, from/to work order and location choose what is being moved, not which rows are shown.' },
    { control: 'sort', reason: 'Lines are typed in the order the person adds them.' },
    { control: 'group', reason: 'One document with one set of lines.' },
    { control: 'columns', reason: 'The form’s fields are the document’s fields.' },
    { control: 'savedViews', reason: 'The page is a tool, not a collection.' },
    { control: 'export', reason: 'The posted document is printed from its detail page, not exported as a list.' },
  ],
};

/** Every Stock page this ticket owns, by id, so a page cannot quietly leave the map. */
export const STOCK_LISTS = {
  onHand: ON_HAND,
  documents: DOCUMENTS,
  ledger: LEDGER,
  reorder: REORDER,
  atRisk: AT_RISK,
  usageStandards: USAGE_STANDARDS,
  transfers: TRANSFERS,
  opening: OPENING,
  workOrderTransfer: WORK_ORDER_TRANSFER,
} as const;
