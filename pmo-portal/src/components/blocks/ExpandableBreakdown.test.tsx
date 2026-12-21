import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BreakdownQuantity, ExpandableBreakdown } from './ExpandableBreakdown';

const lines = Array.from({ length: 6 }, (_, i) => ({ key: `l${i}`, content: <span>Line {i + 1}</span> }));
const renderIt = (actual = true) => render(
  <ExpandableBreakdown title="Cement" itemLabel="Item" quantityLabel="Quantity" actualLabel={actual ? 'Actual' : undefined}
    categoryQuantity="12 bag" categoryActual={actual ? 'Rp 100' : undefined} showAllLabel="Show all 6 lines"
    items={[{ key: 'i1', label: 'CEM-50', quantity: '12 bag', actual: actual ? 'Rp 100' : undefined, lines }]} />,
);

describe('expanding rows (work order and project material tabs, asset page)', () => {
  it('shows the category row with its quantity and actual, and no plan or difference column', () => {
    renderIt();
    expect(screen.getByRole('button', { name: /Cement/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('12 bag')).toBeVisible();
    expect(screen.getByText('Rp 100')).toBeVisible();
    expect(screen.queryByText(/plan|difference/i)).not.toBeInTheDocument();
    expect(screen.queryByText('CEM-50')).not.toBeInTheDocument();
  });

  it('opens a category to its items, and an item to four dated lines first, then all on request', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: /Cement/ }));
    const item = screen.getByRole('button', { name: /CEM-50/ });
    expect(item).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(item);
    expect(screen.getAllByText(/^Line \d$/)).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 6 lines' }));
    expect(screen.getAllByText(/^Line \d$/)).toHaveLength(6);
  });

  it('collapses the lines again when the item is closed', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: /Cement/ }));
    await userEvent.click(screen.getByRole('button', { name: /CEM-50/ }));
    await userEvent.click(screen.getByRole('button', { name: /CEM-50/ }));
    expect(screen.queryByText('Line 1')).not.toBeInTheDocument();
  });

  it('keeps quantities of different units apart and never adds them', () => {
    const { container } = render(<BreakdownQuantity rows={[{ unit: 'bag', value: 2 }, { unit: 'm', value: 3 }, { unit: 'bag', value: 1 }]} />);
    expect(container.textContent).toContain('3 bag');
    expect(container.textContent).toContain('3 m');
  });
});
