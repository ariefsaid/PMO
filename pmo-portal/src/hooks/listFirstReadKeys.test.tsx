import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Admin' } }) }));
vi.mock('@/src/lib/repositories/crews', () => ({ crewRepository: { list: vi.fn(async () => []) }, attendanceRepository: {} }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  dailySiteReport: { list: vi.fn(async () => ({ rows: [], hasMore: false })) },
  meeting: { listPage: vi.fn(async () => ({ rows: [], hasMore: false })), count: vi.fn(async () => 0) },
} }));

import { useCrews } from './useCrews';
import { useDailySiteReports } from './useDailySiteReports';
import { useMeetingsPages } from './useMeetings';
import { crewsKey, meetingsCountQuery, meetingsPagesQuery, siteReportsListQuery } from '@/src/lib/routeQueries/listFirstReads';

it('the list hooks use the keys the early reads use', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  renderHook(() => { useCrews(); useDailySiteReports({}, 0); useMeetingsPages(); }, { wrapper });
  const keys = client.getQueryCache().getAll().map((q) => JSON.stringify(q.queryKey)).sort();
  const want = [crewsKey('o1'), siteReportsListQuery('o1', {}, 0).queryKey, meetingsPagesQuery('o1').queryKey, meetingsCountQuery('o1').queryKey].map((k) => JSON.stringify(k)).sort();
  expect(keys).toEqual(want);
});
