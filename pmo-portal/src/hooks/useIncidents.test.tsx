import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// The hooks consume the repository seam (ADR-0017), not the DAL directly.
const { incident, auth } = vi.hoisted(() => ({
  auth: { id: 'u1', org_id: 'org-1', role: 'Admin' },
  incident: {
    list: vi.fn(),
    listForSearch: vi.fn(),
    listPage: vi.fn(),
    count: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    transition: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { incident } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: auth, role: auth.role }),
}));

import { useOpenIncidentCount, useIncidents, useIncidentsPage, useIncident, useIncidentMutations } from './useIncidents';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

const freshClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

const seed = [
  {
    id: 'i1',
    org_id: 'org-1',
    incident_date: '2026-03-15',
    type: 'Near Miss',
    severity: 'Low',
    location: 'Site B',
    description: 'Trip hazard',
    status: 'Open',
    reported_by: 'u1',
    created_at: '2026-03-15T00:00:00Z',
  },
];

beforeEach(() => {
  incident.list.mockResolvedValue(seed);
  incident.listPage.mockResolvedValue({ rows: seed, total: 9 });
  incident.count.mockResolvedValue(30);
  incident.create.mockResolvedValue({ ...seed[0], id: 'i2', type: 'Spill' });
  incident.update.mockResolvedValue(undefined);
  incident.transition.mockResolvedValue(undefined);
  incident.delete.mockResolvedValue(undefined);
});

describe('useIncidentsPage (#1991)', () => {
  it('unfiltered: reads one page and uses its total as the denominator, no count request', async () => {
    const { result } = renderHook(() => useIncidentsPage({ page: 2, pageSize: 50 }), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    expect(incident.listPage).toHaveBeenCalledWith({ page: 2, pageSize: 50 });
    expect(result.current.allTotal).toBe(9);
    expect(incident.count).not.toHaveBeenCalled();
  });

  it('filtered: forwards status + search and takes the denominator from the unfiltered count', async () => {
    const args = { page: 1, pageSize: 50, status: 'Open' as const, search: 'spill' };
    const { result } = renderHook(() => useIncidentsPage(args), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.allTotal).toBe(30));
    expect(incident.listPage).toHaveBeenCalledWith(args);
  });

  it('keys under [incidents, orgId] so a mutation invalidates the page', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useIncidentsPage({ page: 1, pageSize: 50 }), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    expect(client.getQueryCache().findAll({ queryKey: ['incidents', 'org-1'] }).length).toBe(2); // page + count
  });
});

describe('useIncidents', () => {
  it("AC-IN-001: keys by ['incidents', orgId] and returns incident rows", async () => {
    const { result } = renderHook(() => useIncidents(), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].type).toBe('Near Miss');
    expect(incident.list).toHaveBeenCalledWith(undefined);
  });

  it('AC-IN-001: passes a status filter through to the repository', async () => {
    const { result } = renderHook(() => useIncidents('Investigating'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(incident.list).toHaveBeenCalledWith({ status: 'Investigating' });
  });
});

describe('useIncidents narrow search read', () => {
  it('reads the id and type rows only, and never the whole register', async () => {
    incident.listForSearch.mockResolvedValue([{ id: 'i1', type: 'Near Miss' }]);
    const { result } = renderHook(() => useIncidents(undefined, { narrow: 'search' }), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([{ id: 'i1', type: 'Near Miss' }]);
    expect(incident.listForSearch).toHaveBeenCalledTimes(1);
    expect(incident.list).not.toHaveBeenCalled();
  });
  it('keeps the full list whole when the palette has already read the short one', async () => {
    incident.listForSearch.mockResolvedValue([{ id: 'i1', type: 'Near Miss' }]);
    incident.list.mockResolvedValue(seed);
    const client = freshClient();
    const short = renderHook(() => useIncidents(undefined, { narrow: 'search' }), { wrapper: wrap(client) });
    await waitFor(() => expect(short.result.current.isSuccess).toBe(true));
    const full = renderHook(() => useIncidents(), { wrapper: wrap(client) });
    await waitFor(() => expect(full.result.current.data).toEqual(seed));
  });
});

describe('useIncident', () => {
  beforeEach(() => {
    incident.get.mockResolvedValue(seed[0]);
  });

  it("AC-IN-002: keys by ['incident', orgId, id] and returns the single record", async () => {
    const { result } = renderHook(() => useIncident('i1'), { wrapper: wrap(freshClient()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.type).toBe('Near Miss');
    expect(incident.get).toHaveBeenCalledWith('i1');
  });

  it('AC-IN-002: stays disabled (never fetches) when no id is supplied', () => {
    incident.get.mockClear();
    const { result } = renderHook(() => useIncident(undefined), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(incident.get).not.toHaveBeenCalled();
  });
});

describe('useIncidentMutations', () => {
  it('AC-IN-003: create invokes the repository and invalidates the incidents query', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIncidentMutations(), { wrapper: wrap(client) });
    const input = { incident_date: '2026-06-08', type: 'Spill', severity: 'High' as const };
    await act(async () => {
      await result.current.create.mutateAsync(input);
    });
    expect(incident.create).toHaveBeenCalledWith(input);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['incidents'] });
  });

  it('#3249 a write refreshes the work order record read, so its Issues-tab badge stops counting a closed issue', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useIncidentMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.transition.mutateAsync({ id: 'i1', status: 'Closed' });
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['work-order', 'org-1'] });
  });

  it('AC-IN-004: update invokes the repository with id + input', async () => {
    const { result } = renderHook(() => useIncidentMutations(), { wrapper: wrap(freshClient()) });
    const input = { incident_date: '2026-06-08', type: 'Spill', severity: 'High' as const };
    await act(async () => {
      await result.current.update.mutateAsync({ id: 'i1', input });
    });
    expect(incident.update).toHaveBeenCalledWith('i1', input);
  });

  it('AC-IN-004: transition invokes the repository with id + target status', async () => {
    const { result } = renderHook(() => useIncidentMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.transition.mutateAsync({ id: 'i1', status: 'Investigating' });
    });
    expect(incident.transition).toHaveBeenCalledWith('i1', 'Investigating');
  });

  it('AC-IN-005: remove invokes the repository with the id', async () => {
    const { result } = renderHook(() => useIncidentMutations(), { wrapper: wrap(freshClient()) });
    await act(async () => {
      await result.current.remove.mutateAsync('i1');
    });
    expect(incident.delete).toHaveBeenCalledWith('i1');
  });

  it('a hung repository call rejects with a timeout instead of hanging forever (UI-freeze hardening)', async () => {
    vi.useFakeTimers();
    try {
      incident.delete.mockReturnValue(new Promise(() => {})); // never resolves
      const { result } = renderHook(() => useIncidentMutations(), { wrapper: wrap(freshClient()) });

      let caught: unknown;
      const pending = act(async () => {
        try {
          await result.current.remove.mutateAsync('i1');
        } catch (err) {
          caught = err;
        }
      });

      await vi.advanceTimersByTimeAsync(15_000);
      await pending;

      expect(caught).toMatchObject({ name: 'AppError', code: 'REQUEST_TIMEOUT' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('open incident count', () => {
  it.each(['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer'])('reads the existing scope for %s', async (role) => {
    auth.role = role;
    const client = freshClient();
    const { result } = renderHook(() => useOpenIncidentCount(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.data).toBe(30));
    expect(incident.count).toHaveBeenCalledWith({ open: true });
    expect(client.getQueryData(['incidents', 'org-1', 'open-count', 'u1'])).toBe(30);
  });
  it('does not read when disabled', () => {
    incident.count.mockClear();
    renderHook(() => useOpenIncidentCount(false), { wrapper: wrap(freshClient()) });
    expect(incident.count).not.toHaveBeenCalled();
  });
});
