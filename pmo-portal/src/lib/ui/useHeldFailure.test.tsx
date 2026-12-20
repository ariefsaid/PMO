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

import { renderHook } from '@testing-library/react';

describe('the hold belongs to one running read', () => {
  type Props = { failed: boolean; pending: boolean; identity?: string; fetching?: boolean };
  const run = (initial: Props) => renderHook((p: Props) => useHeldFailure(p.failed, p.pending, { identity: p.identity, fetching: p.fetching }), { initialProps: initial });

  it('a second failure after a retry shows the failure again, not "retrying"', () => {
    const view = run({ failed: true, pending: false });
    view.rerender({ failed: false, pending: true });
    expect(view.result.current.retrying).toBe(true);
    view.rerender({ failed: true, pending: false });
    expect(view.result.current).toEqual({ failed: true, pending: false, retrying: false });
    view.rerender({ failed: false, pending: true });
    expect(view.result.current.retrying).toBe(true);
  });

  it('a disabled query (pending, not fetching) is plain pending and never "retrying"', () => {
    const view = run({ failed: true, pending: false });
    view.rerender({ failed: false, pending: true, fetching: false });
    expect(view.result.current).toEqual({ failed: false, pending: true, retrying: false });
  });

  it('a key change drops the hold, so a different read starts as plain pending', () => {
    const view = run({ failed: true, pending: false, identity: 'project-a' });
    view.rerender({ failed: false, pending: true, identity: 'project-b' });
    expect(view.result.current).toEqual({ failed: false, pending: true, retrying: false });
  });

  it('a read that never failed is untouched', () => {
    const view = run({ failed: false, pending: true });
    expect(view.result.current).toEqual({ failed: false, pending: true, retrying: false });
    view.rerender({ failed: false, pending: false });
    expect(view.result.current.failed).toBe(false);
  });
});
