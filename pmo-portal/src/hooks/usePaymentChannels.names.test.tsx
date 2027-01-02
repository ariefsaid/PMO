import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { usePaymentChannelNames } from './usePaymentChannels';

const list = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/repositories/paymentChannels', () => ({ paymentChannelRepository: { list } }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <AuthContext.Provider value={{ currentUser: { id: 'u1', org_id: 'org-1' } } as unknown as AuthContextValue}>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </AuthContext.Provider>
);

it('names the channel of 1,500 requests with one read of the channel list, archived channels included', async () => {
  list.mockResolvedValue([{ id: 'c1', name: 'Cash', archived: false }, { id: 'c2', name: 'Old bank', archived: true }]);
  const requests = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, payment_channel_id: [null, 'c1', 'c2'][i % 3] }));
  const { result } = renderHook(() => usePaymentChannelNames(requests, true), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(Object.keys(result.current.data!)).toHaveLength(1000);
  expect(result.current.data).toMatchObject({ p1: 'Cash', p2: 'Old bank' });
  expect(list).toHaveBeenCalledTimes(1);
});
