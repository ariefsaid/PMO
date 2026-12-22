import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type React from 'react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const RAW = 'duplicate key value violates unique constraint "projects_pkey"';
vi.mock('@/src/lib/repositories', () => ({
  repositories: { project: { updateGoProbability: vi.fn(), transition: vi.fn(() => Promise.reject(Object.assign(new Error(RAW), { code: '23505' }))) } },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm', role: 'Project Manager', org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => ({ data: { projects: [] }, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-27' }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({ useProjectWinEligibility: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useProjectStatusLabel', () => ({ useProjectStatusLabel: () => (s: string) => s }));
import { repositories } from '@/src/lib/repositories';
import { useDealActions } from './useDealActions';

it('shows a plain message, not the raw server error, when a status change fails', async () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}><ToastProvider>{children}</ToastProvider></QueryClientProvider>
  );
  const { result } = renderHook(() => useDealActions({ id: 'p1', status: 'Leads', contract_value: 100, currency: 'USD' } as ProjectWithRefs), { wrapper });
  await act(async () => { await result.current.runTransition('Bidding'); });
  expect(result.current.error).toBeTruthy();
  expect(result.current.error).not.toContain('duplicate key');
  expect(result.current.error).not.toContain('projects_pkey');
});

it('refuses an empty chance instead of saving it as 0%', async () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}><ToastProvider>{children}</ToastProvider></QueryClientProvider>
  );
  const { result } = renderHook(() => useDealActions({ id: 'p1', status: 'Leads', contract_value: 100, currency: 'USD' } as ProjectWithRefs), { wrapper });
  act(() => result.current.setGoInput(''));
  await act(async () => { await result.current.saveProbability({ preventDefault() {} } as React.FormEvent<HTMLFormElement>, 'go', true); });
  expect(result.current.probError.go).toBe('Enter a whole number from 0 to 100.');
  expect(repositories.project.updateGoProbability).not.toHaveBeenCalled();
});
