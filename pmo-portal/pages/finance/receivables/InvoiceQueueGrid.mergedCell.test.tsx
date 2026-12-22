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

  it('keeps the open control on the cell, named by the invoice', async () => {
    const { onOpen } = grid();
    await userEvent.click(screen.getByRole('button', { name: 'Open DEMO-SI-240-0001' }));
    expect(onOpen).toHaveBeenCalledWith(rows[0]);
  });

  it('offers one sort menu in the Client header that says in words what it sorts by', async () => {
    grid();
    const header = screen.getByRole('columnheader', { name: /Client/ });
    const trigger = within(header).getByRole('button', { name: 'Sort order' });
    expect(trigger).toHaveAttribute('data-testid', 'queue-sort-menu');
    expect(trigger).toHaveTextContent('Sort');
    await userEvent.click(trigger);
    const items = screen.getAllByRole('menuitemradio').map((item) => item.textContent);
    expect(items).toEqual(['Client, A to Z', 'Client, Z to A', 'Invoice number, low to high', 'Invoice number, high to low']);
  });

  it('sorts by invoice number in both directions from the menu', async () => {
    const { onSortChange } = grid();
    await userEvent.click(screen.getByTestId('queue-sort-menu'));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Invoice number, low to high' }));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'si_number', dir: 'asc' });
    await userEvent.click(screen.getByTestId('queue-sort-menu'));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Invoice number, high to low' }));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'si_number', dir: 'desc' });
  });

  it('sorts by client from the menu and marks the active choice', async () => {
    const { onSortChange } = grid(vi.fn(), vi.fn(), { key: 'si_number', dir: 'asc' });
    await userEvent.click(screen.getByTestId('queue-sort-menu'));
    expect(screen.getByRole('menuitemradio', { name: 'Invoice number, low to high' })).toBeChecked();
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Client, Z to A' }));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'client', dir: 'desc' });
  });

  it('opens with the keyboard', async () => {
    grid();
    screen.getByTestId('queue-sort-menu').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4);
  });
});
