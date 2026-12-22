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

describe('ApprovalItems rows (#3568)', () => {
  it('has no separate longest-wait line: the first row already says how long it waits', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    renderItems([claim('a', 'Newest claim', '2026-12-15T00:00:00Z'), claim('c', 'Oldest claim', '2026-11-30T00:00:00Z')], 1);
    expect(screen.queryByTestId('approval-longest')).toBeNull();
    expect(screen.queryByText(/Longest waiting/)).toBeNull();
  });

  it('counts an entry without a date apart and says its wait is unknown', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    renderItems([claim('u', 'Undated claim', ''), claim('d', 'Dated claim', '2026-12-14T00:00:00Z')]);
    expect(screen.getByTestId('approval-undated')).toHaveTextContent('1 entry has no date, so its wait is unknown');
    expect(screen.getByText('waiting time unknown', { exact: false })).toBeInTheDocument();
  });

  it('with more entries than rows the last line says how many more are in Approvals', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    renderItems([claim('a', 'A', '2026-12-15T00:00:00Z'), claim('b', 'B', '2026-12-14T00:00:00Z'), claim('c', 'C', '2026-12-13T00:00:00Z')], 1);
    expect(screen.getByTestId('approval-items-more')).toHaveTextContent('Showing 1 of 3');
    expect(screen.getByTestId('approval-items-more')).toHaveTextContent('2 more in Approvals');
  });
});
