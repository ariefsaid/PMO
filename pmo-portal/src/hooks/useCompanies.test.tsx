import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// The hooks consume the repository seam (ADR-0017), not the DAL directly.
const { company, project } = vi.hoisted(() => ({
  project: { listByClient: vi.fn().mockResolvedValue([]) },
  company: {
    list: vi.fn(),
    listOptions: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { company, project } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));

import { useCompanyOptions, useCompanies, useCompany, useCompanyMutations, useProjectsByClient } from './useCompanies';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

const freshClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

const seed = [
  { id: 'c1', name: 'Cascade Port Authority', type: 'Client', org_id: 'org-1', archived_at: null, created_at: '2026-01-01T00:00:00Z' },
];

beforeEach(() => {
  company.list.mockResolvedValue(seed);
  company.get.mockResolvedValue(seed[0]);
  company.create.mockResolvedValue({ ...seed[0], id: 'c2', name: 'New Co' });
  company.update.mockResolvedValue(undefined);
  company.archive.mockResolvedValue(undefined);
  company.delete.mockResolvedValue(undefined);
  clearOwnershipCache();
});

describe('client project cache', () => {
  it('uses the repository and is invalidated by the current org project prefix', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useProjectsByClient('c1'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(project.listByClient).toHaveBeenCalledWith('c1');
    await client.invalidateQueries({ queryKey: ['projects', 'org-1'], refetchType: 'none' });
    expect(client.getQueryState(['projects', 'org-1', 'by-client', 'c1'])?.isInvalidated).toBe(true);
  });
});

describe('useCompanies', () => {
  it("AC-CO-001: keys by ['companies', orgId] and returns company rows", async () => {
    const { result } = renderHook(() => useCompanies(), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].name).toBe('Cascade Port Authority');
    expect(company.list).toHaveBeenCalledWith(undefined, expect.any(AbortSignal));
  });

  it('AC-CO-001: passes a type filter through to the repository', async () => {
    const { result } = renderHook(() => useCompanies('Vendor'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(company.list).toHaveBeenCalledWith({ type: 'Vendor' }, expect.any(AbortSignal));
  });

  it('E01-REQ-09: leaving cancels the unfinished whole-org company read', () => {
    company.list.mockClear().mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = renderHook(() => useCompanies(), { wrapper: wrap(freshClient()) });
    const signal = company.list.mock.calls[0]?.[1] as AbortSignal | undefined;
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

describe('useCompany (single record — CW-4b /companies/:id)', () => {
  it("CW-4b: keys by ['company', orgId, id] and returns the single company via repository.get", async () => {
    const { result } = renderHook(() => useCompany('c1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.name).toBe('Cascade Port Authority');
    expect(company.get).toHaveBeenCalledWith('c1');
  });

  it('CW-4b: stays disabled (no fetch) when the id is undefined', () => {
    company.get.mockClear();
    const { result } = renderHook(() => useCompany(undefined), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(company.get).not.toHaveBeenCalled();
  });
});

describe('useCompanyMutations', () => {
  it('AC-CO-003: create invokes the repository and invalidates the companies query', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.create.mutateAsync({ name: 'New Co', type: 'Client' });
    });
    expect(company.create).toHaveBeenCalledWith({ name: 'New Co', type: 'Client' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['companies'] });
  });

  it('AC-W3-INTEG-002 (F2): create also invalidates the vendor + client FK pickers (so combobox forms do not serve a stale company list for ~5 min)', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.create.mutateAsync({ name: 'New Co', type: 'Client' });
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fk-options', 'vendor'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fk-options', 'client'] });
  });

  it('AC-W3-INTEG-002 (F2): archive also invalidates the vendor + client FK pickers (an archived company must drop out)', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.archive.mutateAsync('c1');
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fk-options', 'vendor'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fk-options', 'client'] });
  });

  it('AC-CO-004: update invokes the repository with id + input', async () => {
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.update.mutateAsync({ id: 'c1', input: { name: 'X', type: 'Vendor' } });
    });
    expect(company.update).toHaveBeenCalledWith('c1', { name: 'X', type: 'Vendor' }, undefined);
  });

  it('AC-CO-005: archive invokes the repository with the id', async () => {
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.archive.mutateAsync('c1');
    });
    expect(company.archive).toHaveBeenCalledWith('c1');
  });

  it('AC-CO-006: delete invokes the repository with the id', async () => {
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.remove.mutateAsync('c1');
    });
    expect(company.delete).toHaveBeenCalledWith('c1');
  });

  it('returns an idle pendingPush by default (PMO-owned org)', () => {
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });
    expect(result.current.pendingPush).toEqual({ status: 'idle', error: null });
  });
});

// ---------------------------------------------------------------------------
// task FIX-1 (Discover CRITICAL 1 follow-up) — pendingPush surfaces the routing that
// `repositories.company.*` already performs (Slice 1's `routeDomainWrite('companies')` guard):
// a Vendor/Client create/update on a flipped org cycles idle -> pushing -> pushed / push-failed;
// an Internal-type write NEVER shows a push badge (FR-ENA-090/091), even flipped.
// ---------------------------------------------------------------------------
describe('task FIX-1 — flipped ownership map drives pendingPush on a Vendor/Client write', () => {
  beforeEach(() => setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]));
  afterEach(() => clearOwnershipCache());

  it('create cycles pendingPush idle -> pushing -> pushed for a Vendor', async () => {
    let resolveCreate!: (v: unknown) => void;
    company.create.mockReturnValue(new Promise((res) => (resolveCreate = res)));

    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });
    expect(result.current.pendingPush.status).toBe('idle');

    let mutatePromise!: Promise<unknown>;
    act(() => {
      mutatePromise = result.current.create.mutateAsync({ name: 'Acme Vendor', type: 'Vendor' });
    });

    await waitFor(() => expect(result.current.pendingPush.status).toBe('pushing'));

    await act(async () => {
      resolveCreate({ id: 'co-ext-1', name: 'Acme Vendor', type: 'Vendor' });
      await mutatePromise;
    });

    expect(result.current.pendingPush.status).toBe('pushed');
  });

  it('a rejected create sets pendingPush to push-failed', async () => {
    company.create.mockRejectedValue(Object.assign(new Error('site unreachable'), { code: 'external-unreachable' }));
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });

    await act(async () => {
      await result.current.create.mutateAsync({ name: 'Acme Vendor', type: 'Vendor' }).catch(() => undefined);
    });

    expect(result.current.pendingPush.status).toBe('push-failed');
  });

  it('an Internal-type create never touches pendingPush, even on a flipped org (FR-ENA-090/091)', async () => {
    company.create.mockResolvedValue({ id: 'co-int-1', name: 'PMO Internal', type: 'Internal' });
    const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(freshClient()) });

    await act(async () => {
      await result.current.create.mutateAsync({ name: 'PMO Internal', type: 'Internal' });
    });

    expect(result.current.pendingPush).toEqual({ status: 'idle', error: null });
  });
});


it('local short-name save shows no external push badge and refreshes dependent project displays', async () => {
  setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
  const client = freshClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  client.setQueryData(['won-deals', 'org-1'], 'old');
  client.setQueryData(['won-deals', 'org-2'], 'other');
  const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(client) });
  await act(async () => { await result.current.update.mutateAsync({ id: 'c1', input: { name: 'Example Legal Company', type: 'Client', short_name: 'Example' } }); });
  expect(client.getQueryState(['won-deals', 'org-1'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['won-deals', 'org-2'])?.isInvalidated).toBe(false);
  expect(result.current.pendingPush.status).toBe('idle');
  for (const key of ['companies', 'company']) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
  }
  for (const key of ['projects', 'project', 'opportunity', 'sales-pipeline', 'lost-deals', 'won-deals', 'win-rate', 'dashboard', 'finance-budget-review']) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [key, 'org-1'] });
  }
});

it('#2888 a company update invalidates the record history', async () => {
  const client = freshClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const { result } = renderHook(() => useCompanyMutations(), { wrapper: wrap(client) });
  await act(async () => { await result.current.update.mutateAsync({ id: 'c1', input: { name: 'Example Legal Company', type: 'Client', short_name: 'Example' } }); });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['record-history', 'org-1'] });
});


it('AC-PERF-2975: name and type-filtered company views share one read across mounts', async () => {
  company.listOptions.mockResolvedValue([
    { id: 'client', name: 'Client', short_name: null, type: 'Client' },
    { id: 'vendor', name: 'Vendor', short_name: null, type: 'Vendor' },
  ]);
  const client = freshClient();
  const first = renderHook(() => ({ all: useCompanyOptions(), clients: useCompanyOptions(undefined, 'Client') }), { wrapper: wrap(client) });
  await waitFor(() => expect(first.result.current.clients.isSuccess).toBe(true));
  expect(first.result.current.all.data).toHaveLength(2);
  expect(first.result.current.clients.data?.map((row) => row.id)).toEqual(['client']);
  first.unmount();
  const second = renderHook(() => useCompanyOptions(undefined, 'Vendor'), { wrapper: wrap(client) });
  await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
  expect(second.result.current.data?.map((row) => row.id)).toEqual(['vendor']);
  expect(company.listOptions).toHaveBeenCalledTimes(1);
  expect(client.getQueryCache().findAll({ queryKey: ['companies', 'org-1', 'options'] })).toHaveLength(1);
});
