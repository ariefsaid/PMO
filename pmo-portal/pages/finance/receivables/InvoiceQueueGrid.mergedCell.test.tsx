/** One cell: the client name whole, the invoice code as a muted second line, the same open control and a kept sort by code. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InvoiceQueueGrid, QueueClientCell } from './InvoiceQueueGrid';

interface Row { id: string; name: string; code: string }
const rows: Row[] = [{ id: 'a', name: 'Meridian Steel Fabrication International', code: 'DEMO-SI-240-0001' }];

function grid(onSortChange = vi.fn(), onOpen = vi.fn(), sort?: { key: string; dir: 'asc' | 'desc' }) {
  render(<InvoiceQueueGrid<Row>
    columns={[{ key: 'client', header: 'Client', size: 240, alsoSortBy: { key: 'si_number', label: 'Invoice' },
      cell: (row) => <QueueClientCell name={row.name} project={null} manager="Unassigned PM" code={<span className="record-id">{row.code}</span>} /> }]}
    groups={[{ key: 'all', label: '', tone: 'grey', rows }]}
    rowId={(row) => row.id} rowName={(row) => row.name} onOpen={onOpen} openLabel={(row) => `Open ${row.code}`}
    selected={new Set()} onSelectedChange={() => {}} selectLabel={(row) => row.name}
    nextStep={() => null} nextStepHeader="Next step" rowMenu={() => null} sort={sort} onSortChange={onSortChange}
  />);
  return { onSortChange, onOpen };
}

describe('receivables queue: the client and invoice code share one cell', () => {
  it('shows the client name whole and the invoice code muted under it, in one cell', () => {
    grid();
    const name = screen.getByText('Meridian Steel Fabrication International');
    expect(name.className).toContain('whitespace-normal');
    expect(name.className).not.toContain('text-ellipsis');
    const code = screen.getByTestId('queue-invoice-code');
    expect(code).toHaveTextContent('DEMO-SI-240-0001');
    expect(code.className).toContain('text-muted-foreground');
    expect(name.closest('td')).toBe(code.closest('td'));
    expect(screen.queryByRole('columnheader', { name: /^Invoice/ })).not.toBeInTheDocument();
  });

  it('wraps the project and manager line instead of cutting it', () => {
    render(<QueueClientCell name="Meridian Steelworks" project="Meridian Steelworks 4.2 MW Rooftop PV" manager="Diego Salvatierra" code="DEMO-SI-1" />);
    const context = screen.getByTitle('4.2 MW Rooftop PV · Diego Salvatierra');
    expect(context.className).toContain('whitespace-normal');
    expect(context.className).not.toContain('text-ellipsis');
    expect(context.className).not.toContain('whitespace-nowrap');
  });

  it('offers the invoice sort as a named icon button in the Client header, not a floating text label', () => {
    grid();
    const button = within(screen.getByRole('columnheader', { name: /Client/ })).getByRole('button', { name: /Sort by Invoice/ });
    expect(button).toHaveAttribute('data-testid', 'sort-by-si_number');
    expect(button).toHaveTextContent('');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('has no separate "#" column: the header row holds only the Client column and the grid\'s own columns', () => {
    grid();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).not.toContain('#');
    expect(screen.queryByRole('columnheader', { name: '#' })).not.toBeInTheDocument();
  });

  it('keeps the open control on the cell, named by the invoice', async () => {
    const { onOpen } = grid();
    await userEvent.click(screen.getByRole('button', { name: 'Open DEMO-SI-240-0001' }));
    expect(onOpen).toHaveBeenCalledWith(rows[0]);
  });

  it('keeps sorting by invoice code from the client header, and flips its direction', async () => {
    const { onSortChange } = grid();
    await userEvent.click(within(screen.getByRole('table')).getByTestId('sort-by-si_number'));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'si_number', dir: 'asc' });
  });

  it('flips to descending when the code sort is already ascending', async () => {
    const { onSortChange } = grid(vi.fn(), vi.fn(), { key: 'si_number', dir: 'asc' });
    const button = screen.getByTestId('sort-by-si_number');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'si_number', dir: 'desc' });
  });
});
