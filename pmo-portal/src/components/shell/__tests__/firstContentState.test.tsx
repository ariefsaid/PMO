/**
 * #3541: a page marks its first content from its own read, so a section that waits for that content cannot hold the
 * page back. Slow, empty, failed and retried reads, with the real gate.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ListPage } from '@/src/components/templates/ListPage';
import { AfterFirstData } from '../AfterFirstData';
import { useAfterFirstData } from '../afterFirstDataContext';
import { firstContentState } from '../firstContentState';

const reads = { page: vi.fn<() => Promise<string[]>>(), section: vi.fn<() => Promise<string>>() };
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const marker = () => document.querySelector('[data-first-content]')?.getAttribute('data-first-content') ?? null;

/** Shows its own loading text while it waits: the state that once kept the gate shut. */
function WaitingSection() {
  const section = useQuery({ queryKey: ['section'], queryFn: reads.section, enabled: useAfterFirstData() });
  return section.data ? <p>{section.data}</p> : <p role="status">Loading…</p>;
}
function Page() {
  const page = useQuery({ queryKey: ['page'], queryFn: reads.page });
  return (
    <ListPage title="Orders" firstContent={firstContentState(page)}>
      {page.isPending ? <p role="status">Loading…</p>
        : page.isError ? <button type="button" onClick={() => void page.refetch()}>Retry</button>
          : page.data.length === 0 ? <p>No orders</p> : <p>{page.data.join()}</p>}
      <WaitingSection />
    </ListPage>
  );
}
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AfterFirstData><main><Page /></main></AfterFirstData>
  </QueryClientProvider>,
);

describe('first content of a page with a waiting section', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reads.page.mockReset();
    reads.section.mockReset().mockResolvedValue('Section figures');
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('slow: holds the section past the ceiling while the page loads, then starts it once', async () => {
    let answer!: (rows: string[]) => void;
    reads.page.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    open();
    await advance(10_500);
    expect(reads.page).toHaveBeenCalledTimes(1);
    expect(marker()).toBe('pending');
    expect(reads.section).not.toHaveBeenCalled();
    await act(async () => { answer(['Order 1']); });
    // Well inside the quiet second an unmarked page waits for.
    await advance(100);
    expect(screen.getByText('Order 1')).toBeInTheDocument();
    expect(marker()).toBe('ready');
    await advance(10);
    expect(screen.getByText('Section figures')).toBeInTheDocument();
    await advance(2_000);
    expect(reads.section).toHaveBeenCalledTimes(1);
  });

  it('empty: an answered read with no rows is first content', async () => {
    reads.page.mockResolvedValue([]);
    open();
    await advance(100);
    expect(screen.getByText('No orders')).toBeInTheDocument();
    expect(marker()).toBe('ready');
    expect(reads.section).toHaveBeenCalledTimes(1);
  });

  it('failed: the page never says ready, and the section still starts after the quiet second', async () => {
    reads.page.mockRejectedValue(new Error('offline'));
    open();
    await advance(900);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(marker()).toBeNull();
    expect(reads.section).not.toHaveBeenCalled();
    await advance(300);
    expect(marker()).toBeNull();
    expect(reads.section).toHaveBeenCalledTimes(1);
  });

  it('retried: goes back to pending, and only the answer is first content', async () => {
    let answer!: (rows: string[]) => void;
    reads.page.mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    open();
    await advance(100);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await advance(5_000);
    expect(marker()).toBe('pending');
    expect(reads.section).not.toHaveBeenCalled();
    await act(async () => { answer(['Order 1']); });
    await advance(100);
    expect(marker()).toBe('ready');
    expect(reads.section).toHaveBeenCalledTimes(1);
  });
});
