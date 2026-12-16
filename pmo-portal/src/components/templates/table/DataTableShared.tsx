/**
 * DataTableShared — INTERNAL helpers shared by the DataTable render branches
 * (DataTableDesktop / DataTableMobile). Not part of the public DataTable API:
 * import from `./DataTable` (or the `components/ui` barrel) for that. Nothing
 * outside the DataTable module family may import this file.
 */
import React from 'react';
import type { Row as V9Row } from '@tanstack/react-table';
import type { DataTableFeatures, GridRow } from './dataTableFeatures';

export type { DataTableFeatures, GridRow } from './dataTableFeatures';
export type TableRow<Row> = V9Row<DataTableFeatures, GridRow<Row>>;

/** One entry of the branch-agnostic row list: either an aligned group heading (with its
 *  rows for header aggregates) or a TanStack model row (with its group key, if grouped). */
export type GroupedRowEntry<Row> =
  | { type: 'heading'; label: string; count: number; rows: TableRow<Row>[] }
  | { type: 'data'; modelRow: TableRow<Row>; group: string | undefined };

/** The shared primary-identity cell: wrapping bold title and optional muted secondary line.
 *  Identical on desktop tables and mobile cards so a record's identity renders the same way
 *  in both branches without hiding part of its meaning. */
export function PrimaryCell({ title, titleText, secondary, truncate = false }: { title: React.ReactNode; titleText?: string; secondary?: React.ReactNode; truncate?: boolean }) {
  const accessibleTitle = titleText ?? (typeof title === 'string' ? title : undefined);
  return <span className="block min-w-0">
    <span title={accessibleTitle} className={truncate ? 'block truncate font-medium text-foreground' : 'block break-words font-semibold text-foreground'}>{title}</span>
    {secondary != null && <span className={truncate ? 'block truncate text-xs font-normal text-muted-foreground' : 'block break-words text-control font-normal text-muted-foreground'}>{secondary}</span>}
  </span>;
}

/** A first-column lead control (a tree toggle) beside, never inside, the row's open button. No lead: the cell as is. */
export function LeadSlot({ lead, children }: { lead: React.ReactNode; children: React.ReactNode }) {
  if (lead == null || lead === false) return <>{children}</>;
  return <span className="flex min-w-0 items-center gap-2.5">{lead}<span className="min-w-0 flex-1">{children}</span></span>;
}
