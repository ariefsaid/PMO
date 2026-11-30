import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useUsageThresholds } from './useUsageThresholds';
const read = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/repositories/materialRequests', () => ({ materialRequestRepository: { settings: read } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org1' } }) }));

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;

it('exposes a failed threshold read and retries without treating it as disabled warnings', async () => {
  let answer!: (v: unknown) => void;
  read.mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(new Promise((r) => { answer = r; }));
  const { result } = renderHook(() => useUsageThresholds(), { wrapper });
  expect(result.current.isPending).toBe(true);
  await waitFor(() => expect(result.current.isError).toBe(true));
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.isPending).toBe(true));
  expect(result.current.isError).toBe(false);
  act(() => answer({ usageThresholds: { pct1: 80, pct2: 100 } }));
  await waitFor(() => expect(result.current.thresholds).toEqual({ pct1: 80, pct2: 100 }));
  expect(result.current.isError).toBe(false);
  expect(result.current.isPending).toBe(false);
});
