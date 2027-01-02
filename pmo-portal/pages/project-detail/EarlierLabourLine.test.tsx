import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
const h = vi.hoisted(() => ({ prices: true }));
vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => h.prices }));
import { EarlierLabourLine } from './EarlierLabourLine';

const labour = { hours: 310, unpricedHours: 0, amount: '29500000.00', currency: 'IDR' };
beforeEach(() => { h.prices = true; vi.useFakeTimers({ now: new Date('2026-11-15T00:00:00Z'), toFake: ['Date'] }); setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }); });
afterEach(() => { vi.useRealTimers(); });

it('gives a reader without prices the hours only, and nothing says that an amount is hidden', () => {
  h.prices = false;
  render(<EarlierLabourLine labour={labour} from="2026-10-01" testId="e" />);
  expect(screen.getByTestId('e').textContent).toBe('Labour before 1 Oct310 hours. Not counted in project cost.');
});

it('draws nothing when no hour is left before the date', () => {
  const { container } = render(<EarlierLabourLine labour={null} from="2026-10-01" testId="e" />);
  expect(container).toBeEmptyDOMElement();
});

it('follows the start date, and still names the line when that date could not be read', () => {
  const { rerender } = render(<EarlierLabourLine labour={labour} from="2026-11-01" testId="e" />);
  expect(screen.getByText('Labour before 1 Nov')).toBeInTheDocument();
  rerender(<EarlierLabourLine labour={labour} from={null} testId="e" />);
  expect(screen.getByText('Labour before the start date')).toBeInTheDocument();
});
