import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { fireEvent, render, screen, within, waitFor, act } from '@testing-library/react';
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
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AppError } from '@/src/lib/appError';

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

import { addBuilderFilter, removeBuilderFilter } from './__tests__/projectFilterBuilder.helpers';
import Meetings from './Meetings';
import MeetingCreate from './MeetingCreate';
import { projectDisplayName, sortProjectOptions } from '@/src/lib/projectDisplayName';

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

/** The shell's scroll container, sized so a restore has a real range to land in (jsdom has no layout). */
const sizeMainScroll = (): HTMLElement => {
  const main = document.querySelector<HTMLElement>('.main-scroll')!;
  Object.defineProperties(main, {
    scrollHeight: { configurable: true, value: 2000 },
    clientHeight: { configurable: true, value: 400 },
  });
  return main;
};

/** The project chip is the block's URL-backed field: its value rides ?project=, its Clear all removes it. */
const projectChip = () => screen.getByTestId('meetings-filter-chips');
const clearProjectChip = async () => {
  await removeBuilderFilter(userEvent.setup(), 'Filter by project');
};

beforeEach(() => {
  listState.filteredRows = [];
  listState.unfilteredTotal = undefined;
  listState.data = seed;
  Object.assign(projectsState, { isPending: false, isError: false, isFetching: false, isFetched: false });
  projectsState.refetch.mockClear();
  projectsState.data = [{ id: '33333333-3333-4333-8333-333333333333', name: 'Harbour Upgrade', short_name: 'North Terminal' }];
  listState.isPending = false;
  listState.isError = false;
  listState.isPlaceholderData = false;
  listState.total = 2;
  listState.hasNextPage = false;
  listState.isFetchingNextPage = false;
  listState.isFetchNextPageError = false;
  listState.isPartial = false;
  listState.fetchNextPage.mockClear();
  listState.unfilteredPlaceholder = false;
  listState.refetch.mockClear();
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
  mutations.create.mutateAsync.mockResolvedValue({ id: 'm-new' });
  useMeetingsSpy.mockClear();
  trackFilterApplied.mockClear();
  realRole = 'Admin';
});

describe('Meetings index — list (FR-MTG-028/029)', () => {
  it('filters meetings, pages forward and back, and opens a meeting', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ ...seed[0], id: `m${i}`, title: `Journey meeting ${String(i).padStart(2, '0')}` }));
    listState.data = rows;
    listState.filteredRows = rows;
    listState.total = rows.length;
    renderPage('Project Manager');
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Search meetings' }), 'Journey meeting');
    await waitFor(() => expect(useMeetingsSpy).toHaveBeenCalledWith(expect.objectContaining({ search: 'Journey meeting' })));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('link', { name: 'Open Journey meeting 50' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('link', { name: 'Open Journey meeting 00' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-pathname', '/meetings/m0');
  });
  it('does not show a count for an unresolved empty placeholder, then shows it when the read answers', () => {
    listState.unfilteredPlaceholder = true;
    const view = renderPage();
    expect(screen.queryByText(/^Showing\b/)).not.toBeInTheDocument();

    listState.unfilteredPlaceholder = false;
    listState.isPlaceholderData = false;
    listState.data = seed;
    view.rerender(
      <ToastProvider>
        <MemoryRouter initialEntries={['/meetings']}>
          <LocationProbe />
          <RouteContent />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getByText('Showing 1 to 2 of 2')).toBeInTheDocument();
  });

  it('keeps the search, filter and matching count together in the toolbar', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    const toolbar = screen.getByTestId('meetings-toolbar-row');
    expect(within(toolbar).getByTestId('list-page-count')).toHaveTextContent('2 meetings');
    expect(within(toolbar).getByRole('searchbox', { name: 'Search meetings' })).toBeInTheDocument();
    expect(within(toolbar).getByTestId('meetings-filter-chips')).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: /filter by project filter options/i })).toBeInTheDocument();
  });

  it('renders the seeded meetings with title, project, and location', () => {
    renderPage();
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.getByText('Supplier dispute call')).toBeInTheDocument();
    // 'Harbour Upgrade' also appears as a project-filter option — scope to the row.
    const row = screen.getByText('Kickoff with Acme').closest('tr')!;
    expect(within(row).getByText('Harbour Upgrade')).toBeInTheDocument();
    expect(within(row).getByText('Site office')).toBeInTheDocument();
  });

  it('C8 meetings.ts:84,168,196 labels a capped list as partial and offers Load more', async () => {
    listState.data = Array.from({ length: 200 }, (_, i) => ({ ...(seed[0] as object), id: `m${i}`, title: `Meeting ${i}` }));
    listState.hasNextPage = true;
    listState.total = 250;
    renderPage();
    expect(screen.getAllByText('Showing 1 to 50 of 250')).toHaveLength(1);
    expect(screen.queryByText('200 loaded, more available')).toBeNull();
    for (let page = 1; page <= 4; page += 1) {
      await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    }
    expect(listState.fetchNextPage).toHaveBeenCalledOnce();
  });

  it('C8b F5 an incomplete page is counted as loaded rows, never as the exact total', () => {
    listState.data = Array.from({ length: 25 }, (_, i) => ({ ...(seed[0] as object), id: `m${i}`, title: `Meeting ${i}` }));
    listState.hasNextPage = true;
    listState.total = 250;
    listState.isPartial = true;
    renderPage();
    expect(screen.queryByText(/25 of 250 meetings/)).toBeNull();
    expect(screen.getByText('Showing 1 to 25 of 25 loaded')).toBeInTheDocument();
    expect(screen.getByText('More entries are available')).toBeInTheDocument();
  });

  // C8 residual: the full-text leg of a search failed, so the rows are a subset of the matches.
  // c8b dropped the exact total for that case; on the LAST page there is no continuation footer
  // at all, so the page itself has to say the result may be incomplete.
  it('C8 residual: an incomplete last page says some matches may be missing', () => {
    listState.data = Array.from({ length: 25 }, (_, i) => ({ ...(seed[0] as object), id: `m${i}`, title: `Meeting ${i}` }));
    listState.hasNextPage = false;
    listState.total = undefined;
    listState.isPartial = true;
    renderPage();
    expect(screen.getByText('Some matches may be missing. Search again to retry.')).toBeInTheDocument();
  });

  it('C8 residual: a complete page never claims matches are missing', () => {
    renderPage();
    expect(screen.queryByText(/may be missing/i)).toBeNull();
  });

  it('keeps the previous meetings visible without claiming the new count or range', () => {
    listState.isPlaceholderData = true;
    renderPage();
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.getByText('Updating results…')).toBeInTheDocument();
    expect(screen.queryByText(/^Showing /)).toBeNull();
    expect(screen.getByLabelText(/Search meetings/i)).toBeEnabled();
  });

  it('C8b F4 does not claim a count while the rows on screen are the previous query’s placeholder', () => {
    listState.isPlaceholderData = true;
    listState.total = 250;
    renderPage();
    expect(screen.queryByText(/\d+ of 250 meetings/)).toBeNull();
  });

  it('AC-002 #1325: the project column leads with the short name and titles the contractual one', () => {
    const original = listState.data;
    listState.data = [{ ...(seed[0] as object), project: { id: '33333333-3333-4333-8333-333333333333', name: 'Harbour Upgrade', short_name: 'Harbour', project_manager_id: null, pm: null } }];
    renderPage();
    const row = screen.getByText('Kickoff with Acme').closest('tr')!;
    expect(within(row).getByTitle('Harbour Upgrade')).toHaveTextContent('Harbour');
    listState.data = original;
  });

  it('a row activates into the /meetings/:id detail route', async () => {
    renderPage();
    await userEvent.click(screen.getByText('Kickoff with Acme'));
    expect(screen.getByTestId('location-probe').dataset.pathname).toBe('/meetings/m1');
  });

  it('C18 the project chip options are ordered by the name a person reads, not the UUID order of the picker read', () => {
    // The chip builder receives the page's sorted options; the order is pinned at the builder seam
    // (the popover itself is the e2e layer's surface).
    const sorted = sortProjectOptions([
      { id: '90000000-0000-4000-8000-000000000001', name: 'Zulu Refinery Upgrade', short_name: null },
      { id: '10000000-0000-4000-8000-000000000002', name: 'Legal Title', short_name: 'Arun Terminal' },
    ] as never[]).map((project) => projectDisplayName(project));
    expect(sorted).toEqual(['Arun Terminal', 'Zulu Refinery Upgrade']);
  });

  it('keeps all ten intermediate search terms out of the server query', async () => {
    renderPage();
    const input = screen.getByLabelText(/Search meetings/i);
    for (let i = 1; i <= 10; i++) {
      fireEvent.change(input, { target: { value: 'abcdefghij'.slice(0, i) } });
      expect(useMeetingsSpy.mock.calls.every(([params]) => !params.search)).toBe(true);
    }
    expect(input).toHaveValue('abcdefghij');
    await waitFor(() => expect(useMeetingsSpy).toHaveBeenCalledWith(expect.objectContaining({ search: 'abcdefghij' })));
  });

  it('the search box drives the SERVER query (DD-MTG-5 — notes are the find mechanism)', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Search meetings/i), 'pipeline');
    await waitFor(() => expect(useMeetingsSpy).toHaveBeenNthCalledWith(useMeetingsSpy.mock.calls.length - 1,
      expect.objectContaining({ search: 'pipeline' }),
    ));
  });
});

describe('Meetings — create affordance (OD-MTG-1: EVERY role, Engineer included)', () => {
  it.each(['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer'] as Role[])(
    '%s sees the New meeting button',
    (role) => {
      renderPage(role);
      expect(screen.getByRole('button', { name: /New meeting/ })).toBeInTheDocument();
    },
  );
});

describe('Meetings — row menu gating', () => {
  it('Admin gets Archive + Delete in the row menu', async () => {
    renderPage('Admin');
    const row = screen.getByText('Supplier dispute call').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it('AC-MTG-029: an Engineer author may archive own row but not a non-authored row', async () => {
    renderPage('Engineer');
    const ownRow = screen.getByText('Kickoff with Acme').closest('tr')!;
    await userEvent.click(within(ownRow).getByRole('button', { name: 'Row actions' }));
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();

    const nonAuthoredRow = screen.getByText('Supplier dispute call').closest('tr')!;
    await userEvent.click(within(nonAuthoredRow).getByRole('button', { name: 'Row actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('hides archived meetings by default', () => {
    listState.data = [...seed, archivedSeed];
    renderPage('Engineer');
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.queryByText('Archived planning session')).not.toBeInTheDocument();
  });

  it('Show archived is a pill, URL-backed, includes live rows, and an author can restore into the active list', async () => {
    listState.data = [...seed, archivedSeed];
    renderPage('Engineer');
    // The archived dataset switch rides the block's view strip (aria-pressed toggle).
    const archivedPill = screen.getByRole('button', { name: 'Archived' });
    expect(archivedPill).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(archivedPill);

    expect(useMeetingsSpy).toHaveBeenNthCalledWith(useMeetingsSpy.mock.calls.length - 1, expect.objectContaining({ includeArchived: true }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?archived=1');
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
    const title = screen.getAllByText('Archived planning session').find((element) => element.closest('tr'))!;
    const row = title.closest('tr')!;
    expect(within(row).getByText('Archived')).toBeInTheDocument();
    expect(within(row).getByText('Archived planning session')).toHaveClass('text-muted-foreground');
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Restore' }));

    await waitFor(() => expect(mutations.restore.mutateAsync).toHaveBeenCalledWith('m-archived'));
    listState.data = listState.data.map((item) => {
      const row = item as { id: string; archived_at?: string | null };
      return row.id === archivedSeed.id ? { ...row, archived_at: null } : item;
    });
    await userEvent.click(screen.getByRole('button', { name: 'Archived' }));
    const restoredTitle = (await screen.findAllByText('Archived planning session')).find((element) => element.closest('tr'))!;
    expect(restoredTitle).toBeInTheDocument();
    expect(within(restoredTitle.closest('tr')!).queryByText('Archived')).not.toBeInTheDocument();
  });

  it('does not offer restore for an archived meeting owned by someone else', async () => {
    listState.data = [{ ...archivedSeed, created_by_id: 'u9' }];
    renderPage('Engineer');
    await userEvent.click(screen.getByRole('button', { name: 'Archived' }));
    const row = screen.getByText('Archived planning session').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Restore' })).not.toBeInTheDocument();
  });

  it('C13 Meetings.tsx:179-193 says why a row cannot be archived instead of silently omitting it', async () => {
    renderPage('Engineer');
    const row = screen.getByText('Supplier dispute call').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    // The known rule (author or Admin) is rendered, so the missing action is explainable from the list.
    expect(screen.getByRole('menuitem', { name: /author or Admin/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument();
  });
});

describe('Meetings — states', () => {
  it('empty state renders with the create affordance', () => {
    listState.data = [];
    renderPage();
    expect(screen.getByText('No meetings yet')).toBeInTheDocument();
    expect(screen.getByText('Rows per page')).toBeInTheDocument();
  });

  it('keeps loaded meetings on a later-page failure and retries only the missing page', async () => {
    Object.assign(listState, { isError: true, isFetchNextPageError: true, hasNextPage: true, total: 8 });
    renderPage('Admin', '/meetings?page=2');
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.getByText('More meetings could not be loaded.')).toBeInTheDocument();
    expect(listState.fetchNextPage).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(listState.fetchNextPage).toHaveBeenCalledOnce();
    expect(listState.refetch).not.toHaveBeenCalled();
  });

  it('error state renders with retry', async () => {
    listState.isError = true;
    listState.data = [] as never;
    renderPage();
    expect(screen.getByText('Meetings could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Try again|Retry/i }));
    expect(listState.refetch).toHaveBeenCalled();
  });

  it('loading state renders the skeleton', () => {
    listState.isPending = true;
    renderPage();
    expect(screen.queryByText('Kickoff with Acme')).not.toBeInTheDocument();
  });
});

describe('AC-PLC-005: meeting occurrence follows the profile timezone', () => {
  // A day in the current year shows without its year, so the clock is pinned inside 2026.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-20T05:00:00Z') }); });
  afterEach(() => { vi.useRealTimers(); resetActiveLocale(); });

  it('shows the occurrence wall time and day in the viewer timezone', () => {
    listState.data = [{ ...seed[0], occurred_at: '2026-06-14T23:30:00Z' }];
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const { unmount } = renderPage();
    expect(screen.getByText(/14 Jun, 11:30\sPM/)).toBeInTheDocument();
    unmount();

    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
    renderPage();
    expect(screen.getByText(/15 Jun, 06:30\sAM/)).toBeInTheDocument();
  });
});

describe('AC-PLC-005/006 (#684): New-meeting "When" prefill and submit follow the PROFILE timezone, not the device zone', () => {
  const originalTz = process.env.TZ;
  const PINNED_NOW = new Date('2026-06-14T14:15:00Z'); // 21:15 Asia/Jakarta, 07:15 America/Los_Angeles

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(PINNED_NOW);
    // Simulate a device/browser zone that DIFFERS from the resolved profile timezone (#684's
    // reported scenario: profile Asia/Jakarta, browser America/Los_Angeles).
    process.env.TZ = 'America/Los_Angeles';
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalTz;
    resetActiveLocale();
  });

  it('prefills "When" with the current wall time in the profile timezone (not the device zone)', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /New meeting/ }));
    expect(screen.getByLabelText(/When/i)).toHaveValue('14 Jun 2026');
    expect(screen.getByLabelText(/^Time$/i)).toHaveValue('21:15');
  });

  it('submitting the unedited default keeps the same instant', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /New meeting/ }));
    await userEvent.type(screen.getByLabelText(/Title/), 'Standup');
    await userEvent.click(screen.getByRole('button', { name: /Save meeting/ }));
    await waitFor(() => expect(mutations.create.mutateAsync).toHaveBeenCalled());
    const [input] = mutations.create.mutateAsync.mock.calls[0];
    expect(input.occurred_at).toBe('2026-06-14T14:15:00.000Z');
  });

  it('clearing "When" blocks the create with a visible error (a meeting time is required)', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /New meeting/ }));
    await userEvent.type(screen.getByLabelText(/Title/i), 'Standup');
    const when = screen.getByLabelText(/When/i, { selector: 'input, select, textarea' }) as HTMLInputElement;
    when.focus();
    await userEvent.clear(when);
    await userEvent.click(screen.getByRole('button', { name: /Save meeting/ }));
    // The field error is shown inline.
    expect((await screen.findAllByText(/valid date and a local time that exists/i)).length).toBeGreaterThan(0);
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });
});

// list-working-set-return (#683, AC-LRC-008): `project`/`q` round-trip through the URL, and
// opening a row stamps a validated Meetings return context onto the navigation's router state.
// The existing deferred SERVER search + newest-first query are unchanged (see Meetings.tsx).
describe('Meetings index — list working set + return context (AC-LRC-008)', () => {
  it('AC-002 #1325: project filter offers the short name only (no contractual suffix) on the stable UUID', async () => {
    renderPage('Admin');
    await addBuilderFilter(userEvent.setup(), 'Filter by project', { value: 'North Terminal' });
    // Picking the short name writes its stable id to the address.
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toContain('project=33333333-3333-4333-8333-333333333333'));
  });

  it('AC-LRC-001: a direct URL with ?project= restores the selected filter and queries the server for it', () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(projectChip()).toHaveTextContent('North Terminal');
    expect(useMeetingsSpy).toHaveBeenNthCalledWith(useMeetingsSpy.mock.calls.length - 1,
      expect.objectContaining({ projectId: '33333333-3333-4333-8333-333333333333' }),
    );
  });

  it('keeps the count in the list footer while a project filter is active and the total is unavailable', () => {
    listState.total = undefined;
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(useMeetingsSpy).toHaveBeenNthCalledWith(useMeetingsSpy.mock.calls.length - 1,
      expect.objectContaining({ projectId: '33333333-3333-4333-8333-333333333333' }),
    );
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('0 meetings');
  });

  it('AC-LRC-001: the project chip reads its choice from ?project= and its Clear all writes the removal', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    // The chip agrees with the address: it names the chosen project.
    expect(projectChip()).toHaveTextContent('North Terminal');
    await clearProjectChip();
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
  });

  it('AC-LRC-008: opening a row stamps a validated Meetings return context onto the navigation state', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByText('Supplier dispute call'));
    await waitFor(() => {
      const probe = screen.getByTestId('location-probe');
      expect(probe.dataset.pathname).toBe('/meetings/m2');
      const state = JSON.parse(probe.textContent || 'null');
      expect(state.pmoListReturn).toMatchObject({ list: 'meetings', path: '/meetings' });
    });
  });

  // Supporting case; AC-LRC-012's owning proof is pages/__tests__/listWorkingSet.emptyStates.test.tsx.
  it('a zero-match server filter offers Clear filters, which restores the rows', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(await screen.findByText(/No meetings match/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Clear all filters/i }));
    expect(await screen.findByText('Kickoff with Acme')).toBeInTheDocument();
    expect(screen.getByText('Supplier dispute call')).toBeInTheDocument();
  });

  it('AC-LRC-001: a direct URL with ?q= fills the search box and sends that term to the SERVER query', () => {
    renderPage('Admin', '/meetings?q=pipeline');
    expect(screen.getByLabelText(/Search meetings/i)).toHaveValue('pipeline');
    expect(useMeetingsSpy).toHaveBeenNthCalledWith(useMeetingsSpy.mock.calls.length - 1, expect.objectContaining({ search: 'pipeline' }));
  });

  it('FR-LRC-007: after Clear filters, the kept-previous empty result reads as loading — never "No meetings yet"', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(await screen.findByText(/No meetings match/i)).toBeInTheDocument();
    // The unfiltered refetch is still in flight: react-query keeps the previous `[]` as placeholder.
    listState.unfilteredPlaceholder = true;
    await userEvent.click(screen.getByRole('button', { name: /Clear all filters/i }));
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
    expect(screen.queryByText('No meetings yet')).not.toBeInTheDocument();
    expect(screen.queryByText(/No meetings match/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    // The toolbar stays mounted through the refetch (the search box keeps its focus/text).
    expect(screen.getByLabelText(/Search meetings/i)).toBeInTheDocument();
  });

  it('the project chip and the search round-trip through the URL, and each control clears itself', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    await waitFor(() =>
      expect(screen.getByTestId('location-probe').dataset.search).toContain(
        'project=33333333-3333-4333-8333-333333333333',
      ),
    );
    await userEvent.type(screen.getByLabelText(/Search meetings/i), 'kickoff');
    await waitFor(() => {
      const search = screen.getByTestId('location-probe').dataset.search;
      expect(search).toContain('project=33333333-3333-4333-8333-333333333333');
      expect(search).toContain('q=kickoff');
    });
    // The block has no separate Clear-all bar: the chip's Clear all and the emptied search box
    // each clear themselves, and the address returns to the unfiltered list.
    await clearProjectChip();
    await userEvent.clear(screen.getByLabelText(/Search meetings/i));
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
  });

  it('shows one meeting without an unfinished second range when the wider total is unknown', () => {
    listState.filteredRows = [seed[0]];
    listState.total = undefined;
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(screen.getByTestId('list-page-count').textContent).toBe('1 meeting');
    expect(screen.getByText(/^Showing 1(?: to |–)1 of 1$/)).toBeVisible();
    expect(screen.queryByText('Showing 1 of …')).not.toBeInTheDocument();
  });

  it('keeps a known wider total alongside the filtered range', () => {
    listState.filteredRows = [seed[0]];
    listState.total = undefined;
    listState.unfilteredTotal = 12;
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(screen.getByText('1 of 12 meetings')).toBeVisible();
  });

  it('keeps the meeting and its known project on screen when the filter read fails and retries only that read', async () => {
    listState.filteredRows = [seed[0]];
    projectsState.data = undefined;
    projectsState.isError = true;
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(screen.getByText('Kickoff with Acme')).toBeVisible();
    expect(projectChip()).toHaveTextContent('Harbour Upgrade');
    expect(screen.getByText('The project filter could not be loaded.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(projectsState.refetch).toHaveBeenCalledTimes(1);
    expect(listState.refetch).not.toHaveBeenCalled();
    await clearProjectChip();
    expect(screen.getByTestId('location-probe').dataset.search).toBe('');
    expect(screen.queryByTestId('meetings-filter-chips')).not.toBeInTheDocument();
  });

  it('keeps an unresolved filter removable without claiming the project is gone or showing an id', async () => {
    projectsState.data = undefined;
    projectsState.isError = true;
    const id = '99999999-9999-4999-8999-999999999999';
    renderPage('Admin', `/meetings?project=${id}`);
    expect(projectChip()).toHaveTextContent('Name unavailable');
    expect(projectChip()).not.toHaveTextContent(id);
    await clearProjectChip();
    expect(screen.getByTestId('location-probe').dataset.search).toBe('');
  });

  it('waits before offering an empty picker and leaves search available', () => {
    projectsState.data = undefined;
    projectsState.isPending = true;
    renderPage();
    expect(screen.getByTestId('list-page-filter-pending')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText(/Search meetings/i)).toBeEnabled();
  });

  it('keeps retry mounted and prevents duplicate activation while project names reload', async () => {
    Object.assign(projectsState, { data: undefined, isPending: true, isFetching: true, isFetched: true });
    renderPage();
    const button = screen.getByRole('button', { name: /trying again/i });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button);
    expect(projectsState.refetch).not.toHaveBeenCalled();
  });

  it('AC-LRC-001: an unavailable ?project= stays the active, clearable choice (control agrees with the URL)', async () => {
    const GONE = '99999999-9999-4999-8999-999999999999';
    renderPage('Admin', `/meetings?project=${GONE}`);
    expect(projectChip()).toHaveTextContent('Unavailable project');
    expect(useMeetingsSpy).toHaveBeenNthCalledWith(useMeetingsSpy.mock.calls.length - 1, expect.objectContaining({ projectId: GONE }));
    expect(screen.getByText(/No meetings match/i)).toBeInTheDocument();

    await clearProjectChip();
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
    expect(projectChip().textContent).not.toContain('Unavailable project');
  });

  it('the chip Clear all appears exactly while the chip holds a value; the pill and search clear in place', async () => {
    renderPage('Admin', '/meetings?project=33333333-3333-4333-8333-333333333333');
    expect(within(projectChip()).getByRole('button', { name: /filter by project filter options/i })).toBeInTheDocument();
    await clearProjectChip();
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
    expect(within(screen.getByTestId('meetings-toolbar-row')).queryByRole('button', { name: /filter by project filter options/i })).not.toBeInTheDocument();

    // Search and the archived pill have no chip: they clear directly, with no Clear-all button.
    await userEvent.type(screen.getByLabelText(/Search meetings/i), 'pipeline');
    expect(within(screen.getByTestId('meetings-toolbar-row')).queryByRole('button', { name: /filter by project filter options/i })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/Search meetings/i));
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
    await userEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(screen.getByTestId('location-probe').dataset.search).toBe('?archived=1');
    await userEvent.click(screen.getByRole('button', { name: /^All meetings\s*\d*$/ }));
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
    expect(within(screen.getByTestId('meetings-toolbar-row')).queryByRole('button', { name: /filter by project filter options/i })).not.toBeInTheDocument();
  });

  it('AC-LRC-008: a meeting created from a filtered list opens with that list as its return context', async () => {
    mutations.create.mutateAsync.mockResolvedValue({ id: 'm-new' });
    renderPage('Admin', '/meetings?q=kickoff');
    await userEvent.click(screen.getByRole('button', { name: /New meeting/ }));
    await userEvent.type(screen.getByLabelText(/^Title/), 'Design review');
    await userEvent.click(screen.getByRole('button', { name: /Save meeting/i }));
    await waitFor(() => {
      const probe = screen.getByTestId('location-probe');
      expect(probe.dataset.pathname).toBe('/meetings/m-new');
      const state = JSON.parse(probe.textContent || 'null');
      expect(state.pmoListReturn).toMatchObject({ list: 'meetings', path: '/meetings?q=kickoff' });
    });
  });

  it('FR-LRC-005: a return restores the captured scroll position only once real (non-placeholder) rows are ready', async () => {
    listState.isPending = true;
    const entry = {
      pathname: '/meetings',
      search: '',
      state: { pmoListScrollRestore: { list: 'meetings', path: '/meetings', scrollTop: 300 } },
    };
    // A fresh element per render: re-rendering the SAME element would let React bail out.
    const tree = () => (
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <div className="main-scroll">
            <Meetings />
          </div>
        </MemoryRouter>
      </ToastProvider>
    );
    const { rerender } = render(tree());
    const main = sizeMainScroll();

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(main.scrollTop).toBe(0);

    // Rows on screen, but they are the previous query's placeholder — still not this list's content.
    listState.isPending = false;
    listState.isPlaceholderData = true;
    rerender(tree());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(main.scrollTop).toBe(0);

    listState.isPlaceholderData = false;
    rerender(tree());
    await waitFor(() => expect(main.scrollTop).toBe(300));
    expect(screen.getByText('Kickoff with Acme')).toBeInTheDocument();
  });
});

// Floor (all-screens/floor-tests/meetings.md items 7-9): the row MENU is a separate doorway from
// row activation, and the two destructive items run through their confirms with the row's id.
describe('Meetings — floor: row menu actions (floor-tests/meetings.md 7-9)', () => {
  it('floor 7: Row actions > Open opens that meeting record with the list-return context', async () => {
    renderPage('Admin');
    const row = screen.getByText('Kickoff with Acme').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Open' }));

    const probe = screen.getByTestId('location-probe');
    expect(probe.dataset.pathname).toBe('/meetings/m1');
    expect(JSON.parse(probe.textContent || 'null').pmoListReturn).toMatchObject({
      list: 'meetings',
      path: '/meetings',
    });
  });

  it('floor 8: Row actions > Archive asks first, then archives that row', async () => {
    renderPage('Admin');
    const row = screen.getByText('Kickoff with Acme').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));

    // Nothing is written before the confirm.
    expect(mutations.archive.mutateAsync).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: /Archive Kickoff with Acme\?/ });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive meeting' }));

    await waitFor(() => expect(mutations.archive.mutateAsync).toHaveBeenCalledWith('m1'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('floor 9: Row actions > Delete deletes that row, and a task reference stays visible', async () => {
    mutations.remove.mutateAsync.mockRejectedValue(new AppError('foreign key violation', '23503'));
    renderPage('Admin');
    const row = screen.getByText('Kickoff with Acme').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    // The delete confirm keeps the destructive tone, which renders role="alertdialog".
    const dialog = await screen.findByRole('alertdialog', { name: /Delete Kickoff with Acme\?/ });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete meeting' }));

    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalledWith('m1'));
    // A meeting whose minuted action items still exist cannot be deleted (23503): the refusal is
    // a visible, classified outcome naming Archive as the recovery — never a silent no-op.
    const refusal = await findToastAnnouncement('alert', /Still in use/i);
    expect(refusal).toHaveTextContent(/Archive it instead/i);
  });
});
