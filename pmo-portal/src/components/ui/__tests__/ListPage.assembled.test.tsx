import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPage } from '../ListPage';
import { DataTable, type Column } from '../DataTable';
import { useColumnVisibility } from '../useColumnVisibility';

interface Row {
  id: string;
  name: string;
  status: string;
}

const rows: Row[] = [
  { id: '1', name: 'Alpha', status: 'Active' },
  { id: '2', name: 'Beta', status: 'Done' },
];

const columns: Column<Row>[] = [
  { key: 'name', header: 'Name', kind: 'primary', cell: (r) => r.name },
  { key: 'status', header: 'Status', cell: (r) => r.status },
];

function mockViewport(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
}

beforeEach(() => {
  window.localStorage.clear();
  mockViewport(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Assembled ListPage block', () => {
  it('reserves disabled search, view, filter, group and columns slots while their config is pending', () => {
    render(
      <ListPage
        title="Invoices"
        searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search invoices', pending: true }}
        viewsConfig={{
          ariaLabel: 'Invoice status',
          value: 'All',
          onChange: vi.fn(),
          options: [{ value: 'All', label: 'All' }, { value: 'Submitted', label: 'Submitted' }],
          pending: true,
          pendingTestId: 'status-filters-pending',
          horizontal: true,
        }}
        filterBuilder={<button type="button">Add filter</button>}
        filterBuilderPending
        groupConfig={{
          label: 'Group by', value: 'none', onChange: vi.fn(), pending: true,
          options: [{ value: 'none', label: 'None' }, { value: 'client', label: 'Client' }],
        }}
        columnsConfig={{
          listId: 'invoices', columns: [{ key: 'number', label: 'Number' }], hiddenKeys: new Set(),
          onChange: vi.fn(), pending: true,
        }}
      />,
    );

    const toolbar = screen.getByTestId('list-page-toolbar');
    expect(within(toolbar).getByRole('searchbox', { name: 'Search invoices' })).toBeDisabled();
    expect(within(toolbar).getByTestId('status-filters-pending')).toHaveAttribute('aria-busy', 'true');
    expect(within(toolbar).queryByRole('tablist', { name: 'Invoice status' })).not.toBeInTheDocument();
    expect(within(toolbar).getByTestId('list-page-filter-pending')).toHaveAttribute('aria-busy', 'true');
    expect(within(toolbar).getByLabelText('Group by')).toBeDisabled();
    expect(within(toolbar).getByRole('button', { name: 'Columns' })).toBeDisabled();
  });

  it('renders header (title, count, layout switch, Export & import, primary), summary strip, toolbar (search, views + saved-views seam, filters, group, columns, showing) and bottom pager', async () => {
    const user = userEvent.setup();
    const onLayout = vi.fn();
    const onView = vi.fn();
    const onGroup = vi.fn();
    const onSummaryClick = vi.fn();
    const onPageChange = vi.fn();

    function Harness() {
      const [search, setSearch] = useState('');
      const colVis = useColumnVisibility('assembled-test', columns);
      return (
        <ListPage
          title="Projects"
          count={2}
          layouts={{
            ariaLabel: 'Layout',
            value: 'table',
            onChange: onLayout,
            options: [
              { value: 'table', label: 'Table', icon: 'table' },
              { value: 'cards', label: 'Cards', icon: 'cards' },
            ],
          }}
          exportImport={{
            label: 'Export & import',
            content: <button type="button">Export XLSX</button>,
          }}
          primaryAction={<button type="button">New project</button>}
          summary={{
            exceptions: [
              { key: 'late', label: 'Late', value: 1, tone: 'warning', onClick: onSummaryClick },
            ],
            figures: [{ label: 'Total value', value: 'USD 100k' }],
          }}
          searchConfig={{
            value: search,
            onChange: setSearch,
            ariaLabel: 'Search projects',
            placeholder: 'Search projects…',
          }}
          viewsConfig={{
            ariaLabel: 'Status filter',
            value: 'all',
            onChange: onView,
            options: [
              { value: 'all', label: 'All' },
              { value: 'mine', label: 'Mine' },
            ],
            savedViewsSlot: <button type="button">Saved view 1</button>,
          }}
          filterBuilder={<button type="button">Add filter</button>}
          groupConfig={{
            label: 'Group by',
            value: 'phase',
            onChange: onGroup,
            options: [
              { value: 'phase', label: 'By phase' },
              { value: 'spk', label: 'By SPK' },
            ],
          }}
          columnsConfig={colVis.columnsConfig}
          showing={{ shown: 2, total: 10 }}
          pagination={{ page: 1, pageSize: 2, onPageChange }}
          paginationTotal={10}
          paginationShown={2}
        >
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.id}
            tableId="assembled-test"
            hiddenColumns={colVis.hiddenColumns}
          />
        </ListPage>
      );
    }

    render(<Harness />);

    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
    expect(within(header).getByTestId('list-page-count')).toHaveTextContent('2');
    expect(within(header).getByRole('tablist', { name: 'Layout' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: /Export & import/i })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'New project' })).toBeInTheDocument();

    // Summary strip clickable exception figure
    const summary = screen.getByTestId('list-page-summary');
    await user.click(within(summary).getByRole('button', { name: /Late/i }));
    expect(onSummaryClick).toHaveBeenCalledOnce();
    expect(within(summary).getByText('USD 100k')).toBeInTheDocument();

    // Toolbar controls
    const toolbar = screen.getByTestId('list-page-toolbar');
    expect(within(toolbar).getByRole('searchbox', { name: 'Search projects' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('tablist', { name: 'Status filter' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Saved view 1' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Add filter' })).toBeInTheDocument();
    expect(within(toolbar).getByLabelText('Group by')).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: /Columns/i })).toBeInTheDocument();
    expect(within(toolbar).getByText('Showing 2 of 10')).toBeInTheDocument();

    // Hide a column via toolbar Columns chooser
    await user.click(within(toolbar).getByRole('button', { name: /Columns/i }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Status' }));
    expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument();

    // Bottom pager
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
  });

  // #1202: the desktop filter slot carried `min-w-0 flex-1` (basis 0, no content floor), so in a
  // locale where the controls run longer (Bahasa: "+ Tambah filter", "Kelompok: Tidak ada") the row
  // gave the slot only the leftover width and the Add-filter control painted UNDER the Group
  // select instead of the toolbar row wrapping it to the next line.
  it('gives the Add-filter control its natural width: the toolbar wraps the filter slot instead of shrinking it under the Group select (long locale at 1440)', () => {
    render(
      <ListPage
        title="Proyek"
        searchConfig={{ value: '', onChange: () => {}, ariaLabel: 'Cari proyek' }}
        viewsConfig={{
          ariaLabel: 'Filter status',
          value: 'all',
          onChange: () => {},
          options: [
            { value: 'all', label: 'Semua' },
            { value: 'mine', label: 'Proyek Saya' },
          ],
        }}
        filterBuilder={<button type="button" data-testid="add-filter-control">+ Tambah filter</button>}
        groupConfig={{
          label: 'Kelompokkan menurut',
          value: 'none',
          onChange: () => {},
          options: [{ value: 'none', label: 'Kelompok: Tidak ada' }],
        }}
        showing={{ shown: 3, total: 3 }}
      />,
    );
    const row = screen.getByTestId('list-page-toolbar-row');
    // The row wraps, so a control that no longer fits flows to the next line instead of clipping.
    expect(row).toHaveClass('flex-wrap');
    const slot = screen.getByTestId('add-filter-control').closest('div');
    expect(slot).not.toBeNull();
    // The slot may NOT shrink below its content (no `min-w-0` floor): its fit-content width is the
    // widest control inside, which is what makes the wrap above real for the Add-filter control.
    expect(slot).not.toHaveClass('min-w-0');
    expect(slot).toHaveClass('min-w-fit');
    // It still grows to fill the slack in roomy locales (the 'Showing' count stays at the right edge).
    expect(slot).toHaveClass('flex-1');
  });

  it('supports embedded mode with compact h2 title while keeping every control', () => {
    render(
      <ListPage
        embedded
        title="Tasks"
        count={4}
        layouts={{
          ariaLabel: 'Task view',
          value: 'list',
          onChange: vi.fn(),
          options: [
            { value: 'list', label: 'List', icon: 'table' },
            { value: 'board', label: 'Board', icon: 'cols' },
          ],
        }}
        primaryAction={<button type="button">New task</button>}
        searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search tasks' }}
        viewsConfig={{
          ariaLabel: 'Scope',
          value: 'all',
          onChange: vi.fn(),
          semantics: 'toggle',
          options: [
            { value: 'mine', label: 'Mine' },
            { value: 'all', label: 'All' },
          ],
        }}
      >
        <div>Body</div>
      </ListPage>,
    );

    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('heading', { level: 2, name: 'Tasks' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(within(header).getByTestId('list-page-count')).toHaveTextContent('4');
    expect(within(header).getByRole('tablist', { name: 'Task view' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'New task' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search tasks' })).toBeInTheDocument();
  });

  it('collapses header layout & export into Options and summary behind Summary tap on narrow viewports', async () => {
    mockViewport(false);
    const user = userEvent.setup();
    render(
      <ListPage
        title="Projects"
        layouts={{
          ariaLabel: 'Projects view',
          value: 'table',
          onChange: vi.fn(),
          options: [
            { value: 'table', label: 'Table', icon: 'table' },
            { value: 'cards', label: 'Cards', icon: 'cards' },
          ],
        }}
        exportImport={{
          label: 'Export & import',
          content: <button type="button">Export</button>,
        }}
        primaryAction={<button type="button">New project</button>}
        summary={{
          exceptions: [{ key: 'late', label: 'Late', value: 2, onClick: vi.fn() }],
        }}
        searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search projects' }}
        viewsConfig={{
          ariaLabel: 'Status filter',
          value: 'all',
          onChange: vi.fn(),
          options: [{ value: 'all', label: 'All' }],
        }}
      >
        <div>Body</div>
      </ListPage>,
    );

    // Header keeps title + primary action only
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('button', { name: 'New project' })).toBeInTheDocument();
    expect(within(header).queryByRole('tablist', { name: 'Projects view' })).not.toBeInTheDocument();

    // Summary sits inside a collapsed details disclosure on phone
    expect(screen.getByText('Summary')).toBeInTheDocument();

    // Options disclosure holds layout switcher and Export
    await user.click(screen.getByRole('button', { name: /^Options$/i }));
    expect(screen.getByRole('tablist', { name: 'Projects view' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
  });
});
