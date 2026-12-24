import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Admin' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
vi.mock('@/src/lib/repositories/headcount', () => ({ headcountRepository: { clear: vi.fn(async () => undefined) } }));
vi.mock('@/src/lib/db/workOrderResponsible', () => ({ setWorkOrderResponsiblePerson: vi.fn(async () => undefined) }));

import { useHeadcountMutations } from './useHeadcount';
import { useSetResponsiblePerson } from './useWorkOrderResponsible';

/** The first refresh never finishes: a save that waits for it before it asks for the second would never ask. */
function setup() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockImplementation(() => new Promise(() => undefined));
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { invalidate, wrapper };
}

describe('saves refresh their families together', () => {
  it('a head count save asks for the day and the plan-versus-actual figures at once', async () => {
    const { invalidate, wrapper } = setup();
    const { result } = renderHook(() => useHeadcountMutations(), { wrapper });
    act(() => { void result.current.clear.mutateAsync('h1'); });
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
  });
  it('setting the responsible person asks for both reads at once', async () => {
    const { invalidate, wrapper } = setup();
    const { result } = renderHook(() => useSetResponsiblePerson('wo1'), { wrapper });
    act(() => { void result.current.mutateAsync('p1'); });
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
  });
});
