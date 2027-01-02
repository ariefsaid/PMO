import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** #1522 site reports list: the QS queue first (FR-DSR-017), then the filtered, paged list (AC-DSR-015). */
const h = vi.hoisted(() => ({
  realRole: 'Finance',
  builtInRole: null as string | null,
  validateRoles: [] as string[],
  stepsFailed: false, stepsPending: false,
  stepsRefetch: vi.fn(),
  steps: undefined as { checkStep: boolean; enterRoles: string[]; builtInRolesEnabled: boolean } | undefined,
  rows: [] as unknown[],
  hasMore: false, listError: false, queueError: false, retryQueue: vi.fn(),
  queue: [] as unknown[],
  counts: { draft: 1, waiting_check: 2, submitted: 3, returned: 0, validated: 5 } as Record<string, number> | undefined,
  calls: [] as Array<[unknown, number]>,
  crews: [{ id: 'c1', code: 'CR-1', name: 'Pipe crew' }] as unknown[],
}));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: h.crews }) }));
vi.mock('@/src/hooks/useDailySiteReports', () => ({
  useDailyReportValidateRoles: () => ({ data: h.validateRoles, isPending: false, isError: false }),
  useDailyReportSteps: () => ({ data: h.steps, isPending: h.stepsPending, isError: h.stepsFailed, refetch: h.stepsRefetch }),
  useDailySiteReports: (filter: unknown, page: number) => { h.calls.push([filter, page]); return { data: { rows: h.rows, hasMore: h.hasMore }, isPending: false, isError: h.listError, refetch: vi.fn() }; },
  useDailySiteReportStatusCounts: () => ({ data: h.counts }),
  useDsrValidationQueue: () => ({ data: h.queue, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useScheduledReportsAccess', () => ({ useScheduledReportsAccess: () => ({ canManage: true, isAdmin: true, canEditRow: () => true }) }));
vi.mock('./NewSiteReportDialog', () => ({ NewSiteReportDialog: () => <div data-testid="new-dialog" /> }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: h.builtInRole } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));

import SiteReports from './SiteReports';
import { viewMenu } from '@/src/test/pickView';

const row = (id: string, status: string, crew_name: string | null = null, person_name: string | null = null) => ({ id, work_date: '2026-03-10', work_order_label: `WO ${id}`, author_name: 'Field One', status, crew_name, person_name });
const renderAt = (url = '/site-reports') => render(<QueryClientTestProvider><MemoryRouter initialEntries={[url]}><SiteReports /></MemoryRouter></QueryClientTestProvider>);

beforeEach(() => { h.queueError = false; h.realRole = 'Finance'; h.builtInRole = null; h.validateRoles = []; h.steps = undefined; h.stepsFailed = false; h.stepsPending = false; h.rows = []; h.hasMore = false; h.listError = false; h.queue = []; h.calls.length = 0; h.crews = [{ id: 'c1', code: 'CR-1', name: 'Pipe crew' }]; });

describe('site reports list', () => {
  it('lets a reviewer identify and open each report from its row', () => {
    h.rows = [row('a', 'submitted', 'Pipe crew'), row('b', 'draft', null, 'Roster person')];
    renderAt();
    expect(screen.getByRole('link', { name: /WO a/ })).toHaveAttribute('href', '/site-reports/a');
    expect(screen.getByRole('link', { name: /WO b/ })).toHaveAttribute('href', '/site-reports/b');
    expect(screen.getByText('Person Roster person')).toBeInTheDocument();
    const reportRow = screen.getByRole('link', { name: /WO b/ }).closest('tr');
    expect(reportRow).not.toBeNull();
    expect(within(reportRow as HTMLElement).getByText('Person Roster person')).toBeInTheDocument();
  });

  it('AC-SRC-006 the list shows each report\'s crew and filters by crew in the address', async () => {
    h.rows = [row('a', 'submitted', 'Pipe crew'), row('b', 'draft')];
    renderAt('/site-reports?crew=c1');
    expect(h.calls.at(-1)).toEqual([{ crewId: 'c1' }, 0]);
    expect(screen.getByTestId('dsr-crew')).toHaveTextContent('Crew Pipe crew');
    expect(screen.getAllByTestId('dsr-crew')).toHaveLength(1);
    expect(screen.getByTestId('dsr-filter-chips')).toHaveTextContent('Pipe crew · CR-1');
  });

  it('AC-SRC-006 the list identifies a named person separately from the report author', () => {
    h.rows = [row('person-report', 'draft', null, 'Roster person')];
    renderAt();
    expect(screen.getByTestId('dsr-person')).toHaveTextContent('Person Roster person');
    expect(screen.queryByTestId('dsr-crew')).toBeNull();
    expect(screen.getByText('Field One')).toBeInTheDocument();
  });

  it('AC-SRC-006 an organisation with no crews sees no crew chip', () => {
    h.crews = [];
    renderAt();
    expect(screen.queryByTestId('dsr-filter-chips')).toBeNull();
  });

  it('FR-DSR-017 the Waiting to validate tab carries the count and the table ages each waiting report', () => {
    h.rows = [{ ...row('a', 'submitted'), work_date: '2026-03-01' }, row('b', 'draft')];
    renderAt();
    expect(screen.queryByTestId('dsr-queue')).toBeNull();
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /Waiting to validate/ })).toHaveTextContent('3');
    expect(screen.getAllByTestId('dsr-waiting')).toHaveLength(1);
    expect(screen.getByTestId('dsr-waiting')).toHaveTextContent(/\d+ days/);
    expect(screen.getByTestId('dsr-waiting')).toHaveClass('text-destructive-text');
  });

  it('the Waiting to validate rows show "without rate" and "Waiting for a validator" from the queue', () => {
    h.realRole = 'Admin';
    h.rows = [row('a', 'submitted'), row('b', 'submitted'), row('c', 'draft')];
    h.queue = [
      { report_id: 'a', unrated_lines: 2, waiting_for_validator: false },
      { report_id: 'b', unrated_lines: 0, waiting_for_validator: true },
    ];
    renderAt('/site-reports?status=submitted');
    const rowOf = (name: RegExp) => screen.getByRole('link', { name }).closest('tr') as HTMLElement;
    expect(within(rowOf(/WO a/)).getByText('2 without rate')).toBeInTheDocument();
    expect(within(rowOf(/WO a/)).queryByText('Waiting for a validator')).toBeNull();
    expect(within(rowOf(/WO b/)).getByText('Waiting for a validator')).toBeInTheDocument();
    expect(within(rowOf(/WO b/)).queryByText(/without rate/)).toBeNull();
  });

  it('REQ-15 the Waiting for check view and its count show while the check step is on', () => {
    h.steps = { checkStep: true, enterRoles: [], builtInRolesEnabled: true };
    h.rows = [row('a', 'waiting_check'), row('b', 'draft')];
    renderAt();
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /Waiting for check/ })).toHaveTextContent('2');
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /All reports/ })).toHaveTextContent('11');
  });

  it('REQ-15 with the check step off, no view and no count of the check shows, and an old address shows every report', () => {
    h.steps = { checkStep: false, enterRoles: [], builtInRolesEnabled: true };
    h.rows = [row('b', 'draft')];
    renderAt('/site-reports?status=waiting_check');
    expect(within(viewMenu(/^Status$/)).queryByRole('option', { name: /Waiting for check/ })).toBeNull();
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /All reports/ })).toHaveTextContent('9');
    expect(h.calls.at(-1)).toEqual([{}, 0]);
  });

  it('REQ-15 until the check settings answer, the list offers no status choices and gives no total that may be wrong', () => {
    h.stepsPending = true; h.hasMore = true;
    h.rows = [row('a', 'waiting_check'), row('b', 'draft')];
    const tree = <QueryClientTestProvider><MemoryRouter initialEntries={['/site-reports']}><SiteReports /></MemoryRouter></QueryClientTestProvider>;
    const { rerender } = render(tree);
    // The rows are there; a choice without "Waiting for check", or a total of 9 for 11 reports, would be a wrong answer.
    expect(screen.getByRole('link', { name: /WO a/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /All reports/ })).toBeNull();
    expect(screen.getAllByRole('group', { name: 'Status loading' }).length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent(/\b9\b/);

    h.stepsPending = false; h.steps = { checkStep: true, enterRoles: [], builtInRolesEnabled: true };
    rerender(<QueryClientTestProvider><MemoryRouter initialEntries={['/site-reports']}><SiteReports /></MemoryRouter></QueryClientTestProvider>);
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /Waiting for check/ })).toHaveTextContent('2');
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /All reports/ })).toHaveTextContent('11');
  });

  it('REQ-15 when the check settings cannot be read, an old Waiting for check address shows every report', () => {
    h.steps = undefined; h.stepsFailed = true;
    h.rows = [row('b', 'draft')];
    renderAt('/site-reports?status=waiting_check');
    expect(h.calls.at(-1)).toEqual([{}, 0]);
  });

  it('N2 when the check settings cannot be read, the list says so and offers a retry', async () => {
    h.steps = undefined; h.stepsFailed = true; h.stepsRefetch.mockClear();
    renderAt();
    const notice = await screen.findByTestId('dsr-steps-failed');
    expect(notice).toHaveTextContent('The check settings did not load');
    await userEvent.click(within(notice).getByRole('button', { name: 'Try again' }));
    expect(h.stepsRefetch).toHaveBeenCalled();
  });

  it('REQ-14 a person holding a job role named to enter sees the New report action', () => {
    h.realRole = 'Finance'; h.builtInRole = 'quantity_surveyor';
    h.steps = { checkStep: true, enterRoles: ['quantity_surveyor'], builtInRolesEnabled: true };
    renderAt();
    expect(screen.getByRole('button', { name: 'New report' })).toBeInTheDocument();
  });

  it('groups by work order by default, so the work order shows once and each report is one line', () => {
    h.rows = [row('a', 'submitted'), row('b', 'draft')];
    renderAt();
    expect(screen.getByRole('link', { name: /WO a/ })).toHaveAttribute('href', '/site-reports/a');
    expect(screen.getAllByText('WO a').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Work date' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Work order' })).toBeNull();
  });

  it('keeps the status controls without showing stale totals after a failed list read', () => {
    h.listError = true;
    h.rows = [row('old', 'submitted')];
    renderAt();
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /Waiting to validate/ })).not.toHaveTextContent('3');
    expect(within(viewMenu(/^Status$/)).getByRole('option', { name: /All reports/ })).not.toHaveTextContent('9');
    expect(screen.queryByText('WO old')).toBeNull();
  });

  it('shows Showing x of y from the status counts', () => {
    h.rows = [row('a', 'submitted')];
    renderAt('/site-reports?status=submitted');
    expect(screen.getByText('Showing 1 to 1 of 3')).toBeInTheDocument();
  });

  // FR-RSD-003 (28 Nov ruling): the field role (Engineer) validates by default, so the Waiting to validate tab is theirs too.
  it('the field role (Engineer) gets the New report doorway', () => {
    h.realRole = 'Engineer';
    renderAt();
    expect(screen.getAllByRole('button', { name: 'New report' }).length).toBeGreaterThan(0);
  });

  it('a field account gets no New report doorway', () => {
    h.realRole = 'Field user';
    renderAt();
    expect(screen.queryByRole('button', { name: 'New report' })).toBeNull();
  });

  it('a Finance user (validator, not enterer) gets no New report action', () => {
    renderAt();
    expect(screen.queryByRole('button', { name: 'New report' })).toBeNull();
  });

  it('AC-DSR-015 the status filter and page live in the address and reach the read', async () => {
    h.rows = [row('a', 'submitted')]; h.hasMore = true;
    renderAt('/site-reports?status=submitted');
    expect(h.calls.at(-1)).toEqual([{ status: 'submitted' }, 0]);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(h.calls.at(-1)).toEqual([{ status: 'submitted' }, 1]);
    expect(screen.getByText('WO a')).toBeInTheDocument();
  });

  it('can clear an empty status and crew filter without losing the New report action', async () => {
    h.realRole = 'Engineer';
    renderAt('/site-reports?status=submitted&crew=c1');
    expect(screen.getByText('No reports match these filters')).toBeInTheDocument();
    expect(screen.queryByText('No site reports yet')).toBeNull();
    expect(screen.getByRole('button', { name: 'New report' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all reports' }));
    expect(h.calls.at(-1)).toEqual([{}, 0]);
    expect(screen.getByText('No site reports yet')).toBeInTheDocument();
  });

  it('takes a reviewer back to the first page without clearing their filters', async () => {
    renderAt('/site-reports?page=3&status=returned');
    expect(screen.getByText('No reports on this page')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'First page' }));
    expect(h.calls.at(-1)).toEqual([{ status: 'returned' }, 0]);
    expect(screen.getByText('No reports match these filters')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New report' })).toBeNull();
  });

  it('shows one line and the fixing control when there are no reports', () => {
    h.realRole = 'Engineer';
    renderAt();
    expect(screen.getByText('No site reports yet')).toBeInTheDocument();
    expect(screen.getByText('Rows per page')).toBeInTheDocument();
  });

  // AC-PCP-010: the schedule action sits under "Export & import" on the report list.
  it('an Admin finds "Send this report every …" under Export & import', async () => {
    h.realRole = 'Admin';
    h.rows = [row('a', 'submitted')];
    render(<QueryClientTestProvider><ToastProvider><MemoryRouter initialEntries={['/site-reports']}><SiteReports /></MemoryRouter></ToastProvider></QueryClientTestProvider>);
    await userEvent.click(screen.getAllByRole('button', { name: 'Export & import' })[0]);
    expect(screen.getAllByRole('button', { name: /Send this report every/ }).length).toBeGreaterThan(0);
  });
});

it('does not explain bulk decisions: the list carries no sentence about what it cannot do', () => {
  h.rows = [row('a', 'submitted')];
  renderAt();
  expect(screen.queryByText('Bulk decisions are unavailable. Review each item separately.')).toBeNull();
});
