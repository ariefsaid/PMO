import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    meeting: { get: vi.fn(async () => ({ id: 'm1', notes: [] })) },
    timesheet: { list: vi.fn(async () => []) },
  },
}));
vi.mock('@/src/lib/repositories/materialRequests', () => ({
  materialRequestRepository: { get: vi.fn(async () => ({ id: 'r1', lines: [] })) },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));

import { queryIsKeepable } from '@/src/lib/queryPersistence';
import { useMeeting } from './useMeetings';
import { useMaterialRequest } from './useMaterialRequests';
import { useTimesheets } from './useTimesheets';

/**
 * A screen that seeds an editor or form once from a read must never be seeded from the device copy: after a reload
 * the fresh answer would not reach the open draft, and saving it would write the older content back (ADR-0129).
 */
describe('reads that seed a draft are never kept on the device', () => {
  const cases: [string, () => unknown][] = [
    ['meeting minutes (the minutes editor)', () => useMeeting('m1')],
    ['a material request (its draft edit form)', () => useMaterialRequest('r1')],
    ["the person's timesheets (the week's hours editor)", () => useTimesheets(true)],
  ];
  it.each(cases)('%s', async (_name, hook) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    renderHook(hook, { wrapper });
    await waitFor(() => expect(qc.getQueryCache().getAll().some((q) => q.state.status === 'success')).toBe(true));
    const read = qc.getQueryCache().getAll().find((q) => q.state.status === 'success')!;
    expect(queryIsKeepable(read)).toBe(false);
  });
});
