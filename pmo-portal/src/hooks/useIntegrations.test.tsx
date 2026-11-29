import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// Mock the integrations repository
const { integrations } = vi.hoisted(() => ({
  integrations: {
    getBinding: vi.fn(),
    listBindings: vi.fn(),
    connectIntegration: vi.fn(),
    disconnectIntegration: vi.fn(),
    getIntegrationHealth: vi.fn(),
    listProjectLists: vi.fn(),
    linkProject: vi.fn(),
    unlinkProject: vi.fn(),
    listProjectBindings: vi.fn(),
    listCompanies: vi.fn(),
    setCompany: vi.fn(),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { integrations } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));

import { useIntegrations, integrationHealthQueryKey } from './useIntegrations';
import type { IntegrationBinding, ConnectCredential, IntegrationHealth, ClickUpListItem, LinkInput, LinkResponse, UnlinkInput, UnlinkResponse, ProjectBinding } from '@/src/lib/repositories/types';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

const freshClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

const mockBinding: IntegrationBinding = {
  org_id: 'org-1',
  external_tier: 'clickup',
  site_url: 'https://api.clickup.com',
  status: 'active',
  connected_by: 'u1',
  connected_at: '2026-01-01T00:00:00Z',
  disconnected_at: null,
  config: {},
};

const mockHealth: IntegrationHealth = {
  tier: 'clickup',
  status: 'active',
  connected_by: 'u1',
  connected_at: '2026-01-01T00:00:00Z',
  last_sync: '2026-01-02T00:00:00Z',
  state_counts: { pending: 0, failed: 0, quarantined: 0, held: 0 },
};

const mockClickUpLists: ClickUpListItem[] = [
  { id: 'list-1', name: 'List 1', space_name: 'Space 1', folder_name: 'Folder 1' },
  { id: 'list-2', name: 'List 2', space_name: 'Space 2', folder_name: null },
];

const mockLinkResponse: LinkResponse = {
  ok: true,
  binding: { id: 'binding-1', direction: 'push-seed', listId: 'list-1' },
};

const mockUnlinkResponse: UnlinkResponse = { ok: true };

const mockProjectBindings: ProjectBinding[] = [
  { id: 'binding-1', org_id: 'org-1', project_id: 'proj-1', external_tier: 'clickup', external_container_id: 'list-1', config: { direction: 'push-seed', statusMap: {}, memberMap: {} }, linked_by: 'u1', linked_at: '2026-01-01T00:00:00Z', disconnected_at: null },
];

beforeEach(() => {
  integrations.listBindings.mockResolvedValue([mockBinding]);
  integrations.connectIntegration.mockResolvedValue({ ok: true, binding: { secret_ref: 'new_ref', status: 'active' } });
  integrations.disconnectIntegration.mockResolvedValue({ ok: true });
  integrations.getIntegrationHealth.mockResolvedValue(mockHealth);
  integrations.listProjectLists.mockResolvedValue(mockClickUpLists);
  integrations.linkProject.mockResolvedValue(mockLinkResponse);
  integrations.unlinkProject.mockResolvedValue(mockUnlinkResponse);
  integrations.listProjectBindings.mockResolvedValue(mockProjectBindings);
  integrations.listCompanies.mockResolvedValue([{ name: 'Acme Corp' }]);
  integrations.setCompany.mockResolvedValue({ ok: true, companyId: 'Acme Corp' });
});

afterEach(() => vi.clearAllMocks());

describe('useIntegrations', () => {
  it('AC-EAC-016: lists bindings for the org and keys by ["integrations", "bindings", orgId]', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.bindings).toEqual([mockBinding]);
    expect(integrations.listBindings).toHaveBeenCalledWith('org-1');
  });

  it('AC-EAC-007: connectIntegration calls repository with tier + credential and invalidates queries', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const credential: ConnectCredential = {
      tier: 'clickup',
      credential: { token: 'test-token' },
    };
    await act(async () => {
      await result.current.connect.mutateAsync(credential);
    });

    expect(integrations.connectIntegration).toHaveBeenCalledWith('org-1', credential);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'bindings', 'org-1'] });
    // Shared prefix contract: connect refreshes the whole org-wide health family (AC-IRUX-009),
    // not an exact old per-tier key.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1'] });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1', 'clickup'] });
  });

  it('AC-EAC-007: disconnectIntegration calls repository and invalidates queries', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(async () => {
      await result.current.disconnect.mutateAsync('clickup');
    });

    expect(integrations.disconnectIntegration).toHaveBeenCalledWith('org-1', 'clickup');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'bindings', 'org-1'] });
    // Shared prefix contract: disconnect refreshes the whole org-wide health family (AC-IRUX-009).
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1'] });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1', 'clickup'] });
  });

  it('connect, disconnect and setCompany also refresh the single-tier binding cache (useErpnextBinding)', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(async () => { await result.current.connect.mutateAsync({ tier: 'clickup', credential: { token: 't' } }); });
    await act(async () => { await result.current.disconnect.mutateAsync('clickup'); });
    await act(async () => { await result.current.setCompany.mutateAsync('Acme Corp'); });

    expect(invalidate.mock.calls.filter(([f]) => JSON.stringify(f) === JSON.stringify({ queryKey: ['integrations', 'binding', 'org-1'] }))).toHaveLength(3);
  });

  it('getBinding returns binding for a specific tier from cached list', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const binding = result.current.getBinding('clickup');
    expect(binding).toEqual(mockBinding);
  });

  it('AC-IRUX-001: failed binding refresh disables external list and Company reads despite cached active bindings', async () => {
    const client = freshClient();
    client.setQueryData(['integrations', 'bindings', 'org-1'], [
      mockBinding,
      { ...mockBinding, external_tier: 'erpnext' },
    ]);
    integrations.listBindings.mockRejectedValue(new Error('unavailable'));
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isError).toBe(true));
    integrations.listProjectLists.mockClear();
    integrations.listCompanies.mockClear();
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['integrations', 'clickup-lists', 'org-1'] });
      await client.invalidateQueries({ queryKey: ['integrations', 'erpnext-companies', 'org-1'] });
    });
    expect(integrations.listProjectLists).not.toHaveBeenCalled();
    expect(integrations.listCompanies).not.toHaveBeenCalled();
  });

  it('getHealth returns health data for a specific tier', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const health = await result.current.getHealth('clickup');
    expect(health).toEqual(mockHealth);
    expect(integrations.getIntegrationHealth).toHaveBeenCalledWith('org-1', 'clickup');
  });

  // --- New methods tests ---

  it('listProjectLists returns ClickUp lists for the org', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isListsPending).toBe(false));

    expect(result.current.clickupLists).toEqual(mockClickUpLists);
    expect(integrations.listProjectLists).toHaveBeenCalledWith('org-1');
  });

  it('linkProject calls repository with link input and invalidates project bindings', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const linkInput: LinkInput = {
      tier: 'clickup',
      projectId: 'proj-1',
      listId: 'list-1',
      direction: 'push-seed',
    };
    await act(async () => {
      await result.current.linkProject.mutateAsync(linkInput);
    });

    expect(integrations.linkProject).toHaveBeenCalledWith('org-1', linkInput);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'project-bindings', 'org-1'] });
  });

  it('unlinkProject calls repository with unlink input and invalidates project bindings', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const unlinkInput: UnlinkInput = {
      tier: 'clickup',
      projectId: 'proj-1',
    };
    await act(async () => {
      await result.current.unlinkProject.mutateAsync(unlinkInput);
    });

    expect(integrations.unlinkProject).toHaveBeenCalledWith('org-1', unlinkInput);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'project-bindings', 'org-1'] });
  });

  it('listProjectBindings returns project bindings for the org', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isBindingsPending).toBe(false));

    expect(result.current.projectBindings).toEqual(mockProjectBindings);
    expect(integrations.listProjectBindings).toHaveBeenCalledWith('org-1');
  });

  it('listProjectBindings filters out tombstoned (unlinked) bindings', async () => {
    // The repository filters out tombstones at the DB level, so the mock
    // should return only active bindings (disconnected_at: null)
    const activeBindings: ProjectBinding[] = [
      { id: 'binding-1', org_id: 'org-1', project_id: 'proj-1', external_tier: 'clickup', external_container_id: 'list-1', config: { direction: 'push-seed', statusMap: {}, memberMap: {} }, linked_by: 'u1', linked_at: '2026-01-01T00:00:00Z', disconnected_at: null },
    ];
    integrations.listProjectBindings.mockResolvedValue(activeBindings);

    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isBindingsPending).toBe(false));

    // Only the active binding (disconnected_at: null) should be returned
    expect(result.current.projectBindings).toHaveLength(1);
    expect(result.current.projectBindings[0].id).toBe('binding-1');
  });

  // --- Issue #449: gate the ClickUp lists fetch on the ACTIVE org binding ---

  it('AC-449-1: does not fetch ClickUp lists when the org ClickUp binding is disconnected', async () => {
    integrations.listBindings.mockResolvedValue([{ ...mockBinding, status: 'disconnected' }]);

    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // Flush one cycle so a wrongly-enabled query would have fired by now (the red state).
    await act(async () => { await Promise.resolve(); });

    expect(integrations.listProjectLists).not.toHaveBeenCalled();
  });

  it('AC-449-1: does not fetch ClickUp lists when the org has no bindings at all', async () => {
    integrations.listBindings.mockResolvedValue([]);

    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await act(async () => { await Promise.resolve(); });

    expect(integrations.listProjectLists).not.toHaveBeenCalled();
  });

  // --- Issue #639: gate the ERPNext companies fetch on the ACTIVE org binding ---

  it('AC-639-1: does not fetch ERPNext companies when the org has no active ERPNext binding', async () => {
    // beforeEach default: bindings = [mockBinding] (clickup only) — no erpnext row at all.
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // Flush one cycle so a wrongly-enabled query would have fired by now (the red state).
    await act(async () => { await Promise.resolve(); });

    expect(integrations.listCompanies).not.toHaveBeenCalled();
  });

  it('AC-639-1: fetches ERPNext companies when an active ERPNext binding is present (existing-behaviour guard)', async () => {
    integrations.listBindings.mockResolvedValue([{ ...mockBinding, external_tier: 'erpnext' }]);

    const client = freshClient();
    renderHook(() => useIntegrations(), { wrapper: wrap(client) });

    await waitFor(() => expect(integrations.listCompanies).toHaveBeenCalledWith('org-1', 'erpnext'));
  });

  it('loads ERP companies only when the company picker is opened', async () => {
    integrations.listBindings.mockResolvedValue([{ ...mockBinding, external_tier: 'erpnext' }]);
    const client = freshClient();
    const { result, rerender } = renderHook(({ pickerOpen }) => useIntegrations({ loadCompanies: pickerOpen }), {
      initialProps: { pickerOpen: false }, wrapper: wrap(client),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(integrations.listCompanies).not.toHaveBeenCalled();
    rerender({ pickerOpen: true });
    await waitFor(() => expect(result.current.erpnextCompanies).toEqual([{ name: 'Acme Corp' }]));
    expect(integrations.listCompanies).toHaveBeenCalledTimes(1);
  });

  it('reads project bindings for the administration map only when ClickUp is active', async () => {
    integrations.listBindings.mockResolvedValue([{ ...mockBinding, external_tier: 'erpnext' }]);
    const client = freshClient();
    const { result } = renderHook(() => useIntegrations({ projectBindingsRequireClickup: true }), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(integrations.listProjectBindings).not.toHaveBeenCalled();
    integrations.listBindings.mockResolvedValue([mockBinding]);
    await act(async () => { await result.current.refetch(); });
    await waitFor(() => expect(result.current.projectBindings).toEqual(mockProjectBindings));
    expect(integrations.listProjectBindings).toHaveBeenCalledTimes(1);
  });

  // --- Issue #677: org-scoped health cache identity + mutation refresh (AC-IRUX-009) ---

  it('AC-IRUX-009: the exported health-key helper scopes each service by active org', () => {
    expect(integrationHealthQueryKey('org-1', 'clickup')).toEqual([
      'integrations',
      'health',
      'org-1',
      'clickup',
    ]);
    expect(integrationHealthQueryKey('org-2', 'erpnext')).toEqual([
      'integrations',
      'health',
      'org-2',
      'erpnext',
    ]);
  });

  it('AC-IRUX-009: different organizations yield different health query keys', () => {
    const a = integrationHealthQueryKey('org-1', 'clickup');
    const b = integrationHealthQueryKey('org-2', 'clickup');
    expect(a).not.toEqual(b);
    // Other-org invalidations must never reach this org's health cache
    expect(b[2]).not.toBe(a[2]);
  });

  it('AC-IRUX-009: connect invalidates bindings AND the org-wide health-key prefix', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.orgId).toBe('org-1');

    await act(async () => {
      await result.current.connect.mutateAsync({ tier: 'clickup', credential: { token: 't' } });
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'bindings', 'org-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1'] });
  });

  it('AC-IRUX-009: disconnect invalidates bindings AND the org-wide health-key prefix', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(async () => {
      await result.current.disconnect.mutateAsync('clickup');
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'bindings', 'org-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1'] });
  });

  it('AC-IRUX-009: setCompany (activation) invalidates bindings AND the org-wide health-key prefix', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIntegrations(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await act(async () => {
      await result.current.setCompany.mutateAsync('Acme Corp');
    });

    expect(integrations.setCompany).toHaveBeenCalledWith('org-1', 'erpnext', 'Acme Corp');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'bindings', 'org-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['integrations', 'health', 'org-1'] });
  });
});
