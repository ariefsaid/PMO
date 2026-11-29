import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const { repo, auth } = vi.hoisted(() => ({
  repo: { listHealth: vi.fn() },
  auth: { orgId: 'org-1' as string | null, role: 'Finance' },
}));
vi.mock('@/src/lib/repositories/projectMoney', () => ({ listProjectHealth: repo.listHealth }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: auth.orgId ? { org_id: auth.orgId, role: auth.role } : null }) }));
import { useProjectListHealth } from './useProjectListHealth';

const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

describe('project list health', () => {
  it('starts without waiting for the project list and returns the risk facts', async () => {
    repo.listHealth.mockResolvedValue({ p1: { atRisk: true, overBudget: false } });
    const { result } = renderHook(() => useProjectListHealth(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(repo.listHealth).toHaveBeenCalledOnce();
    expect(result.current.data).toEqual({ p1: { atRisk: true, overBudget: false } });
  });

  it('reads permitted delivery availability for an Engineer', async () => {
    auth.role = 'Engineer';
    repo.listHealth.mockClear();
    const { result } = renderHook(() => useProjectListHealth(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(repo.listHealth).toHaveBeenCalledOnce();
    auth.role = 'Finance';
  });
});
