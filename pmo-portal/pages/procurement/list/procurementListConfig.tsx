import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import { withCurrencyColumn } from '@/src/components/export';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { externalRefsOf, type ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import type { DeliveryListConfig, ListFilterOption, ListGroupDef, ListSortDef } from '@/src/lib/listBlockConfig';

/**
 * `/procurement`'s half of the list block (#3277 rule 2, #3284 phase A).
 *
 * The TABLE columns stay in `ProcurementBlock` — that block is shared with the project tab (#3283) and its
 * widths, money column and stage cell are tuned there. What the page alone knows lives here: the export's
 * columns, the filters derived from the loaded rows, the view pills, the sort keys, the group options and the
 * exceptions. One description, so the block's Export & import menu and its Columns/Sort controls cannot drift
 * from each other.
 */

/** The page's status segments, in the order it offers them. */
export const PROCUREMENT_STATUS_FILTERS = ['All', 'Needs approval', 'Open', 'Ordered', 'Vendor Invoiced', 'Paid'] as const;
export type ProcurementStatusFilter = (typeof PROCUREMENT_STATUS_FILTERS)[number];

export const UNCATEGORIZED = 'none';

/** The list renders through ProcurementBlock; these columns only describe the export, so they carry no cell. */
const noCell = () => null;

function distinctOptions(entries: Array<{ value: string | null; label: string | null | undefined }>): ListFilterOption[] {
  const options = new Map<string, string>();
  for (const entry of entries) {
    if (entry.value && entry.label) options.set(entry.value, entry.label);
  }
  return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The export's columns: the same facts the table shows, in the same order (money keeps its own currency column). */
export function procurementExportColumns(
  t: TFunction,
  statusName: (status: string) => string,
  maySeePrices: boolean,
): Column<ProcurementWithRefs>[] {
  return [
    ...withCurrencyColumn<ProcurementWithRefs>([
      { key: 'request', header: t('column.procurement', 'Procurement'), cell: noCell, exportValue: (row) => row.title },
      { key: 'project', header: t('column.project', 'Project'), cell: noCell, exportValue: (row) => row.project?.name ?? '' },
      { key: 'requester', header: t('column.raisedBy', 'Raised by'), cell: noCell, exportValue: (row) => row.requested_by?.full_name ?? '' },
      ...(maySeePrices ? [{ key: 'value', header: t('column.value', 'Value'), align: 'num' as const, cell: noCell, exportValue: (row: ProcurementWithRefs) => row.total_value }] : []),
      { key: 'lifecycle', header: t('column.lifecycle', 'Lifecycle'), cell: noCell, exportValue: (row) => statusName(row.status as ProcurementStatus) },
      { key: 'status', header: t('column.status', 'Status'), cell: noCell, exportValue: (row) => statusName(row.status as ProcurementStatus) },
    ], 'value', (row) => row.currency),
    { key: 'external-refs', header: t('column.externalReferences', 'External references'), cell: noCell, exportValue: (row) => externalRefsOf(row).join(', ') },
  ];
}

/** The comparisons the block's header sort applies (the block keeps its own in-table sort for now). */
export function procurementSortKeys(t: TFunction): ListSortDef<ProcurementWithRefs>[] {
  const text = (a: string, b: string) => a.localeCompare(b);
  const money = (row: ProcurementWithRefs) => row.total_value ?? 0;
  return [
    { key: 'title', label: t('column.procurement', 'Procurement'), compare: (a, b) => text(a.title, b.title) },
    { key: 'project', label: t('column.project', 'Project'), compare: (a, b) => text(a.project ? projectDisplayName(a.project) : '', b.project ? projectDisplayName(b.project) : '') },
    { key: 'owner', label: t('column.raisedBy', 'Raised by'), compare: (a, b) => text(a.requested_by?.full_name ?? '', b.requested_by?.full_name ?? '') },
    { key: 'value', label: t('column.value', 'Value'), compare: (a, b) => money(a) - money(b) },
    { key: 'status', label: t('column.status', 'Status'), compare: (a, b) => text(a.status, b.status) },
    { key: 'updated', label: t('list.updated', 'Updated'), compare: (a, b) => a.updated_at.localeCompare(b.updated_at) },
  ];
}

export function procurementGroupOptions(t: TFunction, tProcurement: TFunction): ListGroupDef<ProcurementWithRefs>[] {
  const vendor = (row: ProcurementWithRefs) => row.vendor?.name ?? null;
  return [
    // The existing Grouped layout groups by stage; the block's Group offers the same first.
    { key: 'stage', label: t('group.stage', 'Stage'), of: (row) => row.status },
    { key: 'vendor', label: t('column.supplier', 'Supplier'), of: vendor },
    { key: 'project', label: t('column.project', 'Project'), of: (row) => (row.project ? projectDisplayName(row.project) : null) },
    { key: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category'), of: (row) => (row.budget_category ? budgetCategoryLabel(row.budget_category, tProcurement) : null) },
  ];
}

/**
 * The page's list description. `rows` is the scoped list the page holds (before filters): the project,
 * supplier and person options are what those rows carry, exactly as the FilterBar derives them today.
 */
export function procurementListConfig(input: {
  t: TFunction;
  tProcurement: TFunction;
  statusName: (status: string) => string;
  rows: ProcurementWithRefs[];
  canApprove: boolean;
  maySeePrices: boolean;
  currentUserId: string | null;
}): DeliveryListConfig<ProcurementWithRefs> {
  const { t, tProcurement, statusName, rows, canApprove, maySeePrices, currentUserId } = input;
  const projectOptions = distinctOptions(rows.map((row) => ({ value: row.project_id, label: row.project ? projectDisplayName(row.project) : null })));
  const supplierOptions = distinctOptions(rows.map((row) => ({ value: row.vendor_id, label: row.vendor?.name })));
  const raisedByOptions = distinctOptions(rows.map((row) => ({ value: row.requested_by_id, label: row.requested_by?.full_name })));
  const namedCategories = distinctOptions(rows.map((row) => ({
    value: row.budget_category,
    label: row.budget_category ? budgetCategoryLabel(row.budget_category, tProcurement) : null,
  })));
  // A category picker whose every row says "Uncategorized" is noise: it only appears once a purchase carries one.
  const categoryOptions = namedCategories.length === 0
    ? []
    : rows.some((row) => !row.budget_category)
      ? [{ value: UNCATEGORIZED, label: tProcurement('projectDetail.procurement.uncategorized', 'Uncategorized') }, ...namedCategories]
      : namedCategories;
  const statusPills: ListFilterOption[] = PROCUREMENT_STATUS_FILTERS
    .filter((filter) => filter !== 'All' && (filter !== 'Needs approval' || canApprove))
    .map((filter) => ({
      value: filter,
      label: t(`statusFilter.${filter === 'Vendor Invoiced' ? 'supplierInvoiced' : filter === 'Needs approval' ? 'needsApproval' : filter.toLowerCase()}`, { defaultValue: filter === 'Vendor Invoiced' ? 'Supplier invoiced' : filter }),
    }));
  return {
    key: 'procurement',
    title: t('title.default', 'Procurement'),
    // The table's own columns live in ProcurementBlock (shared with the project tab); these are the export's.
    columns: procurementExportColumns(t, statusName, maySeePrices),
    filters: [
      { key: 'status', label: t('filter.status', 'Status'), kind: 'pills', options: statusPills },
      { key: 'project', label: t('filter.project', 'Project'), kind: 'select', options: projectOptions },
      { key: 'supplier', label: t('filter.supplier', 'Supplier'), kind: 'select', options: supplierOptions },
      { key: 'raisedBy', label: t('filter.raisedBy', 'Raised by'), kind: 'select', options: raisedByOptions },
      ...(categoryOptions.length > 0 ? [{ key: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category'), kind: 'select' as const, options: categoryOptions }] : []),
    ],
    sortKeys: procurementSortKeys(t),
    groupBy: procurementGroupOptions(t, tProcurement),
    views: [
      { key: 'all', label: t('tab.all', 'All'), params: {} },
      { key: 'needs-you', label: t('tab.needsYou', 'Needs you'), params: { tab: 'needs-you' } },
      ...(currentUserId ? [{ key: 'my-requests', label: t('view.mine', 'My requests'), params: { raisedBy: currentUserId } }] : []),
    ],
    export: {
      entity: 'Procurement',
      columns: procurementExportColumns(t, statusName, maySeePrices),
      // The whole list is loaded (the block pages it in the browser), so its export is already complete.
      scope: 'all',
    },
    search: { server: false },
    exceptions: [
      'Saved views are personal until #3280 adds shared views.',
      'Import is inside the same Export & import menu (#3277 rule 2): Import procurements and Import cycle data.',
    ],
  };
}

export type { ProcurementWithRefs };
export type { ProcurementStatus };
