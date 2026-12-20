import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPage } from '../ListPage';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';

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
  it('places an embedded list export menu in its parent header', () => {
    render(<ListPage title="Receivables" embeddedExportToHeader><ListPage title="Invoices" hideHeader exportImport={{ content: <button>Export invoices</button> }} /></ListPage>);
    expect(within(screen.getByTestId('list-page-header')).getByRole('button', { name: 'Export & import' })).toBeInTheDocument();
  });

  it('keeps a narrow embedded export in the parent Options menu beside the other controls', async () => {
    mockViewport(false);
    render(<ListPage title="Purchases" embeddedExportToHeader embeddedExportToOptions toolbarCount="3 results">
      <ListPage title="" hideHeader exportImport={{ content: <button>Export purchases</button> }} />
    </ListPage>);
    const toolbar = screen.getByTestId('list-page-mobile-toolbar');
    expect(within(toolbar).getByText('3 results')).toBeVisible();
    await userEvent.click(within(toolbar).getByRole('button', { name: /Options/ }));
    expect(within(toolbar).getByRole('button', { name: 'Export purchases' })).toBeVisible();
  });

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
    // The layout switch sits at the far end of the toolbar row, not in the title band.
    expect(within(screen.getByTestId('list-page-toolbar')).getByRole('tablist', { name: 'Layout' })).toBeInTheDocument();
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
    const statusView = within(toolbar).getByRole('combobox', { name: 'Status filter' });
    expect(statusView).toHaveValue('all');
    await user.selectOptions(statusView, 'mine');
    expect(onView).toHaveBeenCalledWith('mine');
    expect(within(toolbar).getByRole('button', { name: 'Saved view 1' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Add filter' })).toBeInTheDocument();
    expect(within(toolbar).getByLabelText('Group by')).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: /Columns/i })).toBeInTheDocument();
    // The count moved from the toolbar to the frame's footer.
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 to 2 of 10');

    // Hide a column via toolbar Columns chooser
    await user.click(within(toolbar).getByRole('button', { name: /Columns/i }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Status' }));
    expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument();

    // Bottom pager
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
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
    expect(within(screen.getByTestId('list-page-toolbar')).getByRole('tablist', { name: 'Task view' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'New task' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search tasks' })).toBeInTheDocument();
  });

  it('keeps the summary visible and moves layout and export into Options on narrow viewports', async () => {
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

    // The figure and its filtering action remain visible without opening a disclosure.
    const summary = screen.getByTestId('list-page-summary');
    expect(within(summary).getByRole('button', { name: /late/i })).toHaveTextContent('2');
    expect(screen.getByRole('combobox', { name: 'Status filter' })).toHaveValue('all');

    // Options disclosure holds layout switcher and Export
    await user.click(screen.getByRole('button', { name: /^Options$/i }));
    expect(screen.getByRole('tablist', { name: 'Projects view' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
  });
});
