import React from 'react';
import { createPortal } from 'react-dom';
import { MemoryRouter, useLocation } from 'react-router';
import { AutoPagedDataTable } from './table/AutoPagedDataTable';
import { PaginationFooter, WindowPaginationFooter } from './table/PaginationFooter';
import { ListSummaryTargetContext } from './ListSummaryTargetContext';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPage } from './ListPage';
import { DataTable } from './table/DataTable';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';

function viewport(desktop: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: desktop, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('list frame', () => {
  it('keeps one footer when the grid owns its pager', () => {
    viewport(true);
    render(<ListPage title="Orders" showing={{ shown: 1, total: 1 }}><DataTable rows={[{ id: '1' }]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} total={1} pagination={{ page: 1, pageSize: 10, onPageChange: vi.fn() }} /></ListPage>);
    expect(screen.getAllByText(/Showing .* of 1/)).toHaveLength(1);
  });

  it('keeps the frame pager instead of a second count when both are supplied', () => {
    viewport(true);
    render(<ListPage title="Companies" showing={{ shown: 1, total: 10 }} pagination={{ page: 1, pageSize: 10, onPageChange: vi.fn() }} paginationTotal={10} paginationShown={1}><DataTable rows={[{ id: '1' }]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} total={1} /></ListPage>);
    expect(screen.getAllByText(/Showing .* of/)).toHaveLength(1);
  });

  it('names the grouping choice once in the control', () => {
    viewport(true);
    render(<ListPage title="Orders" groupConfig={{ label: 'Group by', value: 'none', onChange: vi.fn(), options: [{ value: 'none', label: 'Group by: None' }] }} />);
    const toolbar = screen.getByTestId('list-page-toolbar');
    expect(within(toolbar).getByRole('combobox', { name: 'Group by' })).toHaveTextContent('Group by: None');
    expect(within(toolbar).queryByText('Group by', { exact: true })).not.toBeInTheDocument();
  });

  it('keeps an applied manager filter removable in the toolbar', async () => {
    viewport(true);
    const onChange = vi.fn();
    render(<ListPage title="Projects" filterBuilder={<ListFilterChips defs={[{ key: 'manager', label: 'Project manager', kind: 'select', options: [{ value: 'alex', label: 'Alex' }] }]} values={{ manager: 'alex' }} onChange={onChange} />} />);
    const toolbar = screen.getByTestId('list-page-toolbar');
    expect(within(toolbar).getByText('Alex')).toBeInTheDocument();
    await userEvent.click(within(toolbar).getByRole('button', { name: 'Project manager filter options' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /remove filter/i }));
    expect(onChange).toHaveBeenCalledWith({});
  });

  it('keeps search on the phone toolbar and puts filters and grouping in one disclosure', async () => {
    viewport(false);
    render(<ListPage title="Orders" searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search orders' }} filterBuilder={<button>Manager: Alex ×</button>} groupConfig={{ label: 'Group by', value: 'none', onChange: vi.fn(), options: [{ value: 'none', label: 'Group by: None' }] }} />);
    const toolbar = screen.getByTestId('list-page-mobile-toolbar');
    expect(within(toolbar).getByRole('searchbox', { name: 'Search orders' })).toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: /Manager/ })).not.toBeInTheDocument();
    await userEvent.click(within(toolbar).getByRole('button', { name: /Options/ }));
    expect(within(toolbar).getByRole('button', { name: /Manager/ })).toBeInTheDocument();
    expect(within(toolbar).getByRole('combobox', { name: 'Group by' })).toHaveTextContent('Group by: None');
  });
  it('shows the number of active phone filters while the options panel is closed', async () => {
    viewport(false);
    render(<ListPage title="Orders" searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search orders' }} filterBuilder={<ListFilterChips defs={[{ key: 'manager', label: 'Manager', kind: 'select', options: [{ value: 'alex', label: 'Alex' }] }]} values={{ manager: 'alex' }} onChange={vi.fn()} />} />);
    expect(await screen.findByTestId('mobile-toolbar-count')).toHaveTextContent('1');
  });

  it('uses the declared grid label when it differs from the rendered header', () => {
    viewport(true);
    render(<DataTable engine="grid" rows={[{ id: '1' }]} rowKey={r => r.id} columns={[{ key: 'id', label: 'Short label', header: 'Long header', cell: r => r.id }]} />);
    expect(within(screen.getByRole('columnheader', { name: 'Long header' })).getByText('Short label')).toBeInTheDocument();
  });

  it('places a child-owned figure strip before the toolbar', async () => {
    viewport(true);
    function Strip() {
      const target = React.useContext(ListSummaryTargetContext);
      return target ? createPortal(<div>Figure strip</div>, target) : null;
    }
    render(<ListPage title="Orders" summaryPortal searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search orders' }}><Strip /></ListPage>);
    const strip = await screen.findByText('Figure strip');
    expect(strip.compareDocumentPosition(screen.getByTestId('list-page-toolbar')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lets a normal grid grow with the page rather than limiting its height', () => {
    viewport(true);
    render(<DataTable engine="grid" rows={[{ id: '1' }]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} />);
    expect(screen.getByTestId('dt-table-branch').style.maxHeight).toBe('');
  });

  it('does not put a count footer under an empty list', () => {
    render(<ListPage title="Meetings" count={0} showing={{ shown: 0, total: 0 }}><p>No meetings yet</p></ListPage>);
    expect(screen.queryByText('Showing 0 of 0')).not.toBeInTheDocument();
  });

  it('describes a numeric list count below the title', () => {
    render(<ListPage title="Contacts" count={16} />);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('16 contacts');
  });

  it('names a count even when the title is a React element', () => {
    render(<ListPage title={<span>Contacts</span>} count={16} />);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('16 contacts');
  });

  it('can frame an empty list even without a toolbar', () => {
    render(<ListPage title="Stock" forceFrame><p>No stock yet</p></ListPage>);
    expect(screen.getByTestId('list-page-header')).toHaveClass('border-b');
  });

  it('paginates client rows after sorting and reports the visible range', async () => {
    viewport(true);
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(51 - i).padStart(2, '0') }));
    render(<DataTable engine="grid" rows={rows} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} defaultSort={{ key: 'id', dir: 'asc' }} total={51} paginateRows pagination={{ page: 1, pageSize: 50, onPageChange: vi.fn() }} />);
    expect(screen.getByText('01')).toBeInTheDocument();
    expect(screen.queryByText('51')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 to 50 of 51');
  });

  it('insets the section navigation with the framed header', () => {
    render(<ListPage title="Stock" forceFrame sectionNavigation={<nav>Stock tabs</nav>} />);
    expect(screen.getByRole('navigation').parentElement).toHaveClass('px-3');
  });

  it('pages a complete client list and keeps the page in the address', async () => {
    viewport(true);
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1).padStart(2, '0') }));
    function Address() { const location = useLocation(); return <span data-testid="address">{location.search}</span>; }
    render(<MemoryRouter><ListPage title="Orders" showing={{ shown: 51, total: 51 }}><AutoPagedDataTable rows={rows} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} /></ListPage><Address /></MemoryRouter>);
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 to 50 of 51');
    expect(screen.queryByText('51', { exact: true })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('51', { exact: true })).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('page=2');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('can page a table outside the application router', async () => {
    viewport(true);
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1) }));
    render(<AutoPagedDataTable rows={rows} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('51', { exact: true })).toBeInTheDocument();
  });

  it('keeps independent tables on their own address parameters', async () => {
    viewport(true);
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1) }));
    function Address() { const location = useLocation(); return <span data-testid="address">{location.search}</span>; }
    render(<MemoryRouter><section aria-label="First"><AutoPagedDataTable pageKey="first" rows={rows} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} /></section><section aria-label="Second"><AutoPagedDataTable pageKey="second" rows={rows} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} /></section><Address /></MemoryRouter>);
    await userEvent.click(within(screen.getByRole('region', { name: 'First' })).getByRole('button', { name: 'Next page' }));
    expect(screen.getByTestId('address')).toHaveTextContent('first=2');
    expect(within(screen.getByRole('region', { name: 'Second' })).getByRole('status')).toHaveTextContent('Showing 1 to 50 of 51');
  });

  it('loads the next cursor before presenting it as a page', async () => {
    viewport(true);
    const load = vi.fn();
    const rows = Array.from({ length: 50 }, (_, i) => ({ id: String(i + 1) }));
    const { rerender } = render(<MemoryRouter><ListPage title="Orders" showing={{ shown: 50, total: 50 }}><AutoPagedDataTable rows={rows} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} hasMore onLoadMore={load} /></ListPage></MemoryRouter>);
    expect(screen.getByRole('status')).toHaveTextContent('50 loaded');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(load).toHaveBeenCalledTimes(1);
    rerender(<MemoryRouter><ListPage title="Orders" showing={{ shown: 51, total: 51 }}><AutoPagedDataTable rows={[...rows, { id: '51' }]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} /></ListPage></MemoryRouter>);
    expect(screen.getByText('51', { exact: true })).toBeInTheDocument();
  });

  it('keeps the continuation reachable when no loaded rows match', async () => {
    const load = vi.fn();
    render(<MemoryRouter><AutoPagedDataTable rows={[] as { id: string }[]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} state="empty" hasMore onLoadMore={load} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('pages embedded lists and suppresses their count until the read is known', async () => {
    viewport(true);
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1) }));
    function Example({ known, partial = false }: { known: boolean; partial?: boolean }) {
      const list = useEmbeddedList({ id: 'embedded-test', rows, known, partial, exportEntity: 'Orders', search: r => r.id, columns: [{ key: 'id', header: 'ID', cell: r => r.id }] });
      return <ListPage title="Orders" {...list.pageProps}><DataTable {...list.tableProps} rowKey={r => r.id} /></ListPage>;
    }
    const { rerender } = render(<MemoryRouter><Example known={false} /></MemoryRouter>);
    expect(screen.queryByTestId('list-page-count')).not.toBeInTheDocument();
    rerender(<MemoryRouter><Example known /></MemoryRouter>);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('51 orders');
    rerender(<MemoryRouter><Example known partial /></MemoryRouter>);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('51 orders loaded, more available');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('51', { exact: true })).toBeInTheDocument();
  });

  it('holds server paging controls while a read is in flight', () => {
    render(<PaginationFooter total={100} shown={25} pagination={{ page: 1, pageSize: 25, onPageChange: vi.fn(), onPageSizeChange: vi.fn(), disabled: true, pageSizes: [10, 25, 50] }} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Rows per page' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: '100' })).not.toBeInTheDocument();
  });

  it('does not invent a total for a server window with more pages', () => {
    render(<WindowPaginationFooter page={2} pageSize={50} shown={50} hasMore onPageChange={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Showing 51 to 100');
    expect(screen.getByRole('status')).toHaveTextContent('50 loaded, more available');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
  });

  it('keeps native overflow available without adding a separate slider', () => {
    viewport(true);
    render(<DataTable engine="grid" rows={[{ id: '1' }]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} />);
    expect(screen.getByTestId('dt-table-branch')).toHaveClass('overflow-x-auto');
    expect(screen.queryByRole('slider', { name: 'Scroll table' })).not.toBeInTheDocument();
  });

  it('keeps the table note inside the same footer as its page count', () => {
    viewport(true);
    render(<DataTable rows={[{ id: '1' }]} rowKey={r => r.id} columns={[{ key: 'id', header: 'ID', cell: r => r.id }]} total={1} pagination={{ page: 1, pageSize: 10, onPageChange: vi.fn() }} footerNote={<span>— : internal</span>} />);
    const status = screen.getByRole('status');
    expect(status.parentElement).toHaveTextContent('— : internal');
  });

});
