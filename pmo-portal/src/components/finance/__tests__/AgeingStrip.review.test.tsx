import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgeingStrip } from '../AgeingStrip';

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true }) }));

describe('compact payables age legend', () => {
  it('can show the age buckets in a joined strip while retaining the chart', () => {
    render(<AgeingStrip band kind="payables" values={{ USD: { d0_30: 3000000, d31_60: 1800000, d61_90: 4200000, over90: 0 } }} />);
    const strip = screen.getByTestId('list-figure-band');
    expect(within(strip).getByTestId('ageing-bucket-USD-d0_30')).toHaveTextContent('$30,000');
    expect(screen.getByTestId('ageing-bar-USD')).toBeInTheDocument();
  });

  it('keeps each label next to its amount', () => {
    render(<AgeingStrip compact kind="payables" values={{ USD: { d0_30: 3000000, d31_60: 1800000, d61_90: 4200000, over90: 0 } }} />);
    const item = screen.getByTestId('ageing-bucket-USD-d0_30');
    expect(within(item).getByText('0–30 days').nextElementSibling).toHaveTextContent('$30,000');
    expect(item).not.toHaveClass('grid');
  });
});
