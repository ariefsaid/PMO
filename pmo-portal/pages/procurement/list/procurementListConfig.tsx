import type { TFunction } from 'i18next';
import { withCurrencyColumn } from '@/src/components/export';
import { externalRefsOf, type ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import type { ListFilterDef } from '../../lists/ListFilterChips';

import type { Column } from '@/src/components/templates/table';
/**
 * `/procurement`'s half of the list block (#3277 rule 2, #3284 phase B). The TABLE columns stay in
 * `ProcurementBlock` — that block is shared with the project tab (#3283) and its widths, money column and
 * stage cell are tuned there. What the page alone knows lives here: the export's columns and the chips'
 * fields (`+ Add filter`), so the block's Export & import menu and its chips cannot drift from each other.
 */

/** The page's status segments, in the order it offers them. */
export const PROCUREMENT_STATUS_FILTERS = ['All', 'Needs approval', 'Open', 'Ordered', 'Vendor Invoiced', 'Paid'] as const;
export type ProcurementStatusFilter = (typeof PROCUREMENT_STATUS_FILTERS)[number];

export const UNCATEGORIZED = 'none';

/** The list renders through ProcurementBlock; these columns only describe the export, so they carry no cell. */
const noCell = () => null;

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

/**
 * The chips' fields behind `+ Add filter`. The options are what the loaded rows carry, exactly as the
 * FilterBar derived them; the status field keeps the page's segment values (`group:Ordered`,
 * `exact:<status>`), which the page's own change handler decodes onto the address.
 */
export function procurementFilterDefs(input: {
  t: TFunction;
  tProcurement: TFunction;
  statusOptions: Array<{ value: string; label: string }>;
  projectOptions: Array<{ value: string; label: string }>;
  supplierOptions: Array<{ value: string; label: string }>;
  raisedByOptions: Array<{ value: string; label: string }>;
  categoryOptions: Array<{ value: string; label: string }>;
}): ListFilterDef[] {
  const { t, tProcurement, statusOptions, projectOptions, supplierOptions, raisedByOptions, categoryOptions } = input;
  return [
    { key: 'status', label: t('filter.status', 'Status'), kind: 'select', options: statusOptions },
    { key: 'project', label: t('filter.project', 'Project'), kind: 'select', options: projectOptions },
    { key: 'supplier', label: t('filter.supplier', 'Supplier'), kind: 'select', options: supplierOptions },
    { key: 'raisedBy', label: t('filter.raisedBy', 'Raised by'), kind: 'select', options: raisedByOptions },
    ...(categoryOptions.length > 0 ? [{ key: 'category', label: tProcurement('projectDetail.procurement.table.category', 'Category'), kind: 'select' as const, options: categoryOptions }] : []),
  ];
}

export type { ProcurementWithRefs };
export type { ProcurementStatus };
