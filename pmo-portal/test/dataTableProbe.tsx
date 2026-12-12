import React from 'react';
import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/**
 * A probe for render-cost tests. It records what a page hands the shared `DataTable` on each render
 * and counts the rows the table paints. Wire it from a test file with:
 *
 *   vi.mock('@/src/components/ui', async (importOriginal) =>
 *     (await import('@/test/dataTableProbe')).probeUiModule(await importOriginal()));
 *
 * The shipped table renders unchanged behind the probe. A row or card is painted when the table
 * renders it. The probe counts the calls of the FIRST column's cell: the table makes exactly one
 * per row render, one per card render, and none outside a render. A table that supplies its own
 * `mobileCardTitle` paints a phone card without that cell, so for such a table the count is a row
 * count on the desktop table branch only. Each column object keeps one wrapper for its lifetime,
 * so the probe never changes whether the real table sees a column as new.
 */

/** One render of the shared table, as the page handed it its rows and columns. */
export interface TableRender {
  rowCount: number;
  /** `rows` is the same array as on the previous render of the table. */
  sameRows: boolean;
  /** `columns` is the same array as on the previous render of the table. */
  sameColumns: boolean;
  /** Rows painted during this render of the table. */
  rowRenders: number;
}

/** One entry per render of the probed table. Call `tableProbe.reset()` in `beforeEach`. */
export const tableProbe = {
  renders: [] as TableRender[],
  lastRows: null as unknown,
  lastColumns: null as unknown,
  reset() {
    tableProbe.renders = [];
    tableProbe.lastRows = null;
    tableProbe.lastColumns = null;
  },
};

// One wrapper per column object the page builds, and one wrapped array per array it hands over.
const wrappers = new WeakMap<object, object>();
let wrappedSource: unknown = null;
let wrappedColumns: unknown[] | null = null;

function countingColumns(columns: object[]): unknown[] {
  if (columns === wrappedSource && wrappedColumns) return wrappedColumns;
  const next = columns.map((column, index) => {
    if (index !== 0) return column;
    let wrapper = wrappers.get(column);
    if (!wrapper) {
      const { cell } = column as { cell: (row: unknown) => unknown };
      wrapper = {
        ...column,
        cell: (row: unknown) => {
          const current = tableProbe.renders[tableProbe.renders.length - 1];
          if (current) current.rowRenders += 1;
          return cell(row);
        },
      };
      wrappers.set(column, wrapper);
    }
    return wrapper;
  });
  wrappedSource = columns;
  wrappedColumns = next;
  return next;
}

/** The `@/src/components/ui` module with its `DataTable` replaced by the probe. */
export function probeUiModule(actual: typeof import('@/src/components/templates/table')) {
  const DataTableProbe = ((props: Record<string, unknown>) => {
    const { columns, rows } = props;
    tableProbe.renders.push({
      rowCount: (rows as unknown[]).length,
      sameRows: rows === tableProbe.lastRows,
      sameColumns: columns === tableProbe.lastColumns,
      rowRenders: 0,
    });
    tableProbe.lastRows = rows;
    tableProbe.lastColumns = columns;
    return React.createElement(actual.DataTable as unknown as React.ComponentType<Record<string, unknown>>, {
      ...props,
      columns: countingColumns(columns as object[]),
    });
  }) as unknown as typeof actual.DataTable;
  return { ...actual, DataTable: DataTableProbe };
}

/** The table renders and rows painted during one interaction, for a test's measurement line. */
export function paints(renders: TableRender[]) {
  return {
    tableRenders: renders.length,
    rowsPainted: renders.reduce((sum, tableRender) => sum + tableRender.rowRenders, 0),
    columnRebuilds: renders.filter((tableRender) => !tableRender.sameColumns).length,
  };
}

/** What a typed burst did to the probed table. */
export interface TypedKeystrokes {
  /** Rows painted by each keystroke's first table render: the urgent render, before any deferred one. */
  firstRenderPaints: number[];
  /** Whether each keystroke's first table render kept the rows it already had. */
  firstRenderKeptRows: boolean[];
  /** Every table render of the burst, the deferred ones included. */
  renders: TableRender[];
}

/**
 * Types `keys` into `input` one key at a time, flushing React's work after each key so a
 * keystroke's urgent render is that key's first table render.
 */
export async function typeKeystrokes(input: HTMLElement, keys: string): Promise<TypedKeystrokes> {
  const user = userEvent.setup();
  const since = tableProbe.renders.length;
  const firstRenderPaints: number[] = [];
  const firstRenderKeptRows: boolean[] = [];
  for (const key of keys) {
    const before = tableProbe.renders.length;
    await user.type(input, key);
    const first = tableProbe.renders[before];
    firstRenderPaints.push(first?.rowRenders ?? -1);
    firstRenderKeptRows.push(first?.sameRows ?? false);
    await act(async () => {});
  }
  return { firstRenderPaints, firstRenderKeptRows, renders: tableProbe.renders.slice(since) };
}
