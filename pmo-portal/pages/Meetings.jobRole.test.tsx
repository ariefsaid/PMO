import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';

/**
 * #3284 role-job: a Project Manager's own job on /meetings — find a meeting's minutes, narrow by project, and
 * take the list away as a spreadsheet. Every role may read the meetings it attends (RLS) and create one, so the
 * job here is finding and exporting, not a write.
 */
const h = vi.hoisted(() => ({
  realRole: 'Project Manager',
  rows: [] as unknown[],
  total: 0 as number | undefined,
  calls: [] as Array<Record<string, unknown>>,
  exportXlsx: vi.fn(),
  projects: [{ id: 'p1', name: 'Harbour Upgrade', short_name: null }] as unknown[],
  mutations: {
    archive: { mutateAsync: vi.fn(), isPending: false },
    restore: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  },
}));
vi.mock('@/src/hooks/useMeetings', () => ({
  useMeetingsPages: (params: Record<string, unknown> = {}) => {
    h.calls.push(params);
    const narrowed = Boolean(params.projectId || params.search);
    const rows = params.includeArchived ? h.rows : h.rows.filter((row) => !(row as { archived_at?: string | null }).archived_at);
    return {
      data: { pages: [{ rows: narrowed ? [] : rows }] },
      total: h.total,
      isPartial: false,
      isPending: false,
      isError: false,
      isPlaceholderData: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    };
  },
  useMeetingMutations: () => h.mutations,
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => ({ data: h.projects, isPending: false }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: 'project_manager' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('@/src/hooks/useOrgProfilesLoader', async () => {
  const { repositories } = await import('@/src/lib/repositories');
  return { useOrgProfilesLoader: () => () => repositories.profile.listOrgProfiles() };
});
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import { removeBuilderFilter } from './__tests__/projectFilterBuilder.helpers';
import Meetings from './Meetings';

const meeting = (id: string, title: string, archived_at: string | null = null) => ({
  id, title, occurred_at: '2026-08-20T09:00:00Z', location: 'Site office', project_id: 'p1',
  project: { id: 'p1', name: 'Harbour Upgrade', short_name: null }, created_by_id: 'u1', archived_at,
});

const renderPage = (url = '/meetings') => render(
  <QueryClientTestProvider><MemoryRouter initialEntries={[url]}><ToastProvider><Meetings /></ToastProvider></MemoryRouter></QueryClientTestProvider>,
);

beforeEach(() => {
  h.realRole = 'Project Manager';
  h.rows = [];
  h.total = 0;
  h.calls.length = 0;
  h.exportXlsx.mockClear();
});

describe('#3284 the Project Manager finds, filters and exports on /meetings', () => {
  it('finds the meetings whose minutes are the record, with New meeting offered', () => {
    h.rows = [meeting('m1', 'Kickoff with Acme'), meeting('m2', 'Supplier dispute call')];
    h.total = 2;
    renderPage();
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.getByText('Supplier dispute call')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New meeting' })).toBeInTheDocument();
  });

  it('narrows the list by project, and the read follows the choice', async () => {
    h.rows = [meeting('m1', 'Kickoff with Acme'), meeting('m2', 'Supplier dispute call')];
    h.total = 2;
    // The project chip is the block's URL-backed field: the choice rides ?project= and its Clear
    // all removes it (the popover pick itself is the e2e layer's surface).
    renderPage('/meetings?project=p1');
    await waitFor(() => expect(h.calls.some((call) => call.projectId === 'p1')).toBe(true));
    await removeBuilderFilter(userEvent.setup(), 'Filter by project');
    await waitFor(() => expect(h.calls.at(-1)).not.toMatchObject({ projectId: 'p1' }));
  });

  it('exports the meetings on screen as a spreadsheet, carrying the columns the list shows', async () => {
    h.rows = [meeting('m1', 'Kickoff with Acme')];
    h.total = 1;
    renderPage();
    // One Export & import menu in the header; the loaded-rows Export lives inside it.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Export$/ }));
    expect(h.exportXlsx).toHaveBeenCalledTimes(1);
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0] as [unknown[], Array<{ key: string; exportValue?: (r: unknown) => unknown }>, string];
    expect(rows).toHaveLength(1);
    expect(entity).toBe('Meetings');
    expect(columns.map((c) => c.key)).toEqual(['title', 'occurred_at', 'project', 'location']);
    expect(columns[0].exportValue?.(meeting('m1', 'Kickoff with Acme'))).toBe('Kickoff with Acme');
  });
});
