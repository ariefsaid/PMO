import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('draws four cells for payables, and a label never breaks inside a word', () => {
    render(<AgeingStrip kind="payables" cells heading="Payables by age" values={{ IDR: { d0_30: BIG, d31_60: BIG, d61_90: BIG, over90: BIG } }} />);
    expect(screen.getByTestId('ageing-legend-IDR').children).toHaveLength(4);
    const label = within(screen.getByTestId('ageing-bucket-IDR-d31_60')).getByText('31–60 days');
    expect(label.className).toContain('[overflow-wrap:normal]');
    expect(label.className).toContain('[word-break:normal]');
    const short = within(screen.getByTestId('ageing-bucket-IDR-d31_60')).getByText(/^IDR\s?45B$/);
    expect(short.closest('span.whitespace-nowrap')).not.toBeNull();
  });

  // #3849: a large amount shows the short form; the exact amount is the accessible name and the hover title.
  it('a large amount renders the short form with the exact amount in its accessible name', () => {
    render(<AgeingStrip kind="receivables" cells heading="Receivables by age"
      values={{ IDR: { notDue: 142_089_816_500, noDueDate: 0, d1_30: 268_500_794_400, d31_60: 7_523_558_300, d61_90: 0, over90: 0 } }} />);
    const notDue = screen.getByTestId('ageing-bucket-IDR-notDue');
    expect(within(notDue).getByText(/^IDR\s?1\.42B$/)).toBeInTheDocument();
    expect(within(notDue).getByRole('button', { name: /^IDR\s1,420,898,165$/ })).toBeInTheDocument();
    expect(within(notDue).getByText(/^IDR\s?1\.42B$/)).toHaveAttribute('title', expect.stringMatching(/^IDR\s1,420,898,165$/));
    expect(within(screen.getByTestId('ageing-bucket-IDR-d1_30')).getByText(/^IDR\s?2\.69B$/)).toBeInTheDocument();
    expect(within(screen.getByTestId('ageing-bucket-IDR-d31_60')).getByText(/^IDR\s?75\.2M$/)).toBeInTheDocument();
    // A zero stays a plain zero.
    expect(within(screen.getByTestId('ageing-bucket-IDR-d61_90')).getByRole('button', { name: /^IDR\s0$/ })).toBeInTheDocument();
  });

  it('the exact amount opens on a press, for touch and keyboard', async () => {
    render(<AgeingStrip kind="payables" cells heading="Payables by age" values={{ IDR: { d0_30: 142_089_816_500, d31_60: 0, d61_90: 0, over90: 0 } }} />);
    await userEvent.click(within(screen.getByTestId('ageing-bucket-IDR-d0_30')).getByRole('button'));
    expect(await screen.findByRole('dialog')).toHaveTextContent(/IDR\s1,420,898,165/);
  });

  it('the band variant on the list pages follows the same rule', () => {
    render(<AgeingStrip kind="receivables" band
      values={{ IDR: { notDue: 142_089_816_500, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 } }} />);
    const notDue = screen.getByTestId('ageing-bucket-IDR-notDue');
    expect(within(notDue).getByText(/^IDR\s?1\.42B$/)).toBeInTheDocument();
    expect(within(notDue).getByRole('button', { name: /^IDR\s1,420,898,165$/ })).toBeInTheDocument();
  });
});
