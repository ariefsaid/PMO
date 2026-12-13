import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { useCachedRecordLists } from './useCachedRecordLists';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));

describe('work order breadcrumb', () => {
  it('uses the project embedded in the page read without fetching a project list', async () => {
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useCachedRecordLists('/work-orders/w1'), { wrapper });
    act(() => qc.setQueryData(['work-order', 'org-1', 'w1'], { id: 'w1', wo_number: 'WO-1', project_id: 'p1', project: { id: 'p1', name: 'Harbour' } }));
    await waitFor(() => expect(result.current.lists.projects?.find((project) => project.id === 'p1')?.name).toBe('Harbour'));
    expect(qc.isFetching()).toBe(0);
  });
});
