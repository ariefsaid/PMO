/**
 * A page that names its rows for a selector gets the name on the ROW element itself — the `<tr>` at
 * desktop width and the card `<li>` on a phone — never repeated on a cell, so a selector scoped to a
 * record reaches every cell of that record.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DataTable, type Column } from '../DataTable';

interface Row { id: string; name: string; value: number }
const rows: Row[] = [{ id: 'a1', name: 'Alpha', value: 10 }, { id: 'b2', name: 'Beta', value: 20 }];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Name', cell: (r) => r.name },
  { key: 'value', header: 'Value', align: 'num', cell: (r) => r.value },
];

function mockViewport(isDesktop: boolean) {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: isDesktop, media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
}
afterEach(() => vi.unstubAllGlobals());

const table = () => render(
  <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} rowTestId={(r) => `row-${r.id}`} />,
);

describe.each([['desktop table', true, 'TR'], ['phone cards', false, 'LI']] as const)('DataTable rowTestId (%s)', (_label, desktop, tag) => {
  it('puts each row test id on the row element, and every cell of that record is inside it', () => {
    mockViewport(desktop);
    table();
    const row = screen.getByTestId('row-a1');
    expect(row.tagName).toBe(tag);
    expect(within(row).getByText('Alpha')).toBeInTheDocument();
    expect(within(row).getByText('10')).toBeInTheDocument();
    expect(screen.getByTestId('row-b2')).toHaveTextContent('Beta');
  });

  it('keeps the id off the cells, so it addresses the record once', () => {
    mockViewport(desktop);
    table();
    const row = screen.getByTestId('row-a1');
    expect(row.querySelectorAll('[data-testid]')).toHaveLength(0);
    expect(screen.getAllByTestId('row-a1')).toHaveLength(1);
  });
});

describe('DataTable rowTestId absent per row', () => {
  it('a row with no test id carries no attribute, and no empty one is rendered', () => {
    mockViewport(true);
    render(
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} rowTestId={(r) => (r.id === 'b2' ? undefined : `row-${r.id}`)} />,
    );
    expect(screen.getByTestId('row-a1')).toBeInTheDocument();
    expect(screen.queryByTestId('row-b2')).toBeNull();
    expect(document.querySelectorAll('[data-testid=""]')).toHaveLength(0);
  });

  it('a table without the prop renders rows with no test id of their own', () => {
    mockViewport(true);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(screen.getAllByRole('row').some((row) => row.hasAttribute('data-testid'))).toBe(false);
  });
});
