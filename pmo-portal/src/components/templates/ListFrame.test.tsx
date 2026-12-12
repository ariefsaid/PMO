import React from 'react';
import { createPortal } from 'react-dom';
import { ListSummaryTargetContext } from './ListSummaryTargetContext';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPage } from './ListPage';
import { DataTable } from './table/DataTable';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';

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
