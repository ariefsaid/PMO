import { describe, expect, it, vi } from 'vitest';
import { resolveReadState } from './readStateModel';

const read = (data: unknown[] | null | undefined, isError = false) => ({
  data,
  isPending: data === undefined && !isError,
  isError,
  refetch: vi.fn(),
});

describe('resolveReadState (#2976)', () => {
  it('renders loading, never empty copy, while a read is pending', () => {
    expect(resolveReadState(read(undefined))).toEqual({ status: 'loading' });
  });

  it('renders retry when a read fails and nothing was loaded', () => {
    const q = read(undefined, true);
    const phase = resolveReadState(q);
    expect(phase).toEqual({ status: 'error', onRetry: expect.any(Function) });
    if (phase.status === 'error') phase.onRetry();
    expect(q.refetch).toHaveBeenCalledOnce();
  });

  it('renders empty copy only after a read that succeeded with nothing', () => {
    expect(resolveReadState(read([]))).toEqual({ status: 'empty', data: [] });
    expect(resolveReadState(read(null))).toEqual({ status: 'empty', data: null });
  });

  it('renders error, not empty copy, when a failed read leaves nothing to show', () => {
    expect(resolveReadState(read([], true)).status).toBe('error');
  });

  it('keeps loaded data on screen with a refresh error when a later read fails', () => {
    expect(resolveReadState(read([1], true))).toEqual({
      status: 'ready',
      data: [1],
      refreshError: { onRetry: expect.any(Function) },
    });
    expect(resolveReadState(read([1]))).toEqual({ status: 'ready', data: [1], refreshError: null });
  });

  it('lets a screen say what counts as empty', () => {
    interface Pages { pages: number[] }
    const isEmpty = (d: Pages) => d.pages.length === 0;
    const query = (data: Pages) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
    expect(resolveReadState(query({ pages: [1] }), { isEmpty }).status).toBe('ready');
    // An object is never empty by the default rule.
    expect(resolveReadState(query({ pages: [] })).status).toBe('ready');
    expect(resolveReadState(query({ pages: [] }), { isEmpty }).status).toBe('empty');
  });
});
