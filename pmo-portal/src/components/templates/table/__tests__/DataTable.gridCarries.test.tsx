/**
 * The shared list draws with the library data grid. Each case here is a feature that once kept a table on the
 * hand-built renderer: the table must render the grid, and the feature must still work in it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from '../DataTable';

interface Row { id: string; name: string; phase: string; amount: number }
const rows: Row[] = [
  { id: 'r1', name: 'Tower', phase: 'Build', amount: 420 },
  { id: 'r2', name: 'Bridge', phase: 'Design', amount: 99 },
  { id: 'r3', name: 'Quay', phase: 'Build', amount: 7 },
];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Project', cell: (row) => row.name },
  { key: 'amount', header: 'Amount', kind: 'number', cell: (row) => row.amount },
];

/** A window `width` px wide. */
function viewport(width = 1440) {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: width >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
}

type Props = Partial<React.ComponentProps<typeof DataTable<Row>>>;
const table = (props: Props = {}) => <DataTable<Row> {...{ rows, columns, rowKey: (row: Row) => row.id, ...props } as React.ComponentProps<typeof DataTable<Row>>} />;
const draw = (props: Props = {}, width?: number) => { viewport(width); return render(table(props)); };

/** The library grid's own table, and no hand-built one. */
function grid(): HTMLElement {
  const element = screen.getByRole('table');
  expect(element).toHaveAttribute('data-slot', 'data-grid-table');
  return element;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('names and row headers', () => {
  it('names the table', () => {
    draw({ accessibleName: 'Project list' });
    expect(grid()).toHaveAccessibleName('Project list');
  });

  it('puts the test id on the row, so every cell of the record is inside it', () => {
    draw({ rowTestId: (row) => `row-${row.id}` });
    grid();
    const row = screen.getByTestId('row-r2');
    expect(row.tagName).toBe('TR');
    expect(within(row).getByText('Bridge')).toBeInTheDocument();
    expect(within(row).getByText('99')).toBeInTheDocument();
  });

  it('makes a row header cell the header of its row', async () => {
    const open = vi.fn();
    draw({ columns: [{ ...columns[0], rowHeader: true }, columns[1]], onActivate: open, rowLabel: (row) => `Open ${row.name}` });
    grid();
    const header = screen.getByRole('rowheader', { name: /Bridge/ });
    expect(header.tagName).toBe('TH');
    expect(header).toHaveAttribute('scope', 'row');
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
    await userEvent.click(within(header).getByRole('button', { name: 'Open Bridge' }));
    expect(open).toHaveBeenCalledWith(rows[1]);
  });

  it('keeps a heading for every key of a fixed group order, and closes a group', async () => {
    draw({ accessibleName: 'Project list', groupBy: (row) => row.phase, groupOrder: ['Tender', 'Design', 'Build'] });
    grid();
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Tender0', 'Design1', 'Build2']);
    await userEvent.click(screen.getByRole('button', { name: /Build/ }));
    expect(screen.queryByText('Tower')).toBeNull();
    expect(screen.getByText('Bridge')).toBeInTheDocument();
  });

  it('draws a header that is not plain text as written, and gives a column that does not sort no button', () => {
    draw({
      accessibleName: 'Project list',
      columns: [
        columns[0],
        { key: 'day', header: <><span>Mon</span><span>21</span></>, sortable: false, cell: (row) => row.phase },
        { key: 'actions', header: <span className="sr-only">Actions</span>, kind: 'actions', cell: () => <button type="button">Edit</button> },
      ],
    });
    grid();
    expect(within(screen.getByRole('columnheader', { name: 'Project' })).getByRole('button')).toBeInTheDocument();
    const day = screen.getByRole('columnheader', { name: /Mon\s*21/ });
    expect(within(day).getByText('21')).toBeInTheDocument();
    expect(within(day).queryByRole('button')).toBeNull();
    expect(within(screen.getByRole('columnheader', { name: 'Actions' })).getByText('Actions')).toHaveClass('sr-only');
  });

  it('leaves out a column that is hidden at this width, so the cells after it keep their own tracks', () => {
    const wide: Column<Row>[] = [columns[0], { key: 'phase', header: 'Phase', colClassName: 'hidden xl:table-cell', cell: (row) => row.phase }, columns[1]];
    const { unmount } = draw({ accessibleName: 'Project list', columns: wide }, 1024);
    grid();
    expect(screen.queryByRole('columnheader', { name: 'Phase' })).toBeNull();
    expect(document.querySelectorAll('col')).toHaveLength(3);
    unmount();
    draw({ accessibleName: 'Project list', columns: wide }, 1440);
    expect(screen.getByRole('columnheader', { name: 'Phase' })).not.toHaveClass('hidden');
  });
});
