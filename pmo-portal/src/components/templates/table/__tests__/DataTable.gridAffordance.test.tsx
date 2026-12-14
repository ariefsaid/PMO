import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from '../DataTable';

type Row = { id: string; name: string };
const rows: Row[] = [{ id: '1', name: 'Openable' }, { id: '2', name: 'Static' }];
const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: row => row.name }];

afterEach(() => vi.unstubAllGlobals());
describe('grid row affordances', () => {
  it('shows hover and pointer only on rows that open', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: query.includes('min-width'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    const onActivate = vi.fn();
    const { rerender } = render(<DataTable engine="grid" rows={rows} columns={columns} rowKey={r => r.id} rowLabel={r => r.id === '2' ? '' : r.name} onActivate={onActivate} />);
    const open = screen.getByText('Openable').closest('tr');
    const closed = screen.getByText('Static').closest('tr');
    expect(open).toHaveClass('cursor-pointer', 'hover:bg-muted/40');
    expect(closed).not.toHaveClass('cursor-pointer', 'hover:bg-muted/40');
    await userEvent.click(screen.getByText('Static'));
    expect(onActivate).not.toHaveBeenCalled();
    rerender(<DataTable engine="grid" rows={rows} columns={columns} rowKey={r => r.id} />);
    expect(screen.getByText('Openable').closest('tr')).not.toHaveClass('cursor-pointer', 'hover:bg-muted/40');
  });
});
