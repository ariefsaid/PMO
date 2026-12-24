import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
const h = vi.hoisted(() => ({ names: vi.fn(), full: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { contact: { listNames: h.names, list: h.full } } }));

import { useContactNames, useContacts } from './useContacts';

it('the palette name list never shares a key with the full contact rows', async () => {
  h.names.mockResolvedValue([{ id: 'c1', full_name: 'Sari' }]);
  h.full.mockResolvedValue([{ id: 'c1', full_name: 'Sari', email: 'a@b.c' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => ({ names: useContactNames(), full: useContacts() }), { wrapper });
  await waitFor(() => expect(result.current.names.isSuccess && result.current.full.isSuccess).toBe(true));
  expect(result.current.full.data).toEqual([{ id: 'c1', full_name: 'Sari', email: 'a@b.c' }]);
  expect(result.current.names.data).toEqual([{ id: 'c1', full_name: 'Sari' }]);
  expect(h.names).toHaveBeenCalledTimes(1);
  expect(h.full).toHaveBeenCalledTimes(1);
});
