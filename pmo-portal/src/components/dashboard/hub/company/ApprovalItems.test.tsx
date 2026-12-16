import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ApprovalItems } from './ApprovalItems';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';

const NOW = new Date('2026-12-16T05:00:00Z');
const claim = (id: string, title: string, createdAt: string): ApprovalPopulationEntry => ({
  key: `expense:${id}`, kind: 'expense', createdAt,
  row: { claim: { id, title, amount: '120000', currency: 'IDR', claimant: { full_name: 'Sari' }, float: { currency: 'IDR' } } },
});
const renderItems = (entries: ApprovalPopulationEntry[], limit?: number) =>
  render(<MemoryRouter><ul><ApprovalItems entries={entries} limit={limit} /></ul></MemoryRouter>);

afterEach(() => vi.useRealTimers());

describe('ApprovalItems longest wait (#3568)', () => {
  it('names the longest-waiting decision over every entry, even one past the rows shown', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    renderItems([claim('a', 'Newest claim', '2026-12-15T00:00:00Z'), claim('b', 'Taxi claim', '2026-12-06T00:00:00Z'), claim('c', 'Oldest claim', '2026-11-30T00:00:00Z')], 1);
    const line = screen.getByTestId('approval-longest');
    expect(within(line).queryByRole('link')).toBeNull();      // the row below is the link; the line only names it
    expect(line).toHaveTextContent('Longest waiting: Oldest claim, waiting 16 days');
    expect(screen.queryByText('waiting time unknown')).toBeNull();
  });

  it('counts an entry without a date apart and says its wait is unknown, never as the longest', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    renderItems([claim('u', 'Undated claim', ''), claim('d', 'Dated claim', '2026-12-14T00:00:00Z')]);
    const line = screen.getByTestId('approval-longest');
    expect(line).toHaveTextContent('Longest waiting: Dated claim, waiting 2 days');
    expect(line).toHaveTextContent('1 entry has no date, so its wait is unknown');
    expect(screen.getByText('waiting time unknown', { exact: false })).toBeInTheDocument();
  });

  it('shows no longest-wait line for a single entry', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    renderItems([claim('a', 'Only claim', '2026-12-10T00:00:00Z')]);
    expect(screen.queryByTestId('approval-longest')).toBeNull();
  });
});
