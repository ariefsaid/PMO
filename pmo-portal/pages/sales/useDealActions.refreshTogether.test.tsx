import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/lib/repositories', () => ({ repositories: { project: { updateGoProbability: vi.fn(), transition: vi.fn(async () => undefined) } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm', role: 'Project Manager', org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => ({ data: { projects: [] }, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-27' }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({ useProjectWinEligibility: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useProjectStatusLabel', () => ({ useProjectStatusLabel: () => (s: string) => s }));
import { useDealActions } from './useDealActions';

it('a deal move asks for every affected family at once, not one after another', async () => {
  const client = new QueryClient();
  // The first refresh never finishes. A serial move would never ask for the rest.
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockImplementation(() => new Promise(() => undefined));
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><ToastProvider>{children}</ToastProvider></QueryClientProvider>;
  const { result } = renderHook(() => useDealActions({ id: 'p1', status: 'Leads', contract_value: 100, currency: 'USD' } as ProjectWithRefs), { wrapper });
  act(() => { void result.current.runTransition('Bidding'); });
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(6));
});
