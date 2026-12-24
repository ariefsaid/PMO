import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FormEvent, ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

/** #3733: saving a probability refreshes the pipeline once. The invalidation already reads the mounted pipeline again. */
const h = vi.hoisted(() => ({ refetch: vi.fn(async () => undefined), update: vi.fn(async () => undefined) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { project: { updateGoProbability: h.update, updateGetProbability: h.update, transition: vi.fn() } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm', role: 'Project Manager', org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => ({ data: { projects: [{ id: 'p1', go_probability: 0.5, get_probability: 0.5 }] }, refetch: h.refetch }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-27' }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({ useProjectWinEligibility: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useProjectStatusLabel', () => ({ useProjectStatusLabel: () => (s: string) => s }));
import { useDealActions } from './useDealActions';

it('does not read the pipeline a second time after the invalidation', async () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider>;
  const { result } = renderHook(() => useDealActions({ id: 'p1', status: 'Leads', contract_value: 100, currency: 'USD' } as ProjectWithRefs), { wrapper });
  act(() => result.current.setGoInput('60'));
  await act(async () => { await result.current.saveProbability({ preventDefault: () => undefined } as FormEvent<HTMLFormElement>, 'go'); });
  await waitFor(() => expect(h.update).toHaveBeenCalledWith('p1', 0.6));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sales-pipeline', 'o1'] });
  expect(h.refetch).not.toHaveBeenCalled();
});
