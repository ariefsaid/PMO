import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListPageSummary } from '../ListPageSummary';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));

describe('list summary band', () => {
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
    expect(within(ordered).getByText('$100').parentElement).toHaveClass('flex-col');
    await userEvent.click(late);
    expect(onClick).toHaveBeenCalledOnce();
  });
  it('retains the caption and progress context without a progress bar', () => {
    render(<KPIRow band aria-label="Figures"><KPITile tone="blue" icon="grid" label="Owed" value="$90" caption="1 supplier" tint progress={{ value: 20, caption: '20% paid' }} /></KPIRow>);
    const band = screen.getByRole('region', { name: 'Figures' });
    expect(within(band).getByText('$90')).toHaveClass('text-xl');
    expect(within(band).getByText('$90').parentElement).not.toBe(within(band).getByText('1 supplier').parentElement);
    expect(within(band).getByText('1 supplier')).toBeInTheDocument();
    expect(within(band).getByText('20% paid')).toBeInTheDocument();
    expect(within(band).queryByRole('progressbar')).not.toBeInTheDocument();
  });

});
