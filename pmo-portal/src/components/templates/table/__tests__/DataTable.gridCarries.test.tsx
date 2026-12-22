/**
 * The shared list draws with the library data grid. Each case here is a feature that once kept a table on the
 * hand-built renderer: the table must render the grid, and the feature must still work in it.
 */
import React from 'react';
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

describe('ticked rows, the open row and totals', () => {
  function Ticked({ start = [], onChange, ...props }: Props & { start?: string[]; onChange?: (ids: Set<string>) => void }) {
    const [selectedIds, setSelectedIds] = React.useState<ReadonlySet<string>>(() => new Set(start));
    return table({ ...props, selection: { selectedIds, onChange: (ids) => { onChange?.(ids); setSelectedIds(ids); }, rowLabel: (row) => `Select ${row.name}` } });
  }

  it('ticks one row by mouse or keyboard without opening it', async () => {
    viewport();
    const open = vi.fn();
    const onChange = vi.fn();
    render(<Ticked onChange={onChange} onActivate={open} rowLabel={(row) => `Open ${row.name}`} />);
    grid();
    const box = screen.getByRole('checkbox', { name: 'Select Bridge' });
    await userEvent.click(box);
    expect(onChange).toHaveBeenLastCalledWith(new Set(['r2']));
    expect(box).toBeChecked();
    expect(box.closest('tr')).toHaveAttribute('data-state', 'selected');
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith(new Set());
    expect(box).toHaveFocus();
    expect(open).not.toHaveBeenCalled();
  });

  it('ticks and clears every row on screen, and keeps ticks on rows that are not in the list', async () => {
    viewport();
    const onChange = vi.fn();
    render(<Ticked start={['r1', 'elsewhere']} onChange={onChange} />);
    grid();
    const all = screen.getByRole('checkbox', { name: 'Select all rows' });
    expect(all).toBePartiallyChecked();
    await userEvent.click(all);
    expect(onChange).toHaveBeenLastCalledWith(new Set(['elsewhere', 'r1', 'r2', 'r3']));
    expect(all).toBeChecked();
    await userEvent.click(all);
    expect(onChange).toHaveBeenLastCalledWith(new Set(['elsewhere']));
  });

  it('leaves the rows of a closed group alone when it ticks every row', async () => {
    viewport();
    const onChange = vi.fn();
    render(<Ticked onChange={onChange} groupBy={(row) => row.phase} />);
    grid();
    await userEvent.click(screen.getByRole('button', { name: /Build/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    expect(onChange).toHaveBeenLastCalledWith(new Set(['r2']));
  });

  it('marks the open row, and moves the mark', () => {
    const { rerender } = draw({ selectedKey: 'r1' });
    grid();
    expect(screen.getByText('Tower').closest('tr')).toHaveAttribute('data-current');
    rerender(table({ selectedKey: 'r2' }));
    expect(screen.getByText('Tower').closest('tr')).not.toHaveAttribute('data-current');
    expect(screen.getByText('Bridge').closest('tr')).toHaveAttribute('data-current');
  });

  it('lines each total up under its column, beside a tick box and a row menu', () => {
    viewport();
    render(<Ticked rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]}
      totals={[{ key: 'idr', label: 'Total IDR', values: { amount: '526' } }, { key: 'usd', label: 'Total USD', values: { amount: '12' } }]} />);
    const element = grid();
    const footer = element.querySelector('tfoot')!;
    expect(within(footer).getAllByRole('row')).toHaveLength(2);
    const total = within(footer).getByText('526').closest('td')!;
    const figure = within(element).getByText('420').closest('td')!;
    expect(total.cellIndex).toBe(figure.cellIndex);
    expect(total).toHaveClass('text-right', 'tabular-nums');
    const label = within(footer).getByText('Total IDR').closest('td')!;
    expect(label.cellIndex).toBe(within(element).getByText('Tower').closest('td')!.cellIndex);
    expect(label).toHaveAttribute('data-pinned', 'start');
    expect(total.closest('tr')!.cells).toHaveLength(figure.closest('tr')!.cells.length);
  });

  it('keeps the totals and the tick boxes after a column is resized', async () => {
    viewport();
    render(<Ticked start={['r1']} totals={[{ key: 'all', label: 'Total', values: { amount: '526' } }]} />);
    grid();
    const handle = screen.getByRole('separator', { name: 'Resize Project column' });
    const width = Number(handle.getAttribute('aria-valuenow'));
    handle.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(handle).toHaveAttribute('aria-valuenow', String(width + 16));
    await userEvent.keyboard('{Escape}');
    expect(handle).toHaveAttribute('aria-valuenow', String(width));
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(handle).toHaveAttribute('aria-valuenow', String(width + 64));
    await userEvent.keyboard('{Enter}');
    expect(handle).toHaveAttribute('aria-valuenow', String(width));
    expect(screen.getByRole('checkbox', { name: 'Select Tower' })).toBeChecked();
    expect(screen.getByText('526')).toBeInTheDocument();
  });
});
