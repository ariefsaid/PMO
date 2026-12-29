import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { TaskCommentsDrawer } from './TaskCommentsDrawer';

vi.mock('@/src/lib/db/comments', () => ({ listComments: async () => [], createComment: async () => undefined, archiveComment: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [] }) }));

const onClose = vi.fn();
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><TaskCommentsDrawer task={{ id: 't1', name: 'Drawings checked' }} onClose={onClose} /></MemoryRouter>
  </QueryClientProvider>,
);
const draft = () => screen.getByRole('textbox', { name: 'Add a comment' });

beforeEach(() => { onClose.mockClear(); });

describe('TaskCommentsDrawer unsaved comment (#2080)', () => {
  it('closes without a question when nothing is typed', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['Close', 'Escape'])('asks before %s drops a draft; Keep editing keeps it, Discard closes', async (exit) => {
    open();
    const leave = async () => {
      if (exit === 'Escape') await userEvent.type(draft(), '{Escape}');
      else await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    };
    await userEvent.type(draft(), 'Check the valve');
    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(draft()).toHaveValue('Check the valve');

    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without a question after the comment is posted', async () => {
    open();
    await userEvent.type(draft(), 'Check the valve');
    await userEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(draft()).toHaveValue(''));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
