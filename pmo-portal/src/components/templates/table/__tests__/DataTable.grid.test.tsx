import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18nextTest from 'i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { DataTable, type Column, type SortState } from '../DataTable';
import uiId from '../../../../../public/locales/id/ui.json';
import { InvoiceQueueGrid, QueueClientCell } from '@/pages/finance/receivables/InvoiceQueueGrid';

interface Row { id: string; name: string; phase: string; amount: number }
const rows: Row[] = [
  { id: 'r1', name: 'Synthetic tower', phase: 'Build', amount: 420 },
  { id: 'r2', name: 'Synthetic bridge', phase: 'Design', amount: 99 },
];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Project', cell: (row) => row.name, kind: 'primary', size: 200, minSize: 120, maxSize: 400, sortable: true },
  { key: 'amount', header: 'Amount', cell: (row) => row.amount, align: 'num', size: 120, minSize: 80, maxSize: 200, sortable: true },
];
const USER = 'synthetic-user';
const STORAGE_KEY = `pmo.table.grid-test.widths.v1:${USER}`;

function desktop() {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width'), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
}

type GridTestProps = Partial<Pick<React.ComponentProps<typeof DataTable<Row>>, 'onActivate' | 'rowTarget' | 'sort' | 'onSort' | 'onSortChange' | 'groupBy'>>;

function renderGrid(props: GridTestProps = {}) {
  return render(
    <AuthContext.Provider value={{ currentUser: { id: USER } } as never}>
      <DataTable<Row>
        engine="grid"
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        rowLabel={(row) => `Open ${row.name}`}
        tableId="grid-test"
        {...props}
      />
    </AuthContext.Provider>,
  );
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  await act(async () => { await i18nextTest.changeLanguage('en'); });
});

describe('DataTable grid engine', () => {
  it('puts the project and owner together on the client’s second line', () => {
    render(<QueueClientCell name="Northwind" project="Northwind Tower" manager="Alex" />);
    expect(screen.getByText('Tower · Alex')).toHaveClass('text-muted-foreground');
  });
  it.each(['grid', 'table'] as const)('aligns headers with numeric cells and keeps headers and dates on one line (%s)', (engine) => {
    desktop();
    const presentationColumns: Column<Row>[] = [
      { key: 'name', header: 'Project name', cell: row => row.name },
      { key: 'money', header: 'Amount excl. tax', kind: 'money', cell: row => row.amount },
      { key: 'number', header: 'Count total', kind: 'number', cell: row => row.amount },
      { key: 'legacy', header: 'Legacy amount', align: 'num', cell: row => row.amount },
      { key: 'center', header: 'Centered number', kind: 'number', align: 'center', cell: row => row.amount },
      { key: 'date', header: 'Due date', kind: 'date', cell: () => '10 Jan 2027' },
    ];
    const { container } = render(<DataTable<Row> engine={engine} rows={[rows[0]]} columns={presentationColumns} rowKey={row => row.id} />);
    for (const title of ['Amount excl. tax', 'Count total', 'Legacy amount']) {
      const header = screen.getByRole('columnheader', { name: title });
      expect(header).toHaveClass('text-right', 'whitespace-nowrap');
      expect(header).not.toHaveClass('text-left');
      const cell = within(screen.getAllByRole('row')[1]).getAllByRole('cell').find(item => (item as HTMLTableCellElement).cellIndex === (header as HTMLTableCellElement).cellIndex);
      expect(cell).toHaveClass('text-right', 'whitespace-nowrap');
      expect(cell).not.toHaveClass('whitespace-normal!');
      if (engine === 'grid') expect(header).toHaveClass('[&>div]:justify-end');
    }
    expect(screen.getByRole('columnheader', { name: 'Centered number' })).toHaveClass('text-center');
    const nameHeader = screen.getByRole('columnheader', { name: 'Project name' });
    expect(nameHeader).toHaveClass('text-left', 'whitespace-nowrap');
    if (engine === 'table') expect(within(nameHeader).getByText('Project name')).toHaveClass('whitespace-nowrap');
    expect(screen.getByText('10 Jan 2027').closest('td')).toHaveClass('whitespace-nowrap');
    expect(screen.getByTestId('dt-table-branch')).toHaveClass('overflow-x-auto');
    expect(container.firstElementChild).toHaveClass('min-w-0');
  });

  it('keeps numeric and date columns at least their default widths when fitting a narrow scroller', () => {
    desktop();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: ResizeObserverCallback) {}
      observe() { this.callback([], this as unknown as ResizeObserver); }
      disconnect() {}
      unobserve() {}
    });
    const fittedColumns: Column<Row>[] = [
      { key: 'name', header: 'Project', cell: row => row.name, size: 200 },
      { key: 'amount', header: 'Amount', kind: 'money', cell: () => 'IDR 184,500,000', size: 180 },
      { key: 'date', header: 'Due date', kind: 'date', cell: () => '10 Jan 2027', size: 160 },
    ];
    render(<DataTable<Row> engine="grid" rows={[rows[0]]} columns={fittedColumns} rowKey={row => row.id} />);
    expect(screen.getByRole('separator', { name: 'Resize Amount column' })).toHaveAttribute('aria-valuenow', '180');
    expect(screen.getByRole('separator', { name: 'Resize Due date column' })).toHaveAttribute('aria-valuenow', '160');
  });

  it('expands a numeric column past its default width for a longer rendered figure', async () => {
    desktop();
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      let text = '';
      return {
        selectNodeContents: (node: Node) => { text = node.textContent ?? ''; },
        getClientRects: () => text === 'IDR 184,500,000,000,000'
          ? [{ left: 0, right: 260, top: 0, width: 260 }]
          : [],
      } as unknown as Range;
    });
    const longColumns: Column<Row>[] = [
      { key: 'name', header: 'Project', cell: row => row.name, size: 200 },
      { key: 'amount', header: 'Amount', kind: 'money', cell: () => 'IDR 184,500,000,000,000', size: 140, maxSize: 200 },
    ];
    render(<DataTable<Row> engine="grid" rows={[rows[0]]} columns={longColumns} rowKey={row => row.id} />);
    await waitFor(() => expect(Number(screen.getByRole('separator', { name: 'Resize Amount column' }).getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(260));
  });

  it('keeps the receivables queue wide enough for its unwrapped money values', async () => {
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      let text = '';
      return {
        selectNodeContents: (node: Node) => { text = node.textContent ?? ''; },
        getClientRects: () => text === 'IDR 184,500,000' ? [{ left: 0, right: 160, top: 0, width: 160 }] : [],
      } as unknown as Range;
    });
    render(<InvoiceQueueGrid<Row>
      columns={[
        { key: 'name', header: 'Client', cell: row => row.name, size: 200 },
        { key: 'amount', header: 'Amount', align: 'num', cell: () => 'IDR 184,500,000', size: 112 },
        { key: 'outstanding', header: 'Outstanding', align: 'num', cell: () => 'IDR 184,500,000', size: 112 },
      ]}
      groups={[{ key: 'all', label: '', tone: 'grey', rows: [rows[0]] }]}
      rowId={row => row.id} rowName={row => row.name} onOpen={() => {}} openLabel={row => row.name}
      selected={new Set()} onSelectedChange={() => {}} selectLabel={row => row.name}
      nextStep={() => null} nextStepHeader="Next step" rowMenu={() => null} onSortChange={() => {}}
    />);
    const table = screen.getByRole('table');
    await waitFor(() => {
      expect(parseFloat(table.style.getPropertyValue('--col-amount-size'))).toBeGreaterThanOrEqual(160);
      expect(parseFloat(table.style.getPropertyValue('--col-outstanding-size'))).toBeGreaterThanOrEqual(160);
    });
    expect(table.style.width).toContain('px');
  });

  it('runs a queue row’s next action without also opening the row', async () => {
    const open = vi.fn();
    const action = vi.fn();
    render(<InvoiceQueueGrid<Row>
      columns={[{ key: 'name', header: 'Client', cell: row => row.name }]}
      groups={[{ key: 'needs', label: 'Needs you', tone: 'amber', rows: [rows[0]] }]}
      rowId={row => row.id} rowName={row => row.name} onOpen={open} openLabel={row => row.name}
      selected={new Set()} onSelectedChange={() => {}} selectLabel={row => row.name}
      nextStep={() => ({ label: 'Review', onClick: action })} nextStepHeader="Next step" rowMenu={() => null} onSortChange={() => {}}
    />);
    await userEvent.click(screen.getByRole('button', { name: 'Review: Synthetic tower' }));
    expect(action).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it('renders the rows, opens a row by its button and by a row click', async () => {
    desktop();
    const onActivate = vi.fn();
    renderGrid({ onActivate, rowTarget: (row) => row.id });
    expect(screen.getByRole('table')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open Synthetic tower' }));
    expect(onActivate).toHaveBeenLastCalledWith(rows[0]);
    const bridgeRow = document.getElementById('r2');
    expect(bridgeRow?.tagName).toBe('TR');
    await userEvent.click(within(bridgeRow as HTMLElement).getByText('99'));
    expect(onActivate).toHaveBeenLastCalledWith(rows[1]);
  });

  it('without a row label the identity cell is not wrapped in an unnamed open control (no nested interactive)', () => {
    desktop();
    render(
      <AuthContext.Provider value={{ currentUser: { id: USER } } as never}>
        <DataTable<Row> engine="grid" rows={rows} columns={[{ ...columns[0], cell: (row) => <a href={`/x/${row.id}`}>{row.name}</a> }, columns[1]]}
          rowKey={(row) => row.id} onActivate={vi.fn()} tableId="grid-test" />
      </AuthContext.Provider>,
    );
    const link = screen.getByRole('link', { name: 'Synthetic tower' });
    expect(link.closest('button, a:not([href^="/x/"])')).toBeNull();
    expect(document.querySelector('[aria-label=""]')).toBeNull();
  });

  it('sorts from any header click, the pinned identity column included, with no header menu', async () => {
    desktop();
    const onSortChange = vi.fn<(next: SortState | undefined) => void>();
    renderGrid({ sort: undefined, onSort: vi.fn(), onSortChange });
    await userEvent.click(within(screen.getByRole('columnheader', { name: /Amount/ })).getByRole('button'));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'amount', dir: 'asc' });
    await userEvent.click(within(screen.getByRole('columnheader', { name: /Project/ })).getByRole('button'));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'name', dir: 'asc' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a drag of many moves writes the width to storage once, and a fresh mount reads it back', () => {
    desktop();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { unmount } = renderGrid();
    const handle = screen.getByRole('separator', { name: /Resize Project column/ });
    fireEvent.mouseDown(handle, { button: 0, clientX: 200 });
    for (let x = 201; x <= 260; x += 1) fireEvent.mouseMove(document, { clientX: x });
    fireEvent.mouseUp(document, { clientX: 260 });
    const writes = setItem.mock.calls.filter(([key]) => key === STORAGE_KEY);
    expect(writes).toHaveLength(1);
    const saved = JSON.parse(writes[0][1] as string) as Record<string, number>;
    expect(saved.name).toBeGreaterThan(200);
    unmount();
    renderGrid();
    expect(screen.getByRole('separator', { name: /Resize Project column/ })).toHaveAttribute('aria-valuenow', String(saved.name));
  });

  it('each keyboard step on the resize handle writes storage once and honours the bounds', () => {
    desktop();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderGrid();
    const handle = screen.getByRole('separator', { name: /Resize Amount column/ });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(handle).toHaveAttribute('aria-valuenow', '136');
    fireEvent.keyDown(handle, { key: 'End' });
    expect(handle).toHaveAttribute('aria-valuenow', '200');
    expect(setItem.mock.calls.filter(([key]) => key === STORAGE_KEY)).toHaveLength(2);
  });

  it('speaks Bahasa in its group toggle, resize handle and scroll controls', async () => {
    desktop();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(280);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(400);
    i18nextTest.addResourceBundle('id', 'ui', uiId, true, true);
    await act(async () => { await i18nextTest.changeLanguage('id'); });
    renderGrid({ groupBy: (row) => row.phase });
    const toggles = [screen.getByRole('button', { name: /Build/ }), screen.getByRole('button', { name: /Design/ })];
    for (const toggle of toggles) expect(toggle).toHaveAttribute('title', 'Tutup grup');
    expect(screen.getByRole('separator', { name: 'Ubah lebar kolom Project' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gulir kolom ke kiri' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gulir kolom ke kanan' })).toBeInTheDocument();
    const english = ['Asc', 'Desc', 'Sort ascending', 'Sort descending', 'Pin to left', 'Pin to right', 'Collapse row', 'Expand row', 'Collapse group', 'Resize Project column', 'Scroll columns left', 'Scroll columns right'];
    for (const label of english) {
      expect(screen.queryByText(label)).toBeNull();
      expect(screen.queryByRole('button', { name: label })).toBeNull();
      expect(document.querySelector(`[title="${label}"]`)).toBeNull();
    }
    await userEvent.click(toggles[0]);
    expect(toggles[0]).toHaveAttribute('aria-expanded', 'false');
    expect(toggles[0]).toHaveAttribute('title', 'Buka grup');
  });
});

describe('DataTable grid fitting with the pinned row menu', () => {
  it('lets a figure column with a declared minimum give width back so the table fits before it scrolls', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: ResizeObserverCallback) {}
      observe() { this.callback([], this as unknown as ResizeObserver); }
      disconnect() {}
      unobserve() {}
    });
    const cols: Column<Row>[] = [
      { key: 'name', header: 'Project', cell: row => row.name, size: 240, minSize: 200 },
      { key: 'spent', header: 'Spent', kind: 'money', cell: () => '$1,780,000', size: 160, minSize: 112 },
      { key: 'share', header: '% used', kind: 'percent', cell: () => '104%', size: 176, minSize: 128 },
    ];
    render(<DataTable<Row> engine="grid" rows={[rows[0]]} columns={cols} rowKey={row => row.id} rowMenu={() => [{ label: 'Open', onClick: () => {} }]} />);
    const widths = ['Project', 'Spent', '% used'].map((name) => Number(screen.getByRole('separator', { name: `Resize ${name} column` }).getAttribute('aria-valuenow')));
    // The grid reserves one 40 px track for the pinned menu, leaving 480 px for data.
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeLessThanOrEqual(480);
    expect(widths[1]).toBeGreaterThanOrEqual(112);
    expect(widths[2]).toBeGreaterThanOrEqual(128);
  });
});
