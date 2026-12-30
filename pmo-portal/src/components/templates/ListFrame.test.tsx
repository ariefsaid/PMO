import React from 'react';
import { createPortal } from 'react-dom';
import { MemoryRouter, useLocation } from 'react-router';
import { AutoPagedDataTable } from './table/AutoPagedDataTable';
import { PaginationFooter, WindowPaginationFooter } from './table/PaginationFooter';
import { ListSummaryTargetContext } from './ListSummaryTargetContext';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, within } from '@testing-library/react';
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
  it('draws no card of its own for a list inside another list\'s card, so no square corner shows over the rounded one', () => {
    viewport(true);
    const { container } = render(
      <ListPage title="Outer" forceFrame>
        <ListPage title="Inner" hideHeader forceFrame><div>rows</div></ListPage>
      </ListPage>,
    );
    const cards = Array.from(container.querySelectorAll('[data-slot=card]'));
    expect(cards).toHaveLength(2);
    expect(cards[0].className).not.toContain('bg-transparent');
    expect(cards[1].className).toContain('bg-transparent');
    expect(cards[1].className).toContain('rounded-none');
    // Desktop keeps the nested table frame as it is; a phone squares it (only its dividing line stays).
    expect(cards[1].className).not.toContain('border-x-0');
  });

  it('squares the nested list table frame on a phone, so only its dividing line shows inside the outer card', () => {
    viewport(false);
    const { container } = render(
      <ListPage title="Outer" forceFrame>
        <ListPage title="Inner" hideHeader forceFrame><div>rows</div></ListPage>
      </ListPage>,
    );
    const cards = Array.from(container.querySelectorAll('[data-slot=card]'));
    expect(cards[1].className).toContain('border-x-0');
    expect(cards[1].className).toContain('border-b-0');
  });

  it('uses a neutral singular for a single result and preserves the supplied count line', () => {
    viewport(true);
    const example = (count?: number, countLine?: string) => (
      <ListPage title="Companies" count={count} countLine={countLine}><div /></ListPage>
    );
    const { rerender } = render(example());
    expect(screen.queryByTestId('list-page-count')).not.toBeInTheDocument();
    rerender(example(1));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 result');
    rerender(example(1, '1 active company'));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 active company');
    rerender(example(2));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('2 companies');
  });

  it('distinguishes search results from the full list and keeps specific count descriptions', () => {
    viewport(true);
    const example = (value: string, count?: number, resultCount?: number, countLine?: string) => (
      <ListPage title="My Tasks" count={count} countLine={countLine}
        searchConfig={{ value, onChange: vi.fn(), ariaLabel: 'Search', resultCount }}><div /></ListPage>
    );
    const { rerender } = render(example('pump'));
    expect(screen.queryByTestId('list-page-count')).not.toBeInTheDocument();
    rerender(example('pump', 0, 0));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('0 results');
    rerender(example('pump', 2, 2));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('2 results');
    rerender(example('pump', 2, 2, '2 of 16 tasks'));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('2 of 16 tasks');
    rerender(example('pump', 16, 2));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('16 my tasks');
    rerender(example('  ', 16, 16));
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('16 my tasks');
  });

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
    expect(within(toolbar).getByRole('combobox', { name: 'Group by' })).toHaveTextContent(/^Group by$/);
    expect(within(toolbar).getAllByText('Group by', { exact: true })).toHaveLength(1);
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
    expect(within(toolbar).getByRole('combobox', { name: 'Group by' })).toHaveTextContent(/^Group by$/);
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

  it('distinguishes search matches from the current page range in an embedded list', async () => {
    viewport(true);
    const rows = [{ id: 'North' }, { id: 'South' }, { id: 'West' }];
    function Example() {
      const list = useEmbeddedList({ id: 'embedded-search', rows, exportEntity: 'Sites', search: r => r.id, columns: [{ key: 'id', header: 'ID', cell: r => r.id }] });
      return <ListPage title="Sites" {...list.pageProps}><DataTable {...list.tableProps} rowKey={r => r.id} /></ListPage>;
    }
    render(<MemoryRouter><Example /></MemoryRouter>);
    const search = screen.getByLabelText('Search this list');
    await userEvent.type(search, 'th');
    expect(screen.getByText('2 matches out of 3')).toBeVisible();
    await userEvent.clear(search);
    await userEvent.type(search, 'North');
    expect(screen.getByText('1 match out of 3')).toBeVisible();
    expect(screen.queryByText('Showing 1 of 3')).toBeNull();
  });

  it('withholds the showing range and result count of an embedded list until its read is known', () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1) }));
    const spec = { id: 'embedded-unknown', exportEntity: 'Orders', search: (r: { id: string }) => r.id, columns: [{ key: 'id', header: 'ID', cell: (r: { id: string }) => r.id }] };
    const wrapper = ({ children }: { children: React.ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;

    const pending = renderHook(() => useEmbeddedList({ ...spec, rows, known: false, partial: true }), { wrapper });
    expect(pending.result.current.pageProps.count).toBeUndefined();
    expect(pending.result.current.pageProps.showing).toBeUndefined();
    expect(pending.result.current.pageProps.searchConfig.resultCount).toBeUndefined();
    act(() => pending.result.current.pageProps.searchConfig.onChange('absent'));
    expect(pending.result.current.missProps.filteredEmpty).toBeUndefined();
    pending.unmount();

    const known = renderHook(() => useEmbeddedList({ ...spec, rows, known: true, partial: true }), { wrapper });
    expect(known.result.current.pageProps.showing).toEqual({ shown: 51, total: 51 });
    expect(known.result.current.pageProps.searchConfig.resultCount).toBe(51);
    act(() => known.result.current.pageProps.searchConfig.onChange('absent'));
    expect(known.result.current.missProps.filteredEmpty).toBeUndefined();
    known.unmount();

    const empty = renderHook(() => useEmbeddedList({ ...spec, rows: [], known: true }), { wrapper });
    expect(empty.result.current.pageProps.showing).toEqual({ shown: 0, total: 0 });
    expect(empty.result.current.pageProps.searchConfig.resultCount).toBe(0);
  });

  it('explains a search or filter that narrows a known set to zero, and keeps the original empty advice', async () => {
    viewport(true);
    function Example({ rows }: { rows: { id: string }[] }) {
      const list = useEmbeddedList({ id: 'embedded-miss', rows, exportEntity: 'Orders', search: r => r.id, columns: [{ key: 'id', header: 'ID', cell: r => r.id }] });
      return <ListPage title="Orders" {...list.pageProps}><DataTable {...list.tableProps} {...list.missProps} rowKey={r => r.id} emptyTitle="No orders yet" emptySub="Add the first order." /></ListPage>;
    }
    const { rerender } = render(<MemoryRouter><Example rows={[{ id: 'a1' }]} /></MemoryRouter>);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search this list' }), 'zzz');
    expect(screen.getByText('No matches for the current search or filters.')).toBeInTheDocument();
    expect(screen.queryByText('No orders yet')).not.toBeInTheDocument();
    expect(screen.queryByText('Add the first order.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(screen.getByText('a1')).toBeInTheDocument();
    rerender(<MemoryRouter><Example rows={[]} /></MemoryRouter>);
    expect(screen.getByText('No orders yet')).toBeInTheDocument();
    expect(screen.getByText('Add the first order.')).toBeInTheDocument();
    expect(screen.queryByText('No matches for the current search or filters.')).not.toBeInTheDocument();
  });

  it('holds server paging controls while a read is in flight', () => {
    render(<PaginationFooter total={100} shown={25} pagination={{ page: 1, pageSize: 25, onPageChange: vi.fn(), onPageSizeChange: vi.fn(), disabled: true, pageSizes: [10, 25, 50] }} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Rows per page' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: '100' })).not.toBeInTheDocument();
  });

  it('shows arrows alone on a phone, and each control keeps its name', () => {
    render(<PaginationFooter total={100} shown={25} pagination={{ page: 2, pageSize: 25, onPageChange: vi.fn() }} />);
    expect(within(screen.getByRole('button', { name: 'Previous page' })).getByText('Previous')).toHaveClass('max-sm:hidden');
    expect(within(screen.getByRole('button', { name: 'Next page' })).getByText('Next')).toHaveClass('max-sm:hidden');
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
