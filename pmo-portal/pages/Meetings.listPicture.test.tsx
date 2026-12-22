import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BahasaProvider } from '@/test/bahasa';
import { render, screen, act } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const withQuery = (ui: React.ReactElement) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

// ── Repository-seam-backed hooks are mocked; the page is the unit under test. ──
const { listState, mutations, useMeetingsSpy, projectsState, trackFilterApplied } = vi.hoisted(() => ({
  /** The picker read's rows, in whatever order the reader returns them (C18 order is the page's). */
  projectsState: {
    data: [] as Array<{ id: string; name: string; short_name?: string | null }> | undefined,
    isPending: false, isError: false, isFetching: false, isFetched: false, refetch: vi.fn(),
  },
  listState: {
    data: [] as unknown[],
    isPending: false,
    isError: false,
    isPlaceholderData: false,
    filteredRows: [] as unknown[],
    unfilteredTotal: undefined as number | undefined,
    total: 2 as number | undefined,
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    /** The loaded pages are incomplete (one search leg failed) — their row set is a subset. */
    isPartial: false,
    fetchNextPage: vi.fn(),
    /** When true, the UNFILTERED query answers with react-query's kept-previous `[]` placeholder
     *  (a refetch still in flight after Clear filters). */
    unfilteredPlaceholder: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    restore: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    addAttendee: { mutateAsync: vi.fn(), isPending: false },
    removeAttendee: { mutateAsync: vi.fn(), isPending: false },
    addGrant: { mutateAsync: vi.fn(), isPending: false },
    revokeGrant: { mutateAsync: vi.fn(), isPending: false },
    createActionItem: { mutateAsync: vi.fn(), isPending: false },
  },
  useMeetingsSpy: vi.fn(),
  trackFilterApplied: vi.fn(),
}));

vi.mock('@/src/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/analytics')>()),
  trackFilterApplied,
}));

vi.mock('@/src/components/meetings/MinutesEditor', async () => {
  const React = await import('react');
  const EditorStub = ({ onReady, onChange }: { onReady: (blocks: never[]) => void; onChange: (blocks: never[]) => void }) => {
    React.useEffect(() => onReady([]), [onReady]);
    return <button type="button" onClick={() => onChange([])}>Minutes editor</button>;
  };
  return { default: EditorStub };
});

vi.mock('@/src/hooks/useMeetings', () => ({
  useMeetingsPages: (params: { projectId?: string; search?: string; includeArchived?: boolean } = {}) => {
    useMeetingsSpy(params);
    // list-working-set-return (#683): Meetings' search/project narrowing is a SERVER query
    // (DD-MTG-5) — simulate that here so an AC-LRC-012 zero-match/clear-filters case is
    // observable through the page, not just as a spy call.
    const narrowed = Boolean(params.projectId || params.search);
    if (!narrowed && listState.unfilteredPlaceholder) {
      return { ...listState, data: { pages: [{ rows: [] }] }, isPlaceholderData: true };
    }
    const visibleRows = params.includeArchived
      ? listState.data
      : listState.data.filter((row) => !(row as { archived_at?: string | null }).archived_at);
    return { ...listState, total: narrowed ? listState.total : listState.unfilteredTotal ?? listState.total, data: { pages: [{ rows: narrowed ? listState.filteredRows : visibleRows }] } };
  },
  useMeetingMutations: () => mutations,
}));

vi.mock('@/src/hooks/useOrgProfilesLoader', async () => {
  const { repositories } = await import('@/src/lib/repositories');
  return { useOrgProfilesLoader: () => () => repositories.profile.listOrgProfiles() };
});
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => projectsState,
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }),
}));

// list-working-set-return (#683): the page writes real router navigation for its `project`/`q`
// URL state and for record-open return context, so `react-router` stays UNMOCKED — a LocationProbe
// sibling (below) reads the real `useLocation()` to assert the resulting URL/state.

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import Meetings from './Meetings';
import MeetingCreate from './MeetingCreate';

// The toast library's store replays still-active toasts into the next provider — clear them.
afterEach(() => {
  act(() => { sonnerToast.dismiss(); });
});


const seed = [
  {
    id: 'm1',
    title: 'Kickoff with Acme',
    occurred_at: '2026-08-20T09:00:00Z',
    location: 'Site office',
    project_id: '33333333-3333-4333-8333-333333333333',
    project: { id: '33333333-3333-4333-8333-333333333333', name: 'Harbour Upgrade', project_manager_id: null, pm: null },
    created_by_id: 'u1',
    archived_at: null,
    is_template: false,
    notes: [],
  },
  {
    id: 'm2',
    title: 'Supplier dispute call',
    occurred_at: '2026-08-22T13:00:00Z',
    location: null,
    project_id: null,
    project: null,
    created_by_id: 'u9',
    archived_at: null,
    is_template: false,
    notes: [],
  },
];

const archivedSeed = {
  id: 'm-archived',
  title: 'Archived planning session',
  occurred_at: '2026-08-19T09:00:00Z',
  location: null,
  project_id: null,
  project: null,
  created_by_id: 'u1',
  archived_at: '2026-08-21T09:00:00Z',
  is_template: false,
};

// list-working-set-return (#683): reads the REAL router location so tests can assert the URL
// (filter/search round-trip) and the record-open return-context `location.state`.
const RouteContent: React.FC = () => {
  const location = useLocation();
  return location.pathname === '/meetings/new' ? <MeetingCreate /> : <Meetings />;
};

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return (
    <div
      data-testid="location-probe"
      data-pathname={location.pathname}
      data-search={location.search}
    >
      {JSON.stringify(location.state ?? null)}
    </div>
  );
};

const renderPage = (role: Role = 'Admin', initialPath = '/meetings') => {
  realRole = role;
  return render(withQuery(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <LocationProbe />
        <RouteContent />
      </MemoryRouter>
    </ToastProvider>,
  ));
};


const reset = () => {
  vi.clearAllMocks();
  projectsState.data = [{ id: '33333333-3333-4333-8333-333333333333', name: 'Harbour Upgrade' }];
  listState.data = seed;
  listState.filteredRows = [];
  listState.total = 2;
  listState.unfilteredTotal = 2;
  listState.unfilteredPlaceholder = false;
};

describe('Meetings list picture', () => {
  beforeEach(reset);

  it('opens on the All view, which carries the count of every meeting', async () => {
    renderPage();
    expect(await screen.findByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^All meetings\s*2$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 meetings$/);
  });

  it('says no meetings yet and offers New meeting to a role that may create', async () => {
    listState.data = []; listState.total = 0; listState.unfilteredTotal = 0;
    renderPage();
    expect(await screen.findByText('No meetings yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New meeting' })).toBeInTheDocument();
  });

  it('names the filters when none match and clears them in one step', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(await screen.findByText('No meetings match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(await screen.findByText('Kickoff with Acme')).toBeInTheDocument();
  });

  it('reads the no-match line in Indonesian', async () => {
    realRole = 'Admin';
    render(withQuery(<BahasaProvider namespaces={['ui', 'meetings']}><ToastProvider>
      <MemoryRouter initialEntries={['/meetings?project=33333333-3333-4333-8333-333333333333']}><Meetings /></MemoryRouter>
    </ToastProvider></BahasaProvider>));
    expect(await screen.findByText('Tidak ada rapat yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
