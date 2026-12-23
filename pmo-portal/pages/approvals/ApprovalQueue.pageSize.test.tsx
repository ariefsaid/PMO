import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueuePagination } from './ApprovalQueue';

afterEach(cleanup);
const base = { page: 1, pageCount: 3, from: 1, to: 5, total: 12, onPageChange: () => {} };

it('offers rows per page 25, 50 and 100 beside the queue pages and reports the choice', () => {
  const onPageSizeChange = vi.fn();
  render(<QueuePagination {...base} pageSize={25} defaultPageSize={25} onPageSizeChange={onPageSizeChange} />);
  const select = screen.getByRole('combobox', { name: /rows per page/i }) as HTMLSelectElement;
  expect([...select.options].map((o) => o.value)).toEqual(['25', '50', '100']);
  fireEvent.change(select, { target: { value: '50' } });
  expect(onPageSizeChange).toHaveBeenCalledWith(50);
});

it('keeps the choice reachable on one page once a non-default size is chosen, and hides at the default', () => {
  const one = { ...base, pageCount: 1 };
  const { rerender } = render(<QueuePagination {...one} pageSize={50} defaultPageSize={25} onPageSizeChange={() => {}} />);
  expect(screen.getByRole('combobox', { name: /rows per page/i })).toBeInTheDocument();
  rerender(<QueuePagination {...one} pageSize={25} defaultPageSize={25} onPageSizeChange={() => {}} />);
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('draws the pager as the picture does: range at the left, Previous, one position "1 / 3", Next, with no numbered buttons', () => {
  render(<QueuePagination {...base} page={2} />);
  expect(screen.getByTestId('approvals-queue-pagination-summary')).toHaveTextContent('Showing 1 to 5 of 12');
  expect(screen.getByTestId('approvals-queue-pagination-position')).toHaveTextContent('2 / 3');
  expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: /^Page \d/ })).toBeNull();
});

it('keeps the range, the rows-per-page choice and the pager on one line by naming the choice for screen readers only', () => {
  render(<QueuePagination {...base} pageSize={25} defaultPageSize={25} onPageSizeChange={() => {}} />);
  expect(screen.getByText('Rows per page')).toHaveClass('sr-only');
  expect(screen.getByRole('combobox', { name: /rows per page/i })).toBeInTheDocument();
  expect(screen.getByRole('navigation', { name: 'Queue pages' }).className).toMatch(/ml-auto/);
});
