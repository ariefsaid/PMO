/** The invoice code has its own column; the client cell is two lines (name, then project and manager); there is no extra sort control. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InvoiceQueueGrid, QueueClientCell } from './InvoiceQueueGrid';

interface Row { id: string; name: string; code: string }
const rows: Row[] = [{ id: 'a', name: 'Meridian Steel Fabrication International', code: 'DEMO-SI-240-0001' }];

function grid(onSortChange = vi.fn(), onOpen = vi.fn(), sort?: { key: string; dir: 'asc' | 'desc' }) {
  render(<InvoiceQueueGrid<Row>
    columns={[
      { key: 'client', header: 'Client', size: 240, cell: (row) => <QueueClientCell name={row.name} project={null} manager="Unassigned PM" /> },
      { key: 'si_number', header: 'Invoice', size: 160, cell: (row) => <span className="record-id">{row.code}</span> },
    ]}
    groups={[{ key: 'all', label: '', tone: 'grey', rows }]}
    rowId={(row) => row.id} rowName={(row) => row.name} onOpen={onOpen} openLabel={(row) => `Open ${row.code}`}
    selected={new Set()} onSelectedChange={() => {}} selectLabel={(row) => row.name}
    nextStep={() => null} nextStepHeader="Next step" rowMenu={() => null} sort={sort} onSortChange={onSortChange}
  />);
  return { onSortChange, onOpen };
}

describe('receivables queue: the invoice code has its own column', () => {
  it('shows the invoice code in an Invoice column, not inside the client cell', () => {
    grid();
    expect(screen.getByRole('columnheader', { name: /^Invoice/ })).toBeInTheDocument();
    const code = screen.getByText('DEMO-SI-240-0001');
    const name = screen.getByText('Meridian Steel Fabrication International');
    expect(name.className).toContain('whitespace-normal');
    expect(name.className).not.toContain('text-ellipsis');
    expect(name.closest('td')).not.toBe(code.closest('td'));
    expect(name.closest('td')).not.toHaveTextContent('DEMO-SI-240-0001');
    expect(screen.queryByTestId('queue-invoice-code')).not.toBeInTheDocument();
  });

  it('has no separate sort control: sorting is the column headers', () => {
    grid();
    expect(screen.queryByTestId('queue-sort-menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sort order' })).not.toBeInTheDocument();
  });

  it('sorts by invoice number from the Invoice header', async () => {
    const { onSortChange } = grid();
    await userEvent.click(within(screen.getByRole('columnheader', { name: /^Invoice/ })).getByRole('button'));
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'si_number', dir: 'asc' });
  });

  it('shows the name on at most two lines and the project and manager on one cut line with the full text in its title', () => {
    render(<QueueClientCell name="Meridian Steelworks" project="Meridian Steelworks 4.2 MW Rooftop PV" manager="Diego Salvatierra" />);
    expect(screen.getByTitle('Meridian Steelworks').className).toContain('line-clamp-2');
    const context = screen.getByTitle('4.2 MW Rooftop PV · Diego Salvatierra');
    expect(context.className).toContain('text-ellipsis');
    expect(context.className).toContain('whitespace-nowrap');
  });

  it('leaves out the words of the project that repeat the client name', () => {
    render(<QueueClientCell name="Cascade Foods Processing" project="Cascade Foods 6.0 MW Ground-Mount PV" manager="Diego Salvatierra" />);
    expect(screen.getByTitle('6.0 MW Ground-Mount PV · Diego Salvatierra')).toBeInTheDocument();
    render(<QueueClientCell name="PT Alpha" project="PT Beta Rooftop" manager="Sam" />);
    expect(screen.getByTitle('PT Beta Rooftop · Sam')).toBeInTheDocument();
  });

  it('keeps the open control on the cell, named by the invoice', async () => {
    const { onOpen } = grid();
    await userEvent.click(screen.getByRole('button', { name: 'Open DEMO-SI-240-0001' }));
    expect(onOpen).toHaveBeenCalledWith(rows[0]);
  });

  it('keeps an open row menu open when the page draws again with new callbacks', () => {
    const page = () => <InvoiceQueueGrid<Row>
      columns={[{ key: 'client', header: 'Client', cell: (row) => row.name }]}
      groups={[{ key: 'all', label: '', tone: 'grey', rows }]}
      rowId={(row) => row.id} rowName={(row) => row.name} onOpen={() => {}} openLabel={(row) => `Open ${row.code}`}
      selected={new Set()} onSelectedChange={() => {}} selectLabel={(row) => row.name}
      nextStep={() => ({ label: 'Review', onClick: () => {} })} nextStepHeader="Next step"
      rowMenu={() => <details><summary>Menu of this row</summary>Assign project</details>} onSortChange={() => {}}
    />;
    const { rerender } = render(page());
    const menu = screen.getByText('Menu of this row').closest('details')!;
    menu.open = true;
    const step = screen.getByRole('button', { name: /^Review/ });
    rerender(page());
    expect(screen.getByText('Menu of this row').closest('details')).toBe(menu);
    expect(menu.open).toBe(true);
    expect(screen.getByRole('button', { name: /^Review/ })).toBe(step);
  });
});
