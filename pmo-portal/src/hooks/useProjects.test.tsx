import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

vi.mock('@/src/lib/db/projects', () => ({
  listProjects: vi.fn().mockResolvedValue([{ id: 'p1', name: 'X', client: null, pm: null }]),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1', role: 'Project Manager' }, role: 'Project Manager' }),
}));

const { listRecordHistory, milestoneDatesForProjects, repoCreate, repoUpdateHeader, repoList, repoListPicker, repoListNumbers, repoGetWithRefs, listClientCompanies, listProjectManagers } = vi.hoisted(() => ({
  listRecordHistory: vi.fn(),
  listClientCompanies: vi.fn().mockResolvedValue([{ id: 'c1', name: 'Acme', type: 'Client' }]),
  listProjectManagers: vi.fn().mockResolvedValue([{ id: 'u1', full_name: 'Alice Manager', role: 'Project Manager' }]),
  milestoneDatesForProjects: vi.fn().mockResolvedValue([]),
  repoList: vi.fn().mockResolvedValue([{ id: 'p1', name: 'X', client: null, pm: null }]),
  repoListPicker: vi.fn().mockResolvedValue([{ id: 'p1', name: 'X' }]),
  repoListNumbers: vi.fn().mockResolvedValue([{ id: 'p1', pmo_project_number: 'PMO-1' }]),
  repoGetWithRefs: vi.fn().mockResolvedValue({ id: 'p1', name: 'X', client: null, pm: null }),
  repoCreate: vi.fn().mockResolvedValue({ id: 'new' }),
  repoUpdateHeader: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    recordHistory: { list: listRecordHistory },
    milestone: { milestoneDatesForProjects },
    company: { listOptions: listClientCompanies },
    profile: { listOrgProfiles: listProjectManagers },
    project: {
      list: repoList,
      listPickerOptions: repoListPicker,
      listNumbers: repoListNumbers,
      getWithRefs: repoGetWithRefs,
      create: repoCreate,
      updateHeader: repoUpdateHeader,
      archive: vi.fn(),
      delete: vi.fn(),
      setContractValue: vi.fn(),
    },
  },
}));

import {
  useProjects,
  useProjectPickerOptions,
  useProject,
  usePrefetchProject,
  useClientCompanies,
  useProjectManagers,
  useProjectsMilestoneDates,
  useProjectMutations,
} from './useProjects';
import { useRecordHistory } from './useRecordHistory';
import { projectKeys } from './projectQueryKeys';

/** Fresh QueryClient per test to avoid cross-test cache bleed. */
const makeWrapper = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return Wrapper;
};

describe('useProjects', () => {
  it("keys by ['projects', orgId] and returns rows (FR-QRY-002, FR-PROJ-001)", async () => {
    const { result } = renderHook(() => useProjects(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].name).toBe('X');
    expect(repoList).toHaveBeenCalled();
  });
});


describe('useClientCompanies', () => {
  it("keys by ['companies', 'client', orgId] and returns company rows (FR-QRY-002)", async () => {
    const { result } = renderHook(() => useClientCompanies(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].name).toBe('Acme');
    expect(listClientCompanies).toHaveBeenCalled();
  });

  it('returns company rows with correct shape (name field present)', async () => {
    const { result } = renderHook(() => useClientCompanies(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0]).toHaveProperty('name', 'Acme');
    expect(result.current.data?.[0]).toHaveProperty('type', 'Client');
  });
});

describe('useProjectManagers', () => {
  it("keys by ['profiles', 'pm', orgId] and returns profile rows (FR-QRY-002)", async () => {
    const { result } = renderHook(() => useProjectManagers(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].full_name).toBe('Alice Manager');
    expect(listProjectManagers).toHaveBeenCalled();
  });
});

describe('useProjectsMilestoneDates', () => {
  it('does NOT call the RPC when active=false (calendar not shown — NFR-CAL-PERF-001)', async () => {
    milestoneDatesForProjects.mockClear();
    const { result } = renderHook(
      () => useProjectsMilestoneDates(['p1'], false),
      { wrapper: makeWrapper() },
    );
    // Query is disabled; isPending stays true and RPC is never invoked.
    expect(result.current.isPending).toBe(true);
    expect(milestoneDatesForProjects).not.toHaveBeenCalled();
  });

  it('calls the RPC when active=true and ids are non-empty (NFR-CAL-PERF-001)', async () => {
    milestoneDatesForProjects.mockClear();
    const { result } = renderHook(
      () => useProjectsMilestoneDates(['p1'], true),
      { wrapper: makeWrapper() },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(milestoneDatesForProjects).toHaveBeenCalledWith(['p1']);
  });

  it('passes the visible range to the read, and a new range is a new read', async () => {
    milestoneDatesForProjects.mockClear();
    const { result, rerender } = renderHook(
      ({ range }) => useProjectsMilestoneDates(['p1'], true, range),
      { wrapper: makeWrapper(), initialProps: { range: { from: '2026-06-01', to: '2026-07-12' } } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(milestoneDatesForProjects).toHaveBeenCalledWith(['p1'], { from: '2026-06-01', to: '2026-07-12' });
    rerender({ range: { from: '2026-07-01', to: '2026-08-09' } });
    await waitFor(() => expect(milestoneDatesForProjects).toHaveBeenCalledWith(['p1'], { from: '2026-07-01', to: '2026-08-09' }));
  });

  it('does NOT call the RPC when ids are empty even if active=true (short-circuit)', async () => {
    milestoneDatesForProjects.mockClear();
    const { result } = renderHook(
      () => useProjectsMilestoneDates([], true),
      { wrapper: makeWrapper() },
    );
    expect(result.current.isPending).toBe(true);
    expect(milestoneDatesForProjects).not.toHaveBeenCalled();
  });
});

describe('useProjectMutations — cache invalidation (AC-EC-003)', () => {
  it('defaults a project created through the mutation hook to its Project Manager creator', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useProjectMutations(), { wrapper: Wrapper });
    repoCreate.mockClear();
    await result.current.create.mutateAsync({ name: 'Own deal', status: 'Leads', client_id: null, end_client_id: null, project_manager_id: null, contract_value: 0, start_date: null, end_date: null });
    expect(repoCreate).toHaveBeenCalledWith(expect.objectContaining({ project_manager_id: 'u1' }));
  });
  it('AC-EC-003: a project create invalidates sales-pipeline and lost-deals (plus projects/opportunity)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    qc.setQueryData(['won-deals', 'org-1'], 'old');
    qc.setQueryData(['won-deals', 'org-2'], 'other');
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProjectMutations(), { wrapper: Wrapper });
    repoCreate.mockClear();
    await result.current.create.mutateAsync({
      name: 'X', status: 'Leads', client_id: null, end_client_id: null,
      project_manager_id: null, contract_value: 0, start_date: null, end_date: null,
    });
    const keys = spy.mock.calls.flatMap((c) => (c[0]?.queryKey ?? []) as string[]);
    expect(keys).toContain('projects');
    expect(keys).toContain('opportunity');
    expect(keys).toContain('sales-pipeline');
    expect(keys).toContain('lost-deals');
    expect(qc.getQueryState(['won-deals', 'org-1'])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(['won-deals', 'org-2'])?.isInvalidated).toBe(false);
  });

  it('AC-EC-003: a header update invalidates sales-pipeline and lost-deals too', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProjectMutations(), { wrapper: Wrapper });
    repoUpdateHeader.mockClear();
    await result.current.updateHeader.mutateAsync({
      id: 'p1',
      input: {
        name: 'Y', code: null, client_id: null, end_client_id: null,
        project_manager_id: null, start_date: null, end_date: null,
      },
    });
    const keys = spy.mock.calls.flatMap((c) => (c[0]?.queryKey ?? []) as string[]);
    expect(keys).toContain('sales-pipeline');
    expect(keys).toContain('lost-deals');
  });
});

describe('useProjectMutations history (#2888)', () => {
  it('refetches the open project History after saving', async () => {
    const wrapper = makeWrapper();
    listRecordHistory.mockReset()
      .mockResolvedValueOnce({ events: [], nextCursor: null })
      .mockResolvedValueOnce({ events: [{ id: 'project-edit' }], nextCursor: null });
    const { result } = renderHook(() => ({
      history: useRecordHistory({ entityType: 'project', entityId: 'p1', includeChildren: true }),
      updateHeader: useProjectMutations().updateHeader,
    }), { wrapper });

    await waitFor(() => expect(result.current.history.data?.pages[0].events).toEqual([]));
    await result.current.updateHeader.mutateAsync({
      id: 'p1',
      input: { name: 'Updated project', code: null, client_id: null, end_client_id: null, project_manager_id: null, start_date: null, end_date: null },
    });

    await waitFor(() => expect(result.current.history.data?.pages[0].events).toEqual([{ id: 'project-edit' }]));
  });

  it('a header update invalidates the record history so the edit shows in place', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useProjectMutations(), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    await result.current.updateHeader.mutateAsync({ id: 'p1', input: { name: 'Y', code: null, client_id: null, end_client_id: null, project_manager_id: null, start_date: null, end_date: null } });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['record-history', 'org-1'] });
  });
});

describe('projectKeys.detail', () => {
  it('returns org-scoped project query key matching useProject', () => {
    expect(projectKeys.detail('org-1', 'p1')).toEqual(['project', 'org-1', 'p1']);
  });
});

describe('useProject', () => {
  it("keys by ['project', orgId, id] and loads project with refs", async () => {
    const { result } = renderHook(() => useProject('p1'), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.name).toBe('X');
    expect(repoGetWithRefs).toHaveBeenCalledWith('p1');
  });

  it('is disabled when id is undefined', () => {
    const { result } = renderHook(() => useProject(undefined), { wrapper: makeWrapper() });
    expect(result.current.isPending).toBe(true);
    expect(repoGetWithRefs).not.toHaveBeenCalled();
  });
});

describe('usePrefetchProject', () => {
  it('prefetches project record using exact org-scoped useProject key', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const prefetchSpy = vi.spyOn(qc, 'prefetchQuery');
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => usePrefetchProject(), { wrapper: Wrapper });
    result.current('p1');

    expect(prefetchSpy).toHaveBeenCalledTimes(1);
    expect(prefetchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: ['project', 'org-1', 'p1'],
        staleTime: 30_000,
      }),
    );
  });

  it('dedupes repeated prefetch triggers for the same project', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const prefetchSpy = vi.spyOn(qc, 'prefetchQuery');
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => usePrefetchProject(), { wrapper: Wrapper });
    // Simulate hover, focus, and click in rapid succession
    result.current('p1');
    result.current('p1');
    result.current('p1');

    expect(prefetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does nothing when id is undefined', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const prefetchSpy = vi.spyOn(qc, 'prefetchQuery');
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => usePrefetchProject(), { wrapper: Wrapper });
    result.current(undefined);

    expect(prefetchSpy).not.toHaveBeenCalled();
  });
});

describe('useProjectPickerOptions', () => {
  it('reads the narrow picker list and a project write refetches it (key under projectKeys.all)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProjectPickerOptions(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'p1', name: 'X' }]));
    expect(repoList).not.toHaveBeenCalled();
    repoListPicker.mockClear();
    await qc.invalidateQueries({ queryKey: projectKeys.all('org-1') });
    await waitFor(() => expect(repoListPicker).toHaveBeenCalledTimes(1));
  });
});
