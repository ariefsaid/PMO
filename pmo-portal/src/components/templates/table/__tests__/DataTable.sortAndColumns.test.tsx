import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { DataTable, type Column } from '../DataTable';
import { ColumnChooser } from '../ColumnChooser';
import { useColumnVisibility } from '../useColumnVisibility';

interface Row {
  id: string;
  name: string;
  owner: string;
  amount: number | null;
}

const rows: Row[] = [
  { id: '1', name: 'Charlie', owner: 'Zara', amount: 300 },
  { id: '2', name: 'Alpha', owner: 'Ben', amount: null },
  { id: '3', name: 'Bravo', owner: 'Amy', amount: 1200 },
];

const columns: Column<Row>[] = [
  { key: 'name', header: 'Name', kind: 'primary', cell: (r) => r.name, exportValue: (r) => r.name },
  { key: 'owner', header: 'Owner', cell: (r) => r.owner, exportValue: (r) => r.owner },
  {
    key: 'amount',
    header: 'Amount',
    kind: 'money',
    cell: (r) => (r.amount == null ? '—' : `$${r.amount}`),
    sortValue: (r) => r.amount,
  },
];

function wrapUser(userId: string, node: React.ReactNode) {
  const value = { currentUser: { id: userId, org_id: 'org-1' } } as unknown as AuthContextValue;
  return <AuthContext.Provider value={value}>{node}</AuthContext.Provider>;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DataTable built-in sorting (on by default)', () => {
  it('sorts ascending, descending, and back to default order when clicking any column header', async () => {
    const user = userEvent.setup();
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);

    const getOrder = () =>
      screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);

    expect(getOrder()).toEqual(['Charlie', 'Alpha', 'Bravo']);

    const nameHeader = screen.getByRole('columnheader', { name: 'Name' });
    expect(nameHeader).toHaveAttribute('aria-sort', 'none');

    await user.click(within(nameHeader).getByRole('button'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(getOrder()).toEqual(['Alpha', 'Bravo', 'Charlie']);

    await user.click(within(nameHeader).getByRole('button'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
    expect(getOrder()).toEqual(['Charlie', 'Bravo', 'Alpha']);

    await user.click(within(nameHeader).getByRole('button'));
    expect(nameHeader).toHaveAttribute('aria-sort', 'none');
    expect(getOrder()).toEqual(['Charlie', 'Alpha', 'Bravo']);

    // Nothing renders above the column headers (no top scroll/pager arrow buttons)
    expect(screen.queryByRole('button', { name: /scroll table/i })).not.toBeInTheDocument();
  });

  it('sorts numeric columns numerically and keeps blank/null values at the bottom in both directions', async () => {
    const user = userEvent.setup();
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);

    const getOrder = () =>
      screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);

    const amountHeader = screen.getByRole('columnheader', { name: 'Amount' });
    await user.click(within(amountHeader).getByRole('button'));
    expect(getOrder()).toEqual(['Charlie', 'Bravo', 'Alpha']);

    await user.click(within(amountHeader).getByRole('button'));
    expect(getOrder()).toEqual(['Bravo', 'Charlie', 'Alpha']);
  });

  it('respects sortable={false} on a column or on the whole table', () => {
    const noSortCols: Column<Row>[] = [
      { key: 'name', header: 'Name', cell: (r) => r.name },
      { key: 'owner', header: 'Owner', cell: (r) => r.owner, sortable: false },
    ];
    render(<DataTable engine="table" rows={rows} columns={noSortCols} rowKey={(r) => r.id} />);
    expect(within(screen.getByRole('columnheader', { name: 'Name' })).getByRole('button')).toBeInTheDocument();
    expect(within(screen.getByRole('columnheader', { name: 'Owner' })).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('ColumnChooser & useColumnVisibility (persisted per person, per list)', () => {
  function Harness({ listId = 'test-list' }: { listId?: string }) {
    const visibility = useColumnVisibility(listId, columns);
    return (
      <div>
        <ColumnChooser {...visibility.columnsConfig} />
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          tableId={listId}
          hiddenColumns={visibility.hiddenColumns}
        />
      </div>
    );
  }

  it('hides and shows a column and persists the choice per person and per list across reload', async () => {
    const user = userEvent.setup();
    const { unmount } = render(wrapUser('user-a', <Harness listId="projects-test" />));

    expect(screen.getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Columns/i }));
    const ownerToggle = await screen.findByRole('menuitemcheckbox', { name: 'Owner' });
    expect(ownerToggle).toHaveAttribute('aria-checked', 'true');
    // Primary column is locked and cannot be unchecked
    const nameToggle = screen.getByRole('menuitemcheckbox', { name: 'Name' });
    expect(nameToggle).toHaveAttribute('aria-disabled', 'true');

    await user.click(ownerToggle);
    expect(screen.queryByRole('columnheader', { name: 'Owner' })).not.toBeInTheDocument();

    // Unmount and remount as the same user -> choice survives reload
    unmount();
    const { unmount: unmount2 } = render(wrapUser('user-a', <Harness listId="projects-test" />));
    expect(screen.queryByRole('columnheader', { name: 'Owner' })).not.toBeInTheDocument();

    // Different user sees default columns (per person)
    unmount2();
    const { unmount: unmount3 } = render(wrapUser('user-b', <Harness listId="projects-test" />));
    expect(screen.getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();

    // Same user on a different list sees default columns (per list)
    unmount3();
    render(wrapUser('user-a', <Harness listId="other-list" />));
    expect(screen.getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();
  });
});
