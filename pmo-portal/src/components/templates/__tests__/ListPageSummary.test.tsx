import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPageSummary } from '../ListPageSummary';
import { ListPage } from '../ListPage';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { formatBandMoney } from '@/src/lib/format';

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));

describe('list summary band', () => {
  it('uses compact whole-unit figures while preserving a nonzero sub-unit value', () => {
    expect(formatBandMoney(1_386_026_377, 'USD')).toBe('$1.39B');
    expect(formatBandMoney(0.42, 'USD')).toBe('<$1');
  });

  it('shows layouts as one segmented control and changes the selected view', async () => {
    const onChange = vi.fn();
    render(<ListPage title="Orders" layouts={{ ariaLabel: 'Layout', value: 'table', onChange, options: [
      { value: 'table', label: 'Table' }, { value: 'board', label: 'Board' },
    ] }} />);
    const group = screen.getByRole('tablist', { name: 'Layout' });
    expect(group).toHaveAttribute('data-variant', 'default');
    await userEvent.click(within(group).getByRole('tab', { name: 'Board' }));
    expect(onChange).toHaveBeenCalledWith('board');
  });

  it('keeps interactive exceptions and figures together with their context', async () => {
    const onClick = vi.fn();
    render(<ListPageSummary summary={{
      exceptions: [{ key: 'late', label: 'Late', value: 3, testId: 'late', onClick }],
      figures: [{ label: 'Ordered', value: '$100', sub: '2 orders', testId: 'ordered' }],
    }} />);

    const band = screen.getByTestId('list-page-summary');
    const late = within(band).getByTestId('late');
    const ordered = within(band).getByTestId('ordered');
    expect(late.parentElement).toBe(ordered.parentElement);
    expect(ordered).toHaveTextContent('Ordered$1002 orders');
    expect(within(ordered).getByText('$100')).toHaveClass('text-xl');
    expect(within(ordered).getByText('$100').parentElement).toHaveClass('items-baseline');
    expect(within(ordered).getByText('$100').parentElement).toHaveClass('flex-wrap');
    await userEvent.click(late);
    expect(onClick).toHaveBeenCalledOnce();
  });
  it('wraps figure cells into two columns on a phone', () => {
    render(<ListPageSummary summary={{ exceptions: [
      { key: 'one', label: 'One', value: 1 },
      { key: 'two', label: 'Two', value: 2 },
      { key: 'three', label: 'Three', value: 3 },
    ] }} />);
    const band = screen.getByTestId('list-figure-band');
    expect(band).toHaveClass('grid-cols-2');
    expect(band).toHaveClass('sm:grid-flow-col');
    expect(within(band).getByText('Three')).toBeInTheDocument();
  });

  it('places supporting content immediately under the figure band', () => {
    render(<ListPageSummary summary={{ figures: [{ label: 'Owed', value: '$90' }], after: <div>Invoice age</div> }} />);
    const band = screen.getByTestId('list-figure-band');
    expect(band.parentElement?.parentElement?.nextElementSibling).toHaveTextContent('Invoice age');
  });

  it('retains the caption and progress context without a progress bar', () => {
    render(<KPIRow band aria-label="Figures"><KPITile tone="blue" icon="grid" label="Owed" value="$90" caption="1 supplier" footerContent={<button>Show rows</button>} tint progress={{ value: 20, caption: '20% paid' }} /></KPIRow>);
    const band = screen.getByRole('region', { name: 'Figures' });
    expect(within(band).getByText('$90')).toHaveClass('text-xl');
    expect(within(band).getByText('1 supplier').closest('[data-band-value-line]')).toContainElement(within(band).getByText('$90'));
    expect(within(band).getByText('1 supplier')).toBeInTheDocument();
    expect(within(band).getByText('20% paid')).toBeInTheDocument();
    expect(within(band).getByRole('button', { name: 'Show rows' })).toBeInTheDocument();
    expect(within(band).queryByRole('progressbar')).not.toBeInTheDocument();
  });

});
