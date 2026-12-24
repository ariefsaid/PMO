import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Admin' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { people: { create: vi.fn(async () => ({})) } } }));
vi.mock('@/src/lib/repositories/usageStandards', () => ({ usageStandardRepository: { generate: vi.fn(async () => undefined) } }));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ MATERIAL_REQUEST_QUERY_ROOT: 'material-requests' }));
vi.mock('@/src/lib/m365/connectClient', () => ({ getM365OrgApp: vi.fn(), saveM365OrgApp: vi.fn(async () => undefined), clearM365OrgApp: vi.fn() }));

import { usePeopleMutations } from './usePeople';
import { useConsumablePlanMutations } from './useUsageStandards';
import { useM365OrgApp } from './useM365OrgApp';

const setup = (hang: (key: unknown[]) => boolean) => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => (hang((filters as { queryKey: unknown[] }).queryKey) ? new Promise(() => undefined) : Promise.resolve()));
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { invalidate, wrapper };
};

it('adding a person finishes when the register refreshes, not when the expiry views do', async () => {
  const { wrapper } = setup((key) => key[0] === 'document-expiry');
  const { result } = renderHook(() => usePeopleMutations(), { wrapper });
  await act(async () => { await result.current.create.mutateAsync({ name: 'A', job_title: null, profile_id: null } as never); });
  await waitFor(() => expect(result.current.create.isSuccess).toBe(true));
});

it('a consumable plan save asks for both families at once', async () => {
  const { invalidate, wrapper } = setup(() => true);
  const { result } = renderHook(() => useConsumablePlanMutations('wo1'), { wrapper });
  act(() => { void result.current.generate.mutateAsync(undefined as never); });
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
});

it('saving the Microsoft 365 app asks for the app and the connection at once', async () => {
  const { invalidate, wrapper } = setup(() => true);
  const { result } = renderHook(() => useM365OrgApp(false), { wrapper });
  act(() => { void result.current.save.mutateAsync({} as never); });
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
});
