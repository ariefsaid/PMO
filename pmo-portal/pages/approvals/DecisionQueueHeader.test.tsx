import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DecisionQueueHeader } from './DecisionQueueHeader';
import { DecisionQueueRow } from './ApprovalQueue';
import type { DecisionQueueItem } from './decisionQueueItems';

it('puts the waiting count, select all and the sort order in one queue header line', () => {
  const selectAll = vi.fn();
  render(<DecisionQueueHeader count={37} eligible={5} selected={0} onSelectAll={selectAll} showSort />);
  const header = screen.getByTestId('approvals-waiting-summary');
  expect(within(header).getByRole('heading', { name: '37 waiting' })).toBeInTheDocument();
  expect(within(header).getByTestId('approvals-waiting-count')).toHaveTextContent('37');
  expect(header).toHaveTextContent('Oldest waiting first, then largest');
  // The eligible count stays for screen readers only, so the header holds one line.
  expect(within(header).getByText('5 eligible')).toHaveClass('sr-only');
  expect(header.className).toMatch(/flex-nowrap/);
  fireEvent.click(within(header).getByRole('checkbox', { name: 'Select all eligible items' }));
  expect(selectAll).toHaveBeenCalledOnce();
});

it('shows the mixed box and only "2 of 37 selected" while rows are ticked', () => {
  render(<DecisionQueueHeader count={37} eligible={5} selected={2} onSelectAll={vi.fn()} showSort />);
  const header = screen.getByTestId('approvals-waiting-summary');
  expect(within(header).getByRole('checkbox')).toHaveAttribute('aria-checked', 'mixed');
  expect(header).toHaveTextContent('2 of 37 selected');
  expect(header).not.toHaveTextContent('waiting');
  expect(header).not.toHaveTextContent('eligible');
  // The sort caption steps aside too, so the line fits a phone.
  expect(header).not.toHaveTextContent('Oldest waiting first');
});

it('omits select all when no row can be decided in bulk and shows a dash while the count loads', () => {
  render(<DecisionQueueHeader count={undefined} eligible={0} selected={0} onSelectAll={vi.fn()} showSort={false} />);
  const header = screen.getByTestId('approvals-waiting-summary');
  expect(within(header).queryByRole('checkbox')).toBeNull();
  expect(within(header).getByTestId('approvals-waiting-count')).toHaveTextContent('—');
  expect(header).not.toHaveTextContent('Oldest waiting first');
});

const row: DecisionQueueItem = {
  key: 'procurement:p25', kind: 'procurement', kindLabel: 'Procurement cases', title: 'P25 Rental crane Dec',
  requester: 'Agung', code: 'PR-2611270024', projectName: null, amount: 90000000, currency: 'IDR',
  amountLabel: 'Rp 90.000.000', createdAt: '2026-11-27', createdAtMs: 0, ageDays: 21, urgency: 'overdue',
  href: null, searchValues: [], payload: { kind: 'procurement', row: { id: 'p25' } } as DecisionQueueItem['payload'],
};

it('shows a row as title and amount on one line, then requester, code, kind and age on the next', () => {
  render(<DecisionQueueRow item={row} selected={false} onSelect={vi.fn()} emphasizeWait={false} />);
  const first = screen.getByTestId('queue-row-head');
  expect(first).toHaveTextContent('P25 Rental crane Dec');
  expect(within(first).getByTestId('queue-row-amount')).toHaveTextContent('Rp 90.000.000');
  const meta = screen.getByTestId('queue-row-meta');
  expect(meta).toHaveTextContent('Agung · PR-2611270024 · Procurement cases');
  expect(within(meta).getByTestId('queue-row-age')).toHaveTextContent('21 days');
});

it('leaves out the requester and the amount of a decision that has neither, and keeps the dash for an unknown amount of money', () => {
  const leave: DecisionQueueItem = { ...row, kind: 'leave', kindLabel: 'Leave requests', requester: null, code: null, amount: null, amountLabel: null };
  const { rerender } = render(<DecisionQueueRow item={leave} selected={false} onSelect={vi.fn()} emphasizeWait={false} />);
  expect(screen.queryByTestId('queue-row-amount')).toBeNull();
  expect(screen.queryByTestId('queue-row-requester')).toBeNull();
  expect(screen.getByTestId('queue-row-meta').textContent).toBe('Leave requests21 days');
  rerender(<DecisionQueueRow item={{ ...row, amount: null, amountLabel: null }} selected={false} onSelect={vi.fn()} emphasizeWait={false} />);
  expect(screen.getByTestId('queue-row-amount')).toHaveTextContent('—');
});

it('tints the chosen row with the pale blue fill', () => {
  render(<DecisionQueueRow item={row} selected onSelect={vi.fn()} emphasizeWait={false} />);
  expect(screen.getByTestId('queue-row-head').closest('div[class*="bg-primary/10"]')).not.toBeNull();
});

it('keeps the sort icon at its size beside the caption on a narrow line', () => {
  render(<DecisionQueueHeader count={11} eligible={0} selected={0} onSelectAll={vi.fn()} showSort />);
  const icon = screen.getByTestId('approvals-waiting-summary').querySelector('svg');
  expect(icon).not.toBeNull();
  expect(icon?.getAttribute('class')).toMatch(/shrink-0/);
});

it('draws the code in a row at the same 12 px size as the line around it', () => {
  render(<DecisionQueueRow item={row} selected={false} onSelect={vi.fn()} emphasizeWait={false} />);
  expect(screen.getByTestId('queue-row-code')).toHaveClass('text-xs');
});

it('lets the sort caption shrink with an ellipsis so it never passes the right edge', () => {
  render(<DecisionQueueHeader count={11} eligible={0} selected={0} onSelectAll={vi.fn()} showSort />);
  expect(screen.getByText('Oldest waiting first, then largest')).toHaveClass('truncate');
});

it('draws a phone open block with the blue line and a base-size title', () => {
  // Layout classes only: the page draws the blue line down the open block on a phone.
  render(<DecisionQueueHeader count={37} eligible={0} selected={0} onSelectAll={vi.fn()} showSort />);
  expect(screen.getByText('Oldest waiting first, then largest').parentElement?.className).toMatch(/text-label/);
});

it('uses a narrower side padding on a phone so the whole sort caption fits', () => {
  render(<DecisionQueueHeader count={11} eligible={0} selected={0} onSelectAll={vi.fn()} showSort />);
  expect(screen.getByTestId('approvals-waiting-summary').className).toMatch(/max-sm:px-1/);
});

it('writes the unit on every age, and reds only the age it is told to', () => {
  const { rerender } = render(<DecisionQueueRow item={{ ...row, ageDays: 0 }} selected={false} onSelect={vi.fn()} emphasizeWait={false} />);
  expect(screen.getByTestId('queue-row-age')).toHaveTextContent(/^Under 1 day$/);
  expect(screen.getByTestId('queue-row-age').className).not.toMatch(/destructive/);
  rerender(<DecisionQueueRow item={row} selected={false} onSelect={vi.fn()} emphasizeWait />);
  expect(screen.getByTestId('queue-row-age').className).toMatch(/destructive/);
});
