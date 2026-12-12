import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPage } from './ListPage';
import { DataTable } from './table/DataTable';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';

function viewport(desktop: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: desktop, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}
afterEach(() => vi.unstubAllGlobals());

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
    render(<ListPage title="Orders" groupConfig={{ label: 'Group by', value: 'none', onChange: vi.fn(), options: [{ value: 'none', label: 'Group: None' }] }} />);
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
    render(<ListPage title="Orders" searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search orders' }} filterBuilder={<button>Manager: Alex ×</button>} groupConfig={{ label: 'Group by', value: 'none', onChange: vi.fn(), options: [{ value: 'none', label: 'Group: None' }] }} />);
    const toolbar = screen.getByTestId('list-page-mobile-toolbar');
    expect(within(toolbar).getByRole('searchbox', { name: 'Search orders' })).toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: /Manager/ })).not.toBeInTheDocument();
    await userEvent.click(within(toolbar).getByRole('button', { name: /Options/ }));
    expect(within(toolbar).getByRole('button', { name: /Manager/ })).toBeInTheDocument();
    expect(within(toolbar).getByRole('combobox', { name: 'Group by' })).toHaveTextContent('Group by: None');
  });
});
