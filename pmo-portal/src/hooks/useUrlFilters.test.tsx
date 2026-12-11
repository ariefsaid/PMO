import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useUrlFilters } from './useUrlFilters';

const KEYS = ['status', 'page'];

/** The hook over a memory router that starts at `start`; `search` is the address after the last render. */
function mount(start: string) {
  return renderHook(
    () => ({ ...useUrlFilters(KEYS), search: useLocation().search }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[start]}>{children}</MemoryRouter>
      ),
    },
  );
}

describe('useUrlFilters', () => {
  it('reads its keys from the address and gives an empty string for a missing one', () => {
    expect(mount('/claims?status=open&page=2').result.current.values).toEqual({ status: 'open', page: '2' });
    expect(mount('/claims?q=x').result.current.values).toEqual({ status: '', page: '' });
  });

  it('setFilter writes one key, and an empty value removes it', () => {
    const { result } = mount('/claims');
    act(() => result.current.setFilter('status', 'open'));
    expect(result.current.search).toBe('?status=open');
    act(() => result.current.setFilter('status', ''));
    expect(result.current.search).toBe('');
  });

  it('setFilter leaves the address alone for a key it was not given', () => {
    const { result } = mount('/claims?status=open');
    act(() => result.current.setFilter('tab', 'x'));
    expect(result.current.search).toBe('?status=open');
  });

  it('setFilters writes several keys in one address change', () => {
    const { result } = mount('/claims');
    act(() => result.current.setFilters({ status: 'open', page: '3' }));
    expect(result.current.search).toBe('?status=open&page=3');
  });

  it('keeps the query parameters that are not its own', () => {
    const { result } = mount('/claims?q=x&status=open');
    act(() => result.current.setFilters({ page: '2' }));
    expect(result.current.search).toBe('?q=x&status=open&page=2');
  });

  it('clear removes only its own keys', () => {
    const { result } = mount('/claims?q=x&status=open&page=2');
    act(() => result.current.clear());
    expect(result.current.search).toBe('?q=x');
  });
});
