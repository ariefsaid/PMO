import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DataTable, type Column } from '../DataTable';

interface Row { id: string; project: string }
const rows: Row[] = [{ id: 'r1', project: 'Meridian Steelworks 4.2 MW Rooftop PV' }];

function desktop() {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width'), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
}

describe('grid cell holds a column\'s own .truncate span', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rewrites .truncate inside the cell to wrap, and keeps date cells on one line', () => {
    desktop();
    const columns: Column<Row>[] = [
      { key: 'name', header: 'Name', kind: 'primary', cell: (row) => row.id },
      { key: 'project', header: 'Project', cell: (row) => <span className="truncate">{row.project}</span> },
      { key: 'when', header: 'When', kind: 'date', cell: () => <span className="truncate">10 Jan 2027</span> },
    ];
    render(<DataTable<Row> engine="grid" rows={rows} columns={columns} rowKey={(row) => row.id} />);
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    const project = cells.find((cell) => cell.textContent === rows[0].project)!;
    expect(project).toHaveClass('[&_.truncate]:whitespace-normal', '[&_.truncate]:overflow-visible', '[&_.truncate]:text-clip', '[&_.truncate]:break-words');
    const date = cells.find((cell) => cell.textContent === '10 Jan 2027')!;
    expect(date).toHaveClass('[&_.truncate]:whitespace-nowrap');
    expect(date).not.toHaveClass('[&_.truncate]:whitespace-normal');
  });
});
