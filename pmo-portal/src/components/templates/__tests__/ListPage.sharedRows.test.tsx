import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ListPage } from '../ListPage';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';

interface Row { id: string; name: string; amount: number }
const rows: Row[] = [{ id: '1', name: 'Alpha', amount: 30 }, { id: '2', name: 'Beta', amount: 10 }, { id: '3', name: 'Gamma', amount: 20 }];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Name', kind: 'primary', cell: (r) => r.name },
  { key: 'amount', header: 'Amount', cell: (r) => String(r.amount), sortValue: (r) => r.amount },
];
function viewport(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}
beforeEach(() => { window.localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

const views = [{ value: '', label: 'All' }, { value: 'open', label: 'Open' }];

describe('every list opens on an All view that shows its count', () => {
  it('puts the unfiltered count on the All tab', () => {
    viewport(true);
    render(<ListPage title="Invoices" count={7} viewsConfig={{ options: views, value: '', onChange: vi.fn(), ariaLabel: 'Status', semantics: 'toggle' }} />);
    expect(screen.getByRole('button', { name: /^All\s*7$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });
  it('shows a count of zero on the All tab', () => {
    viewport(true);
    render(<ListPage title="Invoices" count={0} viewsConfig={{ options: views, value: '', onChange: vi.fn(), ariaLabel: 'Status', semantics: 'toggle' }} />);
    expect(screen.getByRole('button', { name: /^All\s*0$/ })).toBeInTheDocument();
  });
  it('keeps the unfiltered total on the All tab while a filter narrows the list', () => {
    viewport(true);
    render(<ListPage title="Invoices" count={0} showing={{ shown: 0, total: 27 }} viewsConfig={{ options: views, value: '', onChange: vi.fn(), ariaLabel: 'Status', semantics: 'toggle' }} />);
    expect(screen.getByRole('button', { name: /^All\s*27$/ })).toBeInTheDocument();
  });
  it('leaves a list that gives its own counts alone', () => {
    viewport(true);
    render(<ListPage title="Invoices" count={7} viewsConfig={{ options: [{ value: '', label: 'All', count: 9 }, { value: 'open', label: 'Open', count: 2 }], value: '', onChange: vi.fn(), ariaLabel: 'Status', semantics: 'toggle' }} />);
    expect(screen.getByRole('button', { name: /^All\s*9$/ })).toBeInTheDocument();
  });
});

describe('the empty and no-match states take the record name', () => {
  it('says "No invoices match these filters." and offers "Clear all filters"', async () => {
    viewport(true);
    const clear = vi.fn();
    render(<DataTable<Row> rows={[]} columns={columns} rowKey={(r) => r.id} state="empty" recordName="invoices" filteredEmpty={{ onClearFilters: clear }} />);
    expect(screen.getByText('No invoices match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(clear).toHaveBeenCalledOnce();
  });
  it('says "No invoices yet." and keeps the create action the list passes', () => {
    viewport(true);
    render(<DataTable<Row> rows={[]} columns={columns} rowKey={(r) => r.id} state="empty" recordName="invoices" emptyAction={{ label: 'New invoice', onClick: vi.fn() }} />);
    expect(screen.getByText('No invoices yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New invoice' })).toBeInTheDocument();
  });
  it('has the Indonesian lines', () => {
    const id = JSON.parse(readFileSync(join(process.cwd(), 'public/locales/id/ui.json'), 'utf8'));
    expect(id.listState.noMatch).toBe('Tidak ada {{record}} yang cocok dengan filter ini.');
    expect(id.listState.empty).toBe('Belum ada {{record}}.');
    expect(id.listState.clearAllFilters).toBe('Hapus semua filter');
  });
});

describe('the phone toolbar row', () => {
  it('holds the view, a sort and Options in one row with the count below, and the sort reorders the cards', async () => {
    viewport(false);
    render(
      <ListPage title="Invoices" toolbarCount="3 invoices"
        searchConfig={{ value: '', onChange: vi.fn(), ariaLabel: 'Search invoices' }}
        viewsConfig={{ options: views, value: '', onChange: vi.fn(), ariaLabel: 'Status', semantics: 'toggle' }}
        groupConfig={{ label: 'Group by', value: 'none', onChange: vi.fn(), options: [{ value: 'none', label: 'None' }] }}>
        <DataTable<Row> rows={rows} columns={columns} rowKey={(r) => r.id} cardBelow={640} />
      </ListPage>,
    );
    const row = screen.getByTestId('list-page-phone-controls');
    expect(within(row).getByRole('combobox', { name: 'Status' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /Options/ })).toBeInTheDocument();
    const sort = await within(row).findByRole('combobox', { name: 'Sort' });
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('3 invoices');
    await userEvent.selectOptions(sort, 'amount:asc');
    const names = within(screen.getByTestId('dt-card-branch')).getAllByRole('listitem').map((li) => li.textContent);
    expect(names[0]).toContain('Beta');
    expect(names[2]).toContain('Alpha');
  });
});

describe('a list that owns its sort still gets the phone sort', () => {
  it('draws the sort when the list passes onSortChange, and reports the exact choice', async () => {
    viewport(false);
    const onSortChange = vi.fn();
    const plain: Column<Row>[] = [
      { key: 'name', header: 'Name', kind: 'primary', cell: (r) => r.name },
      { key: 'amount', header: 'Amount', cell: (r) => String(r.amount) },
    ];
    render(
      <ListPage title="Invoices" viewsConfig={{ options: views, value: '', onChange: vi.fn(), ariaLabel: 'Status', semantics: 'toggle' }}>
        <DataTable<Row> rows={rows} columns={plain} rowKey={(r) => r.id} cardBelow={640} sort={undefined} onSort={vi.fn()} onSortChange={onSortChange} />
      </ListPage>,
    );
    const sort = await within(screen.getByTestId('list-page-phone-controls')).findByRole('combobox', { name: 'Sort' });
    await userEvent.selectOptions(sort, 'amount:desc');
    expect(onSortChange).toHaveBeenCalledWith({ key: 'amount', dir: 'desc' });
  });
});
