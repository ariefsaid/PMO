import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';

/**
 * Aggregation gating for the ⌘K record search: only ENABLED sources contribute to the palette's
 * pending/error aggregate and to `refetch`. A disabled query idles as "pending" in TanStack, so
 * the aggregate must skip denied sources — otherwise an Engineer opening the palette would see
 * skeletons (or a failure) for reads that can never appear for them.
 */
const { state } = vi.hoisted(() => ({
  state: {
    projects: { data: [] as unknown[], isPending: false, isError: false, isFetching: false, refetch: vi.fn() },
    procurements: { data: [] as unknown[], isPending: true, isError: false, isFetching: false, refetch: vi.fn() },
    pipeline: { data: { stages: [], projects: [] as unknown[] }, isPending: true, isError: true, isFetching: false, refetch: vi.fn() },
    companies: { data: [] as unknown[], isPending: true, isError: false, isFetching: false, refetch: vi.fn() },
    contacts: { data: [] as unknown[], isPending: true, isError: false, isFetching: false, refetch: vi.fn() },
    incidents: { data: [] as unknown[], isPending: true, isError: false, isFetching: false, refetch: vi.fn() },
  },
}));

vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => state.projects }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useAllWorkOrders: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => state.procurements }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => state.pipeline }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => state.companies }));
vi.mock('@/src/hooks/useContacts', () => ({ useContacts: () => state.contacts }));
vi.mock('@/src/hooks/useIncidents', () => ({ useIncidents: () => state.incidents }));

import { useRecordSearch } from '../useRecordSearch';

const navigate = vi.fn();

const wrap = (realRole: string | null) => ({ children }: { children: React.ReactNode }) => (
  <ImpersonationProvider realRole={realRole as never}>{children}</ImpersonationProvider>
);

describe('useRecordSearch — aggregate covers only enabled sources', () => {
  it('an Engineer (sources denied): a denied source pending/errored never marks the palette', () => {
    // Denied sources report pending=true (procurement, companies, contacts, incidents) and the
    // pipeline even reports an error — none of that may surface for a role that cannot see them.
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Engineer') });
    expect(result.current.isPending).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.records).toHaveLength(0);
  });

  const keys = ['projects', 'procurements', 'pipeline', 'companies', 'contacts', 'incidents'] as const;
  const reset = () => {
    for (const k of keys) {
      Object.assign(state[k], { isPending: false, isError: false, isFetching: false });
      state[k].refetch.mockClear();
    }
  };
  const calls = () => keys.filter((k) => state[k].refetch.mock.calls.length > 0);

  it('refetch retries only the enabled sources (a failed enabled project; denied failures skipped)', () => {
    reset();
    state.projects.isError = true;
    // Denied for an Engineer, yet failed: must never be retried.
    state.pipeline.isError = true;
    state.procurements.isError = true;
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Engineer') });
    result.current.refetch();
    expect(calls()).toEqual(['projects']);
    expect(state.projects.refetch).toHaveBeenCalledTimes(1);
  });

  it('one failed source retries alone; healthy sources are skipped', () => {
    reset();
    state.companies.isError = true;
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Admin') });
    result.current.refetch();
    expect(calls()).toEqual(['companies']);
  });

  it('several failures each retry once; a source already in flight is not doubled', () => {
    reset();
    state.projects.isError = true;
    state.contacts.isError = true;
    state.incidents.isError = true;
    state.incidents.isFetching = true;
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Admin') });
    result.current.refetch();
    expect(calls()).toEqual(['projects', 'contacts']);
    expect(state.incidents.refetch).not.toHaveBeenCalled();
  });

  it('joins a retry started before the next render instead of cancelling the read', () => {
    reset();
    state.contacts.isError = true;
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Admin') });
    // The UI can still see the previous isFetching while the query client is already busy.
    result.current.refetch();
    expect(state.contacts.refetch).toHaveBeenCalledWith({ cancelRefetch: false });
  });

  it('all lists succeeded: refetch sends nothing, records stay', () => {
    reset();
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Admin') });
    result.current.refetch();
    expect(calls()).toEqual([]);
  });

  it('a closed palette sends nothing even when sources show an error', () => {
    reset();
    state.projects.isError = true;
    const { result } = renderHook(() => useRecordSearch(navigate, { enabled: false }), { wrapper: wrap('Admin') });
    result.current.refetch();
    expect(calls()).toEqual([]);
  });

  it('a retry-in-flight source flips back to healthy: recovery leaves no stale retry', () => {
    reset();
    state.projects.isError = true;
    const { result, rerender } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Admin') });
    result.current.refetch();
    expect(state.projects.refetch).toHaveBeenCalledTimes(1);
    state.projects.isError = false;
    rerender();
    expect(result.current.isError).toBe(false);
    result.current.refetch();
    expect(state.projects.refetch).toHaveBeenCalledTimes(1);
  });

  it('an Admin: pending/error of every enabled source still aggregates', () => {
    reset();
    state.procurements.isPending = true;
    state.pipeline.isPending = true;
    state.pipeline.isError = true;
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrap('Admin') });
    expect(result.current.isPending).toBe(true);
    expect(result.current.isError).toBe(true);
  });
});
