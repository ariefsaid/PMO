import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable, type Column, type DataTableProps } from '../DataTable';

/** A fresh item list redraws this part, so it counts how often a row is drawn. */
const drawn = vi.hoisted(() => ({ rows: 0 }));
vi.mock('../RowMenu', () => ({
  RowMenu: ({ items }: { items: { label: string; onClick: () => void }[] }) => {
    drawn.rows += 1;
    return <button onClick={items[0].onClick}>{items[0].label}</button>;
  },
}));

type Row = { id: string; name: string };
const rows: Row[] = [{ id: 'a', name: 'Bill A' }, { id: 'b', name: 'Bill B' }];
const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: (row) => row.name }, { key: 'code', header: 'Code', cell: (row) => row.id }];

const table = (props: Partial<DataTableProps<Row>> = {}) => (
  // Every pass builds new callbacks, as a screen does.
  <DataTable {...{ rows, columns, rowKey: (row: Row) => row.id, rowLabel: (row: Row) => `Open ${row.name}`, onActivate: () => {}, rowMenu: (row: Row) => [{ label: `Edit ${row.name}`, onClick: () => {} }], engine: 'grid', ...props } as DataTableProps<Row>} />
);

beforeEach(() => { drawn.rows = 0; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the library grid draws a row again only when the row changes', () => {
  it('draws no row again when the screen redraws with new callbacks', () => {
    const view = render(table());
    drawn.rows = 0;
    view.rerender(table());
    view.rerender(table());
    expect(drawn.rows).toBe(0);
  });

  it('draws only the row whose record changed', () => {
    const view = render(table());
    drawn.rows = 0;
    view.rerender(table({ rows: [rows[0], { id: 'b', name: 'Bill C' }] }));
    expect(screen.getByText('Bill C')).toBeInTheDocument();
    expect(drawn.rows).toBe(1);
  });

  it('draws the rows again when a menu item, the columns or the open row change', () => {
    const view = render(table());
    view.rerender(table({ rowMenu: (row) => [{ label: `Close ${row.name}`, onClick: () => {} }] }));
    expect(screen.getByRole('button', { name: 'Close Bill A' })).toBeInTheDocument();
    view.rerender(table({ columns: [...columns, { key: 'more', header: 'More', cell: (row) => `more ${row.id}` }] }));
    expect(screen.getByText('more b')).toBeInTheDocument();
    view.rerender(table({ selectedKey: 'b' }));
    expect(screen.getByText('Bill B').closest('tr')).toHaveAttribute('data-current');
    view.rerender(table({ selectedKey: 'a' }));
    expect(screen.getByText('Bill B').closest('tr')).not.toHaveAttribute('data-current');
  });

  it('a row that was not drawn again calls the newest menu item and opens with the newest handler', () => {
    const view = render(table());
    const edit = vi.fn();
    const open = vi.fn();
    drawn.rows = 0;
    view.rerender(table({ rowMenu: (row) => [{ label: `Edit ${row.name}`, onClick: () => edit(row.id) }], onActivate: open }));
    expect(drawn.rows).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Bill B' }));
    expect(edit).toHaveBeenCalledExactlyOnceWith('b');
    fireEvent.click(screen.getByText('b'));
    expect(open).toHaveBeenCalledExactlyOnceWith(rows[1]);
  });

  it('a ticked row shows its state at once', () => {
    const Picker = () => {
      const [selectedIds, setSelected] = React.useState<Set<string>>(new Set());
      return table({ selection: { selectedIds, onChange: setSelected, rowLabel: (row) => `Pick ${row.name}` } });
    };
    render(<Picker />);
    drawn.rows = 0;
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick Bill B' }));
    expect(screen.getByRole('checkbox', { name: 'Pick Bill B' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: 'Pick Bill A' })).toHaveAttribute('aria-checked', 'false');
    expect(drawn.rows).toBe(1);
  });
});

it('measures the text once across redraws, and again when a text or the window changes', () => {
  let frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames[id - 1] = () => {}; });
  const flush = () => act(() => { const due = frames; frames = []; due.forEach((callback) => callback(0)); });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
  const read = vi.spyOn(document, 'createTreeWalker');
  const view = render(table());
  flush();
  expect(read).toHaveBeenCalled();
  read.mockClear();
  // New column objects with the same text, as a screen that does not keep its columns passes them.
  for (let pass = 0; pass < 5; pass += 1) { view.rerender(table({ columns: columns.map((column) => ({ ...column })) })); flush(); }
  expect(read).not.toHaveBeenCalled();
  view.rerender(table({ rows: [rows[0], { id: 'b', name: 'A longer bill name' }] }));
  flush();
  expect(read).toHaveBeenCalled();
  read.mockClear();
  fireEvent(window, new Event('resize'));
  flush();
  expect(read).toHaveBeenCalled();
});
