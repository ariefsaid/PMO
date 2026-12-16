import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router';
import { AutoPagedDataTable } from './AutoPagedDataTable';

function Back() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Back</button>;
}

it('keeps loaded rows through wait and failure, then opens the requested page after one retry', async () => {
  const more = vi.fn();
  const rows = Array.from({ length: 51 }, (_, index) => ({ name: 'Item ' + (index + 1) }));
  const view = (phase: 'ready' | 'waiting' | 'error' | 'retry' | 'done') => (
    <MemoryRouter>
      <Back />
      <AutoPagedDataTable
        tableId="page-recovery"
        rows={phase === 'done' ? rows : rows.slice(0, 50)}
        columns={[{ key: 'name', header: 'Name', cell: row => row.name }]}
        rowKey={row => row.name}
        hasMore={phase !== 'done'}
        onLoadMore={more}
        isLoadingMore={phase === 'waiting' || phase === 'retry'}
        loadMoreError={phase === 'error' || phase === 'retry' ? { title: 'Missing items' } : undefined}
      />
    </MemoryRouter>
  );
  const user = userEvent.setup();
  const { rerender } = render(view('ready'));
  const next = screen.getByRole('button', { name: 'Next page' });
  await user.click(next);
  rerender(view('waiting'));
  expect(screen.getByText('Loading the next page…')).toBeInTheDocument();
  expect(screen.getByText('Item 1')).toBeInTheDocument();
  await user.click(next);
  expect(more).toHaveBeenCalledOnce();
  rerender(view('error'));
  expect(screen.getByText('Missing items')).toBeInTheDocument();
  expect(screen.queryByText('More entries are available')).toBeNull();
  const retry = screen.getByRole('button', { name: 'Retry' });
  await user.click(retry);
  rerender(view('retry'));
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute('aria-disabled', 'true');
  await user.keyboard('{Enter}');
  expect(more).toHaveBeenCalledTimes(2);
  rerender(view('done'));
  expect(screen.getByText('Item 51')).toBeInTheDocument();
  expect(screen.queryByText('Missing items')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByText('Item 1')).toBeInTheDocument();
});
