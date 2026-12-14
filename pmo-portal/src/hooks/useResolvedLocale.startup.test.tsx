import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: { user: { id: 'user-1' } } as unknown,
  currentUser: null as null | { org_id: string; locale: string | null; number_locale: string | null; timezone: string | null },
  read: vi.fn(async () => ({ defaultLocale: 'id', defaultNumberLocale: 'id-ID', defaultTimezone: 'Asia/Jakarta' })),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => state }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgDefaults: { getLocaleDefaults: state.read } } }));
vi.mock('@/src/lib/locale/preSessionLocale', () => ({ usePreSessionLocale: () => 'en' }));

import { useResolvedLocale } from './useResolvedLocale';

it('waits for bootstrap to seed the organization defaults instead of reading them in parallel', async () => {
  state.currentUser = null;
  state.read.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useResolvedLocale(), { wrapper });
  expect(state.read).not.toHaveBeenCalled();
  client.setQueryData(['org-locale-defaults', 'org-1'], { defaultLocale: 'id', defaultNumberLocale: 'id-ID', defaultTimezone: 'Asia/Jakarta' });
  state.currentUser = { org_id: 'org-1', locale: null, number_locale: null, timezone: null };
  hook.rerender();
  await waitFor(() => expect(hook.result.current.locale).toBe('id'));
  expect(state.read).not.toHaveBeenCalled();
});

it('still reads the defaults when a profile resolves without a bootstrap seed', async () => {
  state.currentUser = { org_id: 'org-1', locale: null, number_locale: null, timezone: null };
  state.read.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useResolvedLocale(), { wrapper });
  await waitFor(() => expect(hook.result.current.locale).toBe('id'));
  expect(state.read).toHaveBeenCalledTimes(1);
});
