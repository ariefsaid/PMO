import { describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ListState } from '@/src/components/blocks/ListState';
import { useHeldFailure } from './useHeldFailure';

let attempt = 0;
const Section: React.FC<{ releaseSecond: Promise<void> }> = ({ releaseSecond }) => {
  const query = useQuery({
    queryKey: ['held-failure'],
    retry: false,
    queryFn: async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('down');
      await releaseSecond;
      return 'rows';
    },
  });
  const read = useHeldFailure(query.isError, query.isPending);
  if (read.pending) return <ListState variant="loading" section="My projects" />;
  if (read.failed) return <ListState variant="error" section="My projects" retrying={read.retrying} onRetry={() => void query.refetch()} />;
  return <p>{query.data}</p>;
};

describe('a first-load failure keeps its message while Retry re-reads', () => {
  it('fail, click Retry, show "Trying again…" with the message, then succeed', async () => {
    attempt = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><Section releaseSecond={gate} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    const busy = await screen.findByRole('button', { name: 'Trying again…' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('My projects could not be loaded.');
    expect(screen.queryByTestId('liststate-loading')).toBeNull();
    release();
    await waitFor(() => expect(screen.getByText('rows')).toBeInTheDocument());
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
  });
});
