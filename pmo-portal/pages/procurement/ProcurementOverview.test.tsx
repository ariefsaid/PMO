import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { formatCurrency } from '@/src/lib/format';
import { itemsNetTotal } from '@/src/lib/itemsNet';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import { ProcurementOverview } from './ProcurementOverview';
import userEvent from '@testing-library/user-event';

vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => true }));

const detail = {
  id: 'p1', code: 'PR-1', currency: 'USD', total_value: 0.3, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  needed_by: null, rental_from: null, rental_to: null,
  items: [
    { id: 'i1', name: 'Cable', description: null, quantity: 3, rate: 0.1 },
    // The raw float product 0.25 x 1.98 = 0.495 shows $0; the shared cents code rounds to 0.50 and shows $1.
    { id: 'i2', name: 'Washer', description: null, quantity: 0.25, rate: 1.98 },
  ],
} as unknown as ProcurementDetail;

const renderIt = () => render(<ProcurementOverview p={detail} detailRows={[{ label: 'Project', value: 'Site' }]} />);

describe('ProcurementOverview', () => {
  it('shows a line amount from the shared money code, the same as the total', () => {
    renderIt();
    for (const [name, quantity, rate] of [['Cable', 3, 0.1], ['Washer', 0.25, 1.98]] as const) {
      const shared = formatCurrency(itemsNetTotal([{ quantity, rate }])!, 'USD');
      expect(screen.getByRole('row', { name: new RegExp(name) })).toHaveTextContent(shared);
    }
  });
  it('lets a keyboard user reach and scroll the line items, under a name of their own', async () => {
    renderIt();
    const scroller = screen.getByRole('region', { name: 'Line items table' });
    expect(scroller).toHaveClass('overflow-x-auto');
    expect(within(scroller).getByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
    await userEvent.tab();
    expect(scroller).toHaveFocus();
  });
  it('shows section descriptions and an add action for an editable empty purchase', async () => {
    const openItems = vi.fn();
    render(<ProcurementOverview p={{ ...detail, items: [] }} detailRows={[]} onAddLine={openItems} />);
    expect(screen.getByText('Who asked, who approved and where it is booked.')).toBeInTheDocument();
    const lines = screen.getByRole('region', { name: 'Line items' });
    expect(within(lines).getByText('Items, quantities and amounts.')).toBeInTheDocument();
    await userEvent.click(within(lines).getByRole('button', { name: 'Add line' }));
    expect(openItems).toHaveBeenCalledOnce();
  });
  it('keeps a gap below each section description before its contents', () => {
    renderIt();
    const details = screen.getByRole('region', { name: 'Order details' });
    const lines = screen.getByRole('region', { name: 'Line items' });
    expect(within(details).getByText('Project').closest('[data-slot=card-content]')).toHaveClass('pt-3');
    expect(within(lines).getByText('Items, quantities and amounts.').closest('[data-slot=card-header]')).toHaveClass('pb-3');
  });
  it('titles its two cards with h2 headings', () => {
    renderIt();
    expect(screen.getByRole('heading', { level: 2, name: 'Order details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Line items' })).toBeInTheDocument();
  });
});
