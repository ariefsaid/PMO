import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecordPageState } from './RecordPageState';

const show = (read: { isPending: boolean; isError: boolean }, children?: React.ReactNode) => {
  const onBack = vi.fn(), refetch = vi.fn();
  render(<RecordPageState read={{ ...read, refetch }} backLabel="Things" onBack={onBack} testId="thing"
    error={{ title: 'Thing could not be loaded.', sub: 'Something went wrong.' }}
    notFound={{ icon: 'folder', title: 'Thing not found', sub: 'It is gone.' }}>{children}</RecordPageState>);
  return { onBack, refetch };
};
const backBar = () => screen.getByRole('button', { name: 'Back to Things' });

describe('RecordPageState (#2989)', () => {
  it('shows a silhouette while the record is read, with the way back on a phone', async () => {
    const { onBack } = show({ isPending: true, isError: false });
    expect(screen.getByTestId('thing-loading')).toBeInTheDocument();
    expect(backBar().parentElement!.className).toContain('max-[1100px]:flex');
    await userEvent.click(backBar());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a failed read offers Retry and is never shown as not found', async () => {
    const { refetch } = show({ isPending: false, isError: true });
    expect(screen.getByText('Thing could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTestId('thing-not-found')).toBeNull();
    expect(backBar()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('a finished read without a record says not found', () => {
    show({ isPending: false, isError: false });
    expect(screen.getByTestId('thing-not-found')).toHaveTextContent('Thing not found');
    expect(backBar()).toBeInTheDocument();
  });

  it('a page can bring its own not found view, which then stands alone', () => {
    show({ isPending: false, isError: false }, <p>Own view</p>);
    expect(screen.getByText('Own view')).toBeInTheDocument();
    expect(screen.queryByTestId('thing-not-found')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to Things' })).toBeNull();
  });
});
