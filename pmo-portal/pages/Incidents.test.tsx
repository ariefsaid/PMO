import { getActiveOrgTimezone, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AppError } from '@/src/lib/appError';

// ── Repository-seam-backed hooks are mocked; the page is the unit under test. ──
const { listState, mutations, pageCalls, exportAll } = vi.hoisted(() => ({
  exportAll: vi.fn(),
  pageCalls: [] as Array<{ page: number; pageSize: number; status?: string; search?: string; projectId?: string; workOrderId?: string; overdue?: boolean }>,
  listState: {
    data: [] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  },
}));

// #1991: the status filter + search + paging run on the server; this stub plays the server so the
// page journeys assert the goal (the user sees the narrowed rows) and the args the page sends.
vi.mock('@/src/hooks/useIncidents', () => ({
  useIncidentsPage: (args: { page: number; pageSize: number; status?: string; search?: string; projectId?: string; workOrderId?: string; overdue?: boolean }) => {
    pageCalls.push(args);
    const all = listState.data;
    const q = args.search?.toLowerCase();
    const rows = all
      .filter((i) => !args.status || i.status === args.status)
      .filter((i) => !q || String(i.type).toLowerCase().includes(q) || String(i.location ?? '').toLowerCase().includes(q));
    return {
      list: {
        data: listState.isError ? undefined : { rows: rows.slice((args.page - 1) * args.pageSize, args.page * args.pageSize), total: rows.length },
        isPending: listState.isPending,
        isError: listState.isError,
        refetch: listState.refetch,
      },
      allTotal: all.length,
    };
  },
  useIncidentsExportAll: () => ({ mutateAsync: exportAll, isPending: false }),
  useIncidentMutations: () => mutations,
  useAssigneeOptions: () => ({ data: [] }),
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: vi.fn(), isPending: false }, makeTask: { mutateAsync: vi.fn(), isPending: false } }),
  useIncidentFiles: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useIncidentTypes', () => ({
  useIncidentTypes: () => ({ data: [{ id: 't1', label: 'Near Miss', archived_at: null }, { id: 't2', label: 'Spill', archived_at: null }] }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: () => ({ data: [{ id: 'wo-1', wo_number: 'SPK-1', title: 'Electrical fit-out' }] }),
}));


// The shared IncidentFormModal now reads the project FK options for its optional project link.
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [] }),
}));

// usePermission reads the REAL JWT role from the impersonation context.
let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
import Incidents from './Incidents';
import { IncidentsList } from './incidents/IncidentsList';
import { formatDayYear } from '@/src/lib/format';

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
  {
    id: 'i2',
    org_id: 'org-1',
    incident_date: '2026-04-02',
    type: 'Equipment Damage',
    severity: 'Medium',
    location: 'HQ',
    description: 'Forklift impact',
    status: 'Investigating',
    reported_by: 'u2',
    created_at: '2026-04-02T00:00:00Z',
  },
  {
    id: 'i3',
    org_id: 'org-1',
    incident_date: '2026-04-10',
    type: 'Spill',
    severity: 'Critical',
    location: 'Yard',
    description: 'Chemical spill',
    status: 'Closed',
    reported_by: 'u3',
    created_at: '2026-04-10T00:00:00Z',
  },
];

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

const renderPage = (role: Role = 'Admin', initialPath = '/incidents') => {
  realRole = role;
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <LocationProbe />
        <Incidents />
      </MemoryRouter>
    </ToastProvider>,
  );
};

beforeEach(() => {
  listState.data = seed;
  listState.isPending = false;
  listState.isError = false;
  listState.refetch.mockClear();
  pageCalls.length = 0;
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
  realRole = 'Admin';
});

describe('Incidents index — shared ListPage shell (CW-5)', () => {
  it('filters incidents, pages forward and back, and opens an incident', async () => {
    listState.data = Array.from({ length: 51 }, (_, i) => ({ ...seed[0], id: `i${i}`, type: `Journey ${String(i).padStart(2, '0')}` }));
    renderPage('Project Manager');
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Search incidents' }), 'Journey');
    await waitFor(() => expect(pageCalls.at(-1)?.search).toBe('Journey'));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('link', { name: /open journey 50/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('link', { name: /open journey 00/i }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-pathname', '/incidents/i0');
  });
  it('shows the matching and total counts beside the incident search', async () => {
    renderPage();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search incidents' }), 'Spill');
    await waitFor(() => expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 of 3'));
    expect(screen.getByRole('link', { name: /open spill/i })).toHaveAttribute('href', '/incidents/i3');
  });
  it('renders on the shared ListPage shell: header + canonical toolbar', () => {
    renderPage();
    expect(screen.getByTestId('list-page-header')).toBeInTheDocument();
    expect(screen.getByTestId('list-page-toolbar')).toBeInTheDocument();
    expect(within(screen.getByTestId('list-page-header')).getByRole('heading', { name: 'Incidents' })).toBeInTheDocument();
  });
});

describe('Project Issues list (AC-3283)', () => {
  it('AC-3283: scopes incidents to the project and groups them by SPK', async () => {
    listState.data = [{ ...seed[0], project_id: 'p1', work_order_id: 'wo-1' }];
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/projects/p1/issues']}>
          <IncidentsList scope={{ projectId: 'p1' }} embedded />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(pageCalls.at(-1)?.projectId).toBe('p1');
    expect(within(screen.getByTestId('list-page-header')).getByRole('heading', { name: 'Project incidents' })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'workOrder');

    const spkGroup = screen.getByRole('button', { name: /SPK-1/ });
    expect(spkGroup.closest('tr')?.nextElementSibling).toHaveTextContent('Near Miss');
    expect(screen.getByRole('link', { name: /open near miss/i })).toHaveAttribute('href', '/incidents/i1');
  });

  it('AC-3283: the project Issues collection filters through the block\'s view pills (the project itself is fixed by the scope)', async () => {
    listState.data = [{ ...seed[0], project_id: 'p1', work_order_id: 'wo-1' }];
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/projects/p1/issues?due=overdue']}>
          <IncidentsList scope={{ projectId: 'p1' }} embedded />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getByRole('button', { name: 'Overdue' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /^Add filter$/i })).not.toBeInTheDocument();
    await waitFor(() => expect(pageCalls.at(-1)?.overdue).toBe(true));
  });
});

describe('Incidents index — rows + badges + filters (AC-IN-001)', () => {
  it('AC-IN-001: renders seeded incidents with type, severity + status badges', () => {
    renderPage();
    expect(screen.getByText('Near Miss')).toBeInTheDocument();
    expect(screen.getByText('Equipment Damage')).toBeInTheDocument();
    // severity badge
    expect(screen.getAllByText('Low').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Critical').length).toBeGreaterThan(0);
    // status badge
    expect(screen.getAllByText('Open').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Investigating').length).toBeGreaterThan(0);
  });

  it('AC-INC-001: activating an incident row navigates to its /incidents/:id detail page', async () => {
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/incidents']}>
          <Routes>
            <Route path="/incidents" element={<Incidents />} />
            <Route path="/incidents/:incidentId" element={<div>Detail for incident</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    const rowLink = screen.getByRole('link', { name: /open near miss/i });
    expect(rowLink.getAttribute('href')).toMatch(/^\/incidents\/[^/]+$/);
    await userEvent.click(rowLink);
    expect(screen.getByText('Detail for incident')).toBeInTheDocument();
  });

  it('AC-IN-001: the status filter narrows the visible rows', async () => {
    renderPage();
    // The block's view pills are toggle buttons (no tabpanel behind them).
    await userEvent.click(screen.getByRole('button', { name: /^Investigating$/ }));
    expect(screen.queryByText('Near Miss')).not.toBeInTheDocument();
    expect(screen.getByText('Equipment Damage')).toBeInTheDocument();
  });

  it('AC-SIL-011: an open issue past its due time carries an Overdue badge, with the job not yet run', () => {
    listState.data = [
      { ...seed[0], due_at: '2020-01-01T00:00:00Z', escalated_at: null },
      { ...seed[1], due_at: '2999-01-01T00:00:00Z' },
      { ...seed[2], due_at: '2020-01-01T00:00:00Z' }, // Closed: never overdue
    ];
    renderPage();
    const rows = screen.getAllByRole('row');
    const row = (name: string) => rows.find((r) => within(r).queryByText(name))!;
    expect(within(row('Near Miss')).getByText('Overdue')).toBeInTheDocument();
    expect(within(row('Equipment Damage')).queryByText('Overdue')).toBeNull();
    expect(within(row('Spill')).queryByText('Overdue')).toBeNull();
  });

  it('AC-SIL-011: the Overdue filter asks the server for overdue issues only', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^Overdue$/ }));
    expect(pageCalls.at(-1)).toMatchObject({ overdue: true });
  });
  it('keeps all ten intermediate search terms out of the server query', async () => {
    renderPage();
    const input = screen.getByLabelText(/Search incidents/i);
    for (let i = 1; i <= 10; i++) {
      fireEvent.change(input, { target: { value: 'abcdefghij'.slice(0, i) } });
      expect(pageCalls.at(-1)).toMatchObject({ search: undefined });
    }
    expect(input).toHaveValue('abcdefghij');
    await waitFor(() => expect(pageCalls.at(-1)).toMatchObject({ search: 'abcdefghij' }));
  });

  it('AC-IN-001: search filters rows by type/location', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Search incidents/i), 'spill');
    await waitFor(() => expect(screen.queryByText('Near Miss')).not.toBeInTheDocument());
    expect(screen.getByText('Spill')).toBeInTheDocument();
  });

  it('#1991: the status and the (debounced) search go to the server, and a new filter starts at page 1', async () => {
    renderPage();
    expect(pageCalls.at(-1)).toMatchObject({ page: 1, pageSize: 50, status: undefined, search: undefined });
    await userEvent.click(screen.getByRole('button', { name: /^Closed$/ }));
    expect(pageCalls.at(-1)).toMatchObject({ page: 1, status: 'Closed' });
    await userEvent.type(screen.getByLabelText(/Search incidents/i), 'spill');
    await waitFor(() => expect(pageCalls.at(-1)).toMatchObject({ page: 1, status: 'Closed', search: 'spill' }));
  });

  it('#1991: the toolbar keeps the "x of y incidents" count against the unfiltered total', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^Investigating$/ }));
    expect(screen.getByText('1 of 3 incidents')).toBeInTheDocument();
  });

  it('the status pills and the search round-trip through the URL, and clearing them restores the whole list', async () => {
    renderPage('Admin', '/incidents');
    await userEvent.click(screen.getByRole('button', { name: /^Investigating$/ }));
    await waitFor(() =>
      expect(screen.getByTestId('location-probe').dataset.search).toContain('status=Investigating'),
    );
    await userEvent.type(screen.getByLabelText(/Search incidents/i), 'impact');
    await waitFor(() => {
      const search = screen.getByTestId('location-probe').dataset.search;
      expect(search).toContain('status=Investigating');
      expect(search).toContain('q=impact');
    });
    // The block has no separate Clear-all bar: each control clears itself — the pill back to All,
    // the search box empty — and the address returns to the unfiltered list.
    await userEvent.click(screen.getByRole('button', { name: /^All incidents\s*\d*$/ }));
    await userEvent.clear(screen.getByLabelText(/Search incidents/i));
    await waitFor(() => expect(screen.getByTestId('location-probe').dataset.search).toBe(''));
  });

  it('#1991: Export reads EVERY incident matching the status + search, not just the shown page', async () => {
    listState.data = Array.from({ length: 120 }, (_, n) => ({ ...seed[0], id: `p${n}`, type: `Row ${n}` }));
    exportAll.mockResolvedValue([]);
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^Open$/ }));
    // Typing cost is covered above; this journey owns the full-set export contract.
    fireEvent.change(screen.getByLabelText(/Search incidents/i), { target: { value: 'Row 1' } });
    await waitFor(() => expect(pageCalls.at(-1)).toMatchObject({ search: 'Row 1' }));
    // One Export & import menu in the header; the server-side Export lives inside it.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Export$/ }));
    await waitFor(() => expect(exportAll).toHaveBeenCalledWith({ status: 'Open', search: 'Row 1' }));
  });

  it('#1991: more than one page shows a pager that asks the server for the next page', async () => {
    listState.data = Array.from({ length: 120 }, (_, n) => ({ ...seed[0], id: `p${n}`, type: `Row ${n}` }));
    renderPage();
    expect(screen.getByText('Showing 1 to 50 of 120')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(pageCalls.at(-1)).toMatchObject({ page: 2 });
  });

  it('AC-IN-001: each severity renders a DISTINCT paired label treatment (Low/High/Critical differentiated)', () => {
    renderPage();
    // S1 (ADR-0068) as amended 2026-10-29 (decorative dot ban): severity is
    // differentiated by the paired AA label token (+ the label word) on the pale
    // status surface — no tint slab, no leading dot.
    const pillCls = (label: string, rowType: string) => {
      const row = screen.getByText(rowType).closest('tr')!;
      const pill = within(row).getByText(label).closest('[data-slot="badge"]')!;
      return { cls: pill.className, style: pill.getAttribute('style') ?? '' };
    };
    const low = pillCls('Low', 'Near Miss');
    const medium = pillCls('Medium', 'Equipment Damage');
    const critical = pillCls('Critical', 'Spill');
    // Medium = warn (amber label); Critical = destructive (red label); Low = quiet muted — all distinct.
    expect(medium.cls).toContain('text-hl-badge-warning-ink');
    expect(critical.cls).toContain('text-hl-badge-danger-ink');
    expect(low.cls).toContain('text-hl-badge-neutral-ink');
    expect(medium.cls).not.toEqual(critical.cls);
    expect(low.cls).not.toEqual(medium.cls);
    // Freed-Blue Status Rule (CW-2): neither severity NOR workflow status renders the
    // action-blue. "Open" status is the neutral grey `progress` treatment.
    const open = pillCls('Open', 'Near Miss');
    [low, medium, critical, open].forEach((p) => {
      expect(p.cls).not.toContain('bg-primary');
      expect(p.style).not.toContain('--primary');
    });
  });
});

describe('Incidents index — states', () => {
  it('AC-IN-001: loading skeleton while pending', () => {
    listState.isPending = true;
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('AC-IN-001: error state with retry', async () => {
    listState.isError = true;
    renderPage();
    const retry = screen.getByRole('button', { name: /Retry/i });
    await userEvent.click(retry);
    expect(listState.refetch).toHaveBeenCalled();
  });

  it('AC-IN-001: empty state teaches with a gated File incident action', () => {
    listState.data = [];
    renderPage('Engineer');
    expect(screen.getByText(/No incidents/i)).toBeInTheDocument();
    // One header action stays available when the list is empty.
    expect(screen.getAllByRole('button', { name: /File incident/i })).toHaveLength(1);
  });
});

describe('Incidents — RBAC affordance gating (AC-IN-007)', () => {
  it('AC-IN-007: Engineer can File incident but sees NO investigate/close/delete row actions', async () => {
    renderPage('Engineer');
    // ANY member can file (reporter server-stamped)
    expect(screen.getByRole('button', { name: /File incident/i })).toBeInTheDocument();
    // Engineer is not a manager → no row write menu on an Open incident
    const openRow = screen.getByText('Near Miss').closest('tr')!;
    expect(within(openRow).queryByRole('button', { name: /Row actions/i })).not.toBeInTheDocument();
  });

  it('AC-IN-007: PM (manager) can advance an Open incident to Investigating', async () => {
    renderPage('Project Manager');
    const openRow = screen.getByText('Near Miss').closest('tr')!;
    await userEvent.click(within(openRow).getByRole('button', { name: /Row actions/i }));
    expect(screen.getByRole('menuitem', { name: /Start investigating/i })).toBeInTheDocument();
    // PM is not Admin → no Delete
    expect(screen.queryByRole('menuitem', { name: /Delete/i })).not.toBeInTheDocument();
  });

  it('AC-IN-007: Finance (non-manager) sees no investigate/close row actions', () => {
    renderPage('Finance');
    expect(screen.getByRole('button', { name: /File incident/i })).toBeInTheDocument();
    const openRow = screen.getByText('Near Miss').closest('tr')!;
    expect(within(openRow).queryByRole('button', { name: /Row actions/i })).not.toBeInTheDocument();
  });

  it('AC-IN-007: a Closed incident exposes no further status transition', async () => {
    renderPage('Admin');
    const closedRow = screen.getByText('Spill').closest('tr')!;
    await userEvent.click(within(closedRow).getByRole('button', { name: /Row actions/i }));
    // Closed is terminal: no Start investigating / Close incident transitions
    expect(screen.queryByRole('menuitem', { name: /Start investigating/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Close incident/i })).not.toBeInTheDocument();
    // Admin still has Delete on a closed row
    expect(screen.getByRole('menuitem', { name: /Delete/i })).toBeInTheDocument();
  });
});

describe('Incidents — File incident form (AC-IN-003)', () => {
  it('AC-IN-003: File incident opens the modal; blank required fields keep submit disabled (F8 readiness)', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByRole('button', { name: /File incident/i }));
    const dialog = screen.getByRole('dialog');
    // F8 (AC-IXD-FORM-F8): the blank required date + type disable submit, so the user
    // cannot silently submit a blank form and no create mutation fires. The modal's own
    // submit shares the "File incident" verb-object label; scope to the dialog.
    const submit = within(dialog).getByRole('button', { name: /^File incident$/i });
    expect(submit).toBeDisabled();
    await userEvent.click(submit);
    expect(mutations.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-IN-003: a valid file submits the form fields to the mutation (org_id/status server-stamped)', async () => {
    renderPage('Engineer');
    await userEvent.click(screen.getByRole('button', { name: /File incident/i }));
    const dialog = screen.getByRole('dialog');
    // AC-W6-IXD-INCDATE: the create form now pre-fills today's date; the user changes
    // it to a specific date here (clear the default first, then set the test date).
    const dateField = within(dialog).getByLabelText(/Date/i);
    await userEvent.clear(dateField);
    await userEvent.type(dateField, '2026-06-08');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Type/i), 'Near Miss');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Severity/i), 'Medium');
    await userEvent.type(within(dialog).getByLabelText(/Location/i), 'Site C');
    await userEvent.type(within(dialog).getByLabelText(/Description/i), 'Slippery floor');
    await userEvent.click(within(dialog).getByRole('button', { name: /^File incident$/i }));
    await waitFor(() =>
      expect(mutations.create.mutateAsync).toHaveBeenCalledWith({
        incident_date: '2026-06-08',
        type: 'Near Miss',
        severity: 'Medium',
        location: 'Site C',
        description: 'Slippery floor',
        // No project selected → project_id is sent as null (unlinked); the site-issue fields are unset.
        project_id: null,
        work_order_id: null,
        assignee_id: null,
        due_at: null,
      }),
    );
  }, 10_000);

  it('AC-IN-003: a file rejected by RLS (42501) surfaces a classified warning toast', async () => {
    mutations.create.mutateAsync.mockRejectedValue(new AppError('not permitted', '42501'));
    renderPage('Engineer');
    await userEvent.click(screen.getByRole('button', { name: /File incident/i }));
    const dialog = screen.getByRole('dialog');
    // AC-W6-IXD-INCDATE: clear the pre-filled default before typing a specific date.
    const dateField = within(dialog).getByLabelText(/Date/i);
    await userEvent.clear(dateField);
    await userEvent.type(dateField, '2026-06-08');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Type/i), 'Spill');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Severity/i), 'High');
    await userEvent.click(within(dialog).getByRole('button', { name: /^File incident$/i }));
    const toast = await findToastAnnouncement('alert', /don't have permission/i);
    expect(toast).toHaveTextContent(/don't have permission/i);
  });
});

describe('Incidents — create-form date default (AC-W6-IXD-INCDATE)', () => {
  it.each([
    ['UTC', '2026-11-26'],
    ['Asia/Jakarta', '2026-11-27'],
  ])('AC-W6-IXD-INCDATE: the File-incident form pre-fills the organisation day in %s', async (timezone, expectedDay) => {
    const previous = getActiveOrgTimezone();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T20:00:00Z'));
    setActiveOrgTimezone(timezone);
    try {
      renderPage('Engineer');
      await userEvent.click(screen.getByRole('button', { name: /File incident/i }));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByLabelText(/Date/i)).toHaveValue(formatDayYear(expectedDay));
    } finally {
      vi.useRealTimers();
      setActiveOrgTimezone(previous);
    }
  });

  it('AC-W6-IXD-INCDATE: the Edit form keeps the incident stored date (not today)', async () => {
    renderPage('Admin');
    const row = screen.getByText('Near Miss').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: /^Edit$/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Date/i)).toHaveValue('15 Mar 2026');
  });
});

describe('Incidents — status workflow (AC-IN-004)', () => {
  it('AC-IN-004: Start investigating routes through a confirm and calls transition(Investigating)', async () => {
    renderPage('Admin');
    const openRow = screen.getByText('Near Miss').closest('tr')!;
    await userEvent.click(within(openRow).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Start investigating/i }));
    // confirm dialog appears; mutation not yet called
    expect(mutations.transition.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /Start investigating/i }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'i1', status: 'Investigating' }),
    );
  });

  it('AC-IN-004: Close incident on an Investigating row routes through a confirm and calls transition(Closed)', async () => {
    renderPage('Admin');
    const invRow = screen.getByText('Equipment Damage').closest('tr')!;
    await userEvent.click(within(invRow).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Close incident/i }));
    await userEvent.click(screen.getByRole('button', { name: /Close incident/i }));
    await waitFor(() =>
      expect(mutations.transition.mutateAsync).toHaveBeenCalledWith({ id: 'i2', status: 'Closed' }),
    );
  });

  it('AC-IN-004: a transition rejected by RLS (42501) surfaces a classified warning toast', async () => {
    mutations.transition.mutateAsync.mockRejectedValue(new AppError('not permitted', '42501'));
    renderPage('Admin');
    const openRow = screen.getByText('Near Miss').closest('tr')!;
    await userEvent.click(within(openRow).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Start investigating/i }));
    await userEvent.click(screen.getByRole('button', { name: /Start investigating/i }));
    const toast = await findToastAnnouncement('alert', /don't have permission/i);
    expect(toast).toHaveTextContent(/don't have permission/i);
  });
});

describe('Incidents — delete (AC-IN-005)', () => {
  it('AC-IN-005: Delete routes through a destructive confirm and calls remove', async () => {
    renderPage('Admin');
    const openRow = screen.getByText('Near Miss').closest('tr')!;
    await userEvent.click(within(openRow).getByRole('button', { name: /Row actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Delete/i }));
    await userEvent.click(screen.getByRole('button', { name: /Delete incident/i }));
    await waitFor(() => expect(mutations.remove.mutateAsync).toHaveBeenCalledWith('i1'));
  });
});
