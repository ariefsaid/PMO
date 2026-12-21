import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueuePagination } from './ApprovalQueue';

afterEach(cleanup);
const base = { page: 1, pageCount: 3, from: 1, to: 5, total: 12, onPageChange: () => {} };

it('offers rows per page 25, 50 and 100 beside the queue pages and reports the choice', () => {
  const onPageSizeChange = vi.fn();
  render(<QueuePagination {...base} pageSize={5} defaultPageSize={5} onPageSizeChange={onPageSizeChange} />);
  const select = screen.getByRole('combobox', { name: /rows per page/i }) as HTMLSelectElement;
  expect([...select.options].map((o) => o.value)).toEqual(['5', '25', '50', '100']);
  fireEvent.change(select, { target: { value: '25' } });
  expect(onPageSizeChange).toHaveBeenCalledWith(25);
});

it('keeps the choice reachable on one page once a non-default size is chosen, and hides at the default', () => {
  const one = { ...base, pageCount: 1 };
  const { rerender } = render(<QueuePagination {...one} pageSize={25} defaultPageSize={5} onPageSizeChange={() => {}} />);
  expect(screen.getByRole('combobox', { name: /rows per page/i })).toBeInTheDocument();
  rerender(<QueuePagination {...one} pageSize={5} defaultPageSize={5} onPageSizeChange={() => {}} />);
  expect(screen.queryByRole('combobox')).toBeNull();
});
