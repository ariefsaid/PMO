import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { GroupHeader } from '@/src/components/blocks/GroupHeader';
import { DataTable, type Column } from '../DataTable';

interface Row { id: string; person: string; projects: string; hours: number }
const rows: Row[] = [{ id: 'r1', person: 'Ana Lee', projects: 'Synthetic tower with a long name, Synthetic bridge with a long name', hours: 10 }];
const columns: Column<Row>[] = [
  { key: 'person', header: 'Person', kind: 'primary', cell: (row) => row.person },
  { key: 'projects', header: 'Projects', cell: (row) => row.projects },
  { key: 'hours', header: 'Hours', kind: 'number', cell: (row) => row.hours },
];
const width = (name: string) => Number(screen.getByRole('separator', { name: `Resize ${name} column` }).getAttribute('aria-valuenow'));

/** Every letter is 8 px wide and the card is 1000 px wide. */
function layout() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.tagName === 'TD' ? 100 : 0; });
  vi.spyOn(document, 'createRange').mockImplementation(() => {
    let text = '';
    return {
      selectNodeContents: (node: Node) => { text = node.textContent ?? ''; },
      getClientRects: () => [{ left: 0, right: text.length * 8, top: 0, width: text.length * 8 }],
    } as unknown as Range;
  });
}

afterEach(() => { vi.restoreAllMocks(); });

describe('DataTable grid column widths', () => {
  it('gives spare width to the text that wraps, not to the first column', async () => {
    layout();
    render(<DataTable<Row> rows={rows} columns={columns} rowKey={(row) => row.id} />);
    await waitFor(() => expect(width('Projects')).toBeGreaterThanOrEqual(rows[0].projects.length * 8));
    expect(width('Person')).toBeLessThan(width('Projects'));
    expect(width('Person') + width('Projects') + width('Hours')).toBeLessThanOrEqual(1000);
  });

  it('takes no width from other columns for a text the page ends in an ellipsis', async () => {
    layout();
    const long = 'Synthetic surge device for the north roof'; // 8 px a letter
    const clipped = (element: React.ReactNode): Column<Row>[] => [
      columns[0], { key: 'title', header: 'Title', cell: () => element }, { ...columns[1], cell: () => 'word '.repeat(300) }, columns[2],
    ];
    const { unmount } = render(<DataTable<Row> rows={rows} columns={clipped(<div style={{ whiteSpace: 'nowrap' }}>{long}</div>)} rowKey={(row) => row.id} />);
    await waitFor(() => expect(width('Title')).toBeGreaterThanOrEqual(long.length * 8));
    unmount();
    render(<DataTable<Row> rows={rows} columns={clipped(<div className="truncate" style={{ whiteSpace: 'nowrap' }}>{long}</div>)} rowKey={(row) => row.id} />);
    await waitFor(() => expect(width('Projects')).toBeGreaterThan(500));
    expect(width('Title')).toBeLessThan(long.length * 8);
  });

  it('keeps compact rows compact', () => {
    render(<DataTable<Row> compactRows rows={rows} columns={columns} rowKey={(row) => row.id} />);
    for (const cell of within(screen.getAllByRole('row')[1]).getAllByRole('cell')) {
      expect(cell).toHaveClass('py-0.5');
      expect(cell).not.toHaveClass('py-1.5');
    }
  });

  it('draws one size of header text, sortable or not', () => {
    render(<DataTable<Row> rows={rows} columns={[columns[0], { ...columns[1], sortable: false }]} rowKey={(row) => row.id} />);
    for (const header of screen.getAllByRole('columnheader')) {
      expect(header).toHaveClass('text-sm');
      expect(header).not.toHaveClass('text-xs');
    }
  });

  it('hides its own chevron when the group label draws one', () => {
    render(<DataTable<Row> rows={rows} columns={columns} rowKey={(row) => row.id} groupBy={() => 'open'} groupLabel={() => <GroupHeader label="Open" />} />);
    const toggle = screen.getByRole('button', { name: /Open/ });
    expect(toggle.querySelectorAll('svg')).toHaveLength(2);
    expect(toggle).toHaveClass('has-[[data-group-tone]]:[&>svg]:hidden');
  });
});
