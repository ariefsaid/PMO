import React from 'react';
import type { Column, SortState } from './DataTable';

const BLANK_STRINGS = new Set(['', '—', '–', '-']);

/** Extract plain text from a ReactNode for fallback sorting and column-chooser labels. */
export function extractNodeText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number' || typeof node === 'bigint') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).filter(Boolean).join(' ').trim();
  }
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode; 'aria-hidden'?: boolean | 'true' | 'false' };
    if (props['aria-hidden'] === true || props['aria-hidden'] === 'true') return '';
    return extractNodeText(props.children);
  }
  return '';
}

/** A header drawn only for screen readers (`sr-only`): the column holds a control or marker, not data to order. */
function isVisuallyHiddenHeader(header: React.ReactNode): boolean {
  if (!React.isValidElement(header)) return false;
  const { className } = header.props as { className?: unknown };
  return typeof className === 'string' && /(^|\s)sr-only(\s|$)/.test(className);
}

/** True when a column header should offer sorting. */
export function isColumnSortable<Row>(
  column: Column<Row>,
  controlledSort: boolean,
  tableSortable: boolean,
): boolean {
  if (column.kind === 'actions' || column.kind === 'select') return false;
  if (column.sortable === false) return false;
  if (column.sortable !== true && !column.sortKey && !column.sortValue && isVisuallyHiddenHeader(column.header)) return false;
  if (controlledSort) return Boolean(column.sortKey || column.sortValue || column.sortable === true);
  return tableSortable;
}

/** Cycle sort state: none -> asc -> desc -> none. */
export function cycleSort(current: SortState | undefined, key: string): SortState | undefined {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  if (current.dir === 'asc') return { key, dir: 'desc' };
  return undefined;
}

function isBlankSortValue(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'number') return Number.isNaN(value);
  if (typeof value === 'string') return BLANK_STRINGS.has(value.trim());
  return false;
}

function readSortValue<Row>(row: Row, column: Column<Row>): string | number | boolean | null | undefined {
  if (column.sortValue) return column.sortValue(row);
  if (column.exportValue) return column.exportValue(row);
  if (column.primaryTitle) return column.primaryTitle(row);
  return extractNodeText(column.cell(row));
}

/**
 * Stable sort of `rows` by the active `SortState`.
 * Blank / null / em-dash values always sort to the bottom in both directions.
 */
export function sortTableRows<Row>(
  rows: Row[],
  columns: Column<Row>[],
  sort: SortState | undefined,
): Row[] {
  if (!sort || rows.length <= 1) return rows;
  const column = columns.find((col) => (col.sortKey ?? col.key) === sort.key);
  if (!column) return rows;

  const dir = sort.dir === 'desc' ? -1 : 1;
  const decorated = rows.map((row, index) => ({
    row,
    index,
    value: readSortValue(row, column),
  }));

  decorated.sort((a, b) => {
    const aBlank = isBlankSortValue(a.value);
    const bBlank = isBlankSortValue(b.value);
    if (aBlank && bBlank) return a.index - b.index;
    if (aBlank) return 1;
    if (bBlank) return -1;

    let cmp: number;
    if (typeof a.value === 'number' && typeof b.value === 'number') {
      cmp = a.value - b.value;
    } else if (typeof a.value === 'boolean' && typeof b.value === 'boolean') {
      cmp = Number(a.value) - Number(b.value);
    } else {
      cmp = String(a.value).localeCompare(String(b.value), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    return cmp !== 0 ? cmp * dir : a.index - b.index;
  });

  return decorated.map((item) => item.row);
}
