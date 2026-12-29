import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgeingStrip } from '../AgeingStrip';

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));

// 12-digit rupiah amounts (cents): Rp 45.000.000.000 and larger.
const BIG = 4_500_000_000_000;

describe('AgeingStrip as bordered cells (the Finance hub look)', () => {
  it('draws six cells for receivables, label above amount, with the bar after them', () => {
    render(<AgeingStrip kind="receivables" cells heading="Receivables by age" caption="Days past the due date, tax included"
      values={{ IDR: { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: BIG, d61_90: BIG * 2, over90: BIG * 3 } }} />);
    const strip = screen.getByTestId('ageing-legend-IDR');
    expect(strip.children).toHaveLength(6);
    const cell = screen.getByTestId('ageing-bucket-IDR-d31_60');
    expect(within(cell).getByText('31–60 days')).toBeInTheDocument();
    expect(cell).toHaveTextContent(/45\.000\.000\.000|45,000,000,000/);
    // The label sits above the amount, and the bar follows the cells.
    expect(cell.firstElementChild).toHaveTextContent('31–60 days');
    expect(strip.compareDocumentPosition(screen.getByTestId('ageing-bar-IDR')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.getByText('Days past the due date, tax included')).toBeInTheDocument();
  });

  it.each([['cells', { cells: true }], ['the list band', { band: true }]])('shows a short amount in %s, with the full amount on hover and in the text (#3849)', (_look, look) => {
    render(<AgeingStrip kind="receivables" {...look} values={{ IDR: { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: BIG, d61_90: 0, over90: 0 } }} />);
    const cell = screen.getByTestId('ageing-bucket-IDR-d31_60');
    const short = cell.querySelector('[title]')!;
    expect(short).toHaveTextContent(/^\D*45\D*$/);
    expect(short.getAttribute('title')).toMatch(/45[.,]000[.,]000[.,]000/);
    expect(cell).toHaveTextContent(/45[.,]000[.,]000[.,]000/);
  });

  it('draws four cells for payables, and a label never breaks inside a word', () => {
    render(<AgeingStrip kind="payables" cells heading="Payables by age" values={{ IDR: { d0_30: BIG, d31_60: BIG, d61_90: BIG, over90: BIG } }} />);
    expect(screen.getByTestId('ageing-legend-IDR').children).toHaveLength(4);
    const label = within(screen.getByTestId('ageing-bucket-IDR-d31_60')).getByText('31–60 days');
    expect(label.className).toContain('[overflow-wrap:normal]');
    expect(label.className).toContain('[word-break:normal]');
    expect(within(screen.getByTestId('ageing-bucket-IDR-d31_60')).getByText(/45/, { selector: '[title]' }).closest('[data-figure-tier]')!.className).toContain('whitespace-nowrap');
  });
});
