vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [] }) }));
// Most fixtures use internal projects; this state also exercises the required-SPK gate.
const spkState = vi.hoisted(() => ({ required: new Set<string>(), unavailable: false }));
vi.mock('@/pages/timesheets/useTimesheetSpkRequirements', () => ({
  useTimesheetSpkRequirements: (_user: unknown, rows: Array<{ rowId: string; projectId: string; attribution: { workOrderId: string | null } }>) => ({
    requirements: Object.fromEntries(rows.map((row) => [row.projectId, spkState.required.has(row.projectId) ? 'required' : 'optional'])),
    missing: rows.filter((row) => spkState.required.has(row.projectId) && !row.attribution.workOrderId).map((row) => row.rowId),
    unavailable: rows.length > 0 && spkState.unavailable,
  }),
}));
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * "Copy last week" — one button fills the current week's edit buffer from last week's rows
 * (project structure + hours + note) while the week is still a draft.
 *
 * Oracles:
 *  - copy ADDS missing projects with day-shifted hours (Mon–Sun → Mon–Sun) and never writes
 *    on its own — the rows ride the explicit Save (dirty indicator);
 *  - duplicate guard: a project already present this week is skipped whole (one row, its
 *    existing hours untouched);
 *  - disabled with a plain visible reason when the week is not a draft, and when last week
 *    has no logged time.
 */

vi.mock('@/src/hooks/useOrgToday', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useOrgToday')>(),
  orgDayDate: () => new Date(),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Engineer' }),
}));

const { sheetsState, projectsState } = vi.hoisted(() => ({
  sheetsState: {
    data: [] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  projectsState: {
    data: [] as Array<Record<string, unknown>>,
    isPending: false,
  },
}));

vi.mock('@/src/hooks/useTimesheets', () => ({
  useTimesheets: () => sheetsState,
}));

vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetMutations: () => ({
    submit: { mutate: vi.fn(), isPending: false },
    reopen: { mutate: vi.fn(), isPending: false },
  }),
  useTimesheetsAwaitingApproval: () => ({ data: [] }),
  useOwnTimesheetPushState: () => ({ data: null, isPending: false, isError: false }),
}));

vi.mock('@/src/hooks/useTimesheetEntries', () => ({
  useTimesheetEntryMutations: () => ({
    saveWeek: { mutate: vi.fn(), isPending: false },
    deleteRow: { mutate: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => projectsState,
}));

vi.mock('@/src/auth/impersonation', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/src/auth/impersonation')>();
  return {
    ...real,
    useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }),
  };
});

import TimesheetsPage from '../Timesheets';

const solarProject = {
  id: 'p-solar-1',
  name: 'Meridian Solar Phase 1',
  code: 'SP-2401',
  status: 'Ongoing Project',
  client_id: 'cd-1',
  project_manager_id: 'pm-1',
  contract_value: 500000,
  start_date: '2024-01-01',
  end_date: '2025-12-31',
  client: { name: 'Meridian Steelworks' },
  pm: { full_name: 'Diego PM' },
};

const windmillProject = {
  id: 'p-windmill-2',
  name: 'Windmill Grid Alpha',
  code: 'WG-2402',
  status: 'Ongoing Project',
  client_id: 'cd-2',
  project_manager_id: 'pm-1',
  contract_value: 300000,
  start_date: '2024-02-01',
  end_date: '2025-12-31',
  client: { name: 'Grid Corp' },
  pm: { full_name: 'Diego PM' },
};

/** The page helper's Monday (week-start Date) — handles a Sunday "today" like the page does. */
function getWeekStartDate(): Date {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return d;
}

function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const currentWeekStr = () => iso(getWeekStartDate());
const lastWeekStr = () => {
  const d = getWeekStartDate();
  d.setDate(d.getDate() - 7);
  return iso(d);
};

let sheetSeq = 0;
function sheet(status: string, weekStr: string, entries: Array<Record<string, unknown>>) {
  sheetSeq += 1;
  return {
    id: `ts-${sheetSeq}`,
    user_id: 'u-self',
    week_start_date: weekStr,
    status,
    submitted_at: null,
    approved_by: null,
    approved_at: null,
    org_id: 'org-1',
    entries,
  };
}

let entrySeq = 0;
function entry(projectId: string, projectName: string, projectCode: string, entryDate: string, hours: number, notes: string | null = null) {
  entrySeq += 1;
  return {
    id: `e-${entrySeq}`,
    timesheet_id: `ts-holder-${entrySeq}`,
    project_id: projectId,
    entry_date: entryDate,
    hours,
    notes,
    project: { name: projectName, code: projectCode },
  };
}

const renderAtUrl = (url = '/timesheets') =>
  render(
    <ImpersonationProvider realRole="Engineer">
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/timesheets" element={
            <ToastProvider>
              <TimesheetsPage />
            </ToastProvider>
          } />
        </Routes>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

/** The one copy button: on the empty-week line inside the grid while the week is empty, else in the toolbar. */
const copyButton = () => screen.getByRole('button', { name: /^Copy last week/ });
const emptyLineCopyButton = () => within(screen.getByTestId('timesheets-empty-actions')).getByRole('button', { name: /^Copy last week/ });

beforeEach(() => {
  spkState.required.clear();
  spkState.unavailable = false;
  sheetSeq = 0;
  entrySeq = 0;
  sheetsState.data = [];
  sheetsState.isPending = false;
  sheetsState.isError = false;
  projectsState.data = [solarProject, windmillProject];
  projectsState.isPending = false;
  sheetsState.refetch.mockClear();
});

describe('Timesheets — Copy last week (draft weeks)', () => {
  it('adds a searched project through the row picker', async () => {
    const user = userEvent.setup();
    renderAtUrl();
    await user.click(within(screen.getByTestId('timesheets-add-project-control')).getByRole('button', { name: 'Add row' }));
    const dialog = (document.getElementById('timesheets-new-row') as HTMLElement);
    await user.click(within(dialog).getByRole('combobox', { name: 'Add a project' }));
    await user.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'Windmill');
    await user.click(await screen.findByRole('option', { name: /Windmill Grid Alpha/ }));
    // The SPK and the discipline choices sit in their own cells of the new row.
    expect(within(dialog).getAllByTestId('cost-attribution-stub')).toHaveLength(2);
    await user.click(within(dialog).getByRole('button', { name: 'Add this row' }));
    expect(screen.getByTestId('tsgrid-table')).toHaveTextContent('Windmill Grid Alpha');
  });
  it('blocks a required work order and keeps an internal project submittable', () => {
    const today = currentWeekStr();
    sheetsState.data = [sheet('Draft', today, [entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', today, 8)])];
    spkState.required.add('p-solar-1');
    const view = renderAtUrl();
    expect(within(screen.getByTestId('timesheets-row-attribution')).getByRole('alert')).toHaveTextContent('Choose a work order. This project uses work orders.');
    expect(within(screen.getByTestId('timesheets-footer')).getByRole('button', { name: /^submit (.* hours for )?week/i })).toBeDisabled();
    view.unmount();
    spkState.required.clear();
    renderAtUrl();
    expect(within(screen.getByTestId('timesheets-footer')).getByRole('button', { name: /^submit (.* hours for )?week/i })).toBeEnabled();
  });
  it('copies last week rows into the empty draft week with shifted hours + note, and marks the week dirty (no silent write)', async () => {
    const lastMon = lastWeekStr();
    const lastFri = iso(shiftDays(getWeekStartDate(), -3)); // last week's Friday (Monday + 4)
    sheetsState.data = [
      sheet('Draft', lastMon, [
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastMon, 8, 'Site visit'),
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastFri, 6),
      ]),
    ];
    renderAtUrl();

    expect(screen.getByTestId('timesheets-empty')).toBeInTheDocument();
    expect(copyButton()).toBeEnabled();

    await userEvent.click(copyButton());

    // The grid now carries the copied row with last week's Monday hours shifted onto this Monday…
    expect(screen.queryByTestId('timesheets-empty')).not.toBeInTheDocument();
    const grid = screen.getByTestId('tsgrid-table');
    expect(within(grid).getByText('Meridian Solar Phase 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Meridian Solar Phase 1, Mon hours')).toHaveValue('8');
    expect(screen.getByLabelText('Meridian Solar Phase 1, Fri hours')).toHaveValue('6');
    expect(screen.getByLabelText('Meridian Solar Phase 1, Tue hours')).toHaveValue('');

    // …the note came along…
    expect(screen.getByLabelText('Meridian Solar Phase 1 note')).toHaveValue('Site visit');

    // …and nothing was written: the copy is buffer state awaiting the explicit Save.
    expect(screen.getByTestId('timesheets-save-status')).toHaveTextContent('Unsaved changes');
    await waitFor(() => expect(screen.getByText('Rows copied from last week')).toBeInTheDocument());
    expect(copyButton()).toBeDisabled();
  });

  it('offers Copy last week (n) on the empty-week line inside the grid, with the same action and gate', async () => {
    const lastMon = lastWeekStr();
    sheetsState.data = [sheet('Draft', lastMon, [entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastMon, 8)])];
    renderAtUrl();
    const grid = screen.getByTestId('tsgrid-table');
    expect(grid.contains(screen.getByTestId('timesheets-empty-actions'))).toBe(true);
    expect(emptyLineCopyButton()).toHaveTextContent('Copy last week (1)');
    expect(emptyLineCopyButton()).toBeEnabled();
    // The empty week shows the copy once: the toolbar has none.
    expect(screen.getAllByRole('button', { name: /^Copy last week/ })).toHaveLength(1);
    expect(screen.queryByTestId('timesheets-copy-last-week')).not.toBeInTheDocument();
    await userEvent.click(emptyLineCopyButton());
    expect(screen.getByLabelText('Meridian Solar Phase 1, Mon hours')).toHaveValue('8');
    // The week is no longer empty, so the empty line and its copy button are gone; the toolbar gate now refuses.
    expect(screen.queryByTestId('timesheets-empty-actions')).not.toBeInTheDocument();
    expect(copyButton()).toBeDisabled();
  });

  it('keeps the empty-line copy button disabled when last week has nothing to copy', () => {
    sheetsState.data = [];
    renderAtUrl();
    expect(emptyLineCopyButton()).toBeDisabled();
    expect(emptyLineCopyButton()).toHaveAttribute('title', expect.stringContaining('Nothing to copy'));
    expect(within(screen.getByTestId('timesheets-empty-actions')).getByTestId('timesheets-copy-reason')).toHaveTextContent('Nothing to copy');
  });

  it('keeps the status in the page header, Copy last week in the action row of a week with rows and Add row inside the grid', () => {
    const lastMon = lastWeekStr();
    const today = currentWeekStr();
    sheetsState.data = [
      sheet('Draft', lastMon, [
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastMon, 8),
      ]),
      sheet('Draft', today, [entry('p-wind-1', 'Windmill Grid Alpha', 'WG-1', today, 4)]),
    ];
    renderAtUrl();

    const header = screen.getByTestId('page-header');
    const actions = screen.getByTestId('timesheets-entry-actions');
    const projectControl = screen.getByTestId('timesheets-add-project-control');
    expect(within(header).getByText('Draft')).toBeInTheDocument();
    expect(within(projectControl).getByRole('button', { name: 'Add row' })).toBeInTheDocument();
    // Owner ruling 21 Dec 2026: the add-row action sits in the grid, not in the action row.
    expect(within(screen.getByTestId('tsgrid-table')).getByTestId('timesheets-add-project-control')).toBe(projectControl);
    expect(actions.contains(projectControl)).toBe(false);
    expect(within(actions).getByRole('button', { name: /^Copy last week/ })).toBeEnabled();
  });

  it('duplicate guard: a project already present this week stays exactly one row with its own hours; only missing projects are added', async () => {
    const currentWeek = currentWeekStr();
    const lastWeek = lastWeekStr();
    sheetsState.data = [
      sheet('Draft', currentWeek, [
        entry('p-windmill-2', 'Windmill Grid Alpha', 'WG-2402', currentWeek, 4),
      ]),
      sheet('Draft', lastWeek, [
        entry('p-windmill-2', 'Windmill Grid Alpha', 'WG-2402', lastWeek, 9),
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastWeek, 5),
      ]),
    ];
    renderAtUrl();

    expect(copyButton()).toBeEnabled();
    await userEvent.click(copyButton());

    const grid = screen.getByTestId('tsgrid-table');
    // Windmill: ONE row — last week's 9h did NOT duplicate or clobber this week's 4h.
    expect(within(grid).getAllByText('Windmill Grid Alpha')).toHaveLength(1);
    expect(screen.getByLabelText('Windmill Grid Alpha, Mon hours')).toHaveValue('4');
    // Solar: added from last week.
    expect(within(grid).getAllByText('Meridian Solar Phase 1')).toHaveLength(1);
    expect(screen.getByLabelText('Meridian Solar Phase 1, Mon hours')).toHaveValue('5');
  });

  it('is not offered when the week is not a draft', () => {
    const currentWeek = currentWeekStr();
    const lastWeek = lastWeekStr();
    sheetsState.data = [
      sheet('Submitted', currentWeek, [
        entry('p-windmill-2', 'Windmill Grid Alpha', 'WG-2402', currentWeek, 4),
      ]),
      sheet('Draft', lastWeek, [
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastWeek, 8),
      ]),
    ];
    renderAtUrl();

    // A week that is not a draft is read-only, as drawn: no copy control and no reason line.
    expect(screen.queryByRole('button', { name: /^Copy last week/ })).toBeNull();
    expect(screen.queryByTestId('timesheets-copy-reason')).toBeNull();
  });

  it('disables the copy action and shows its reason when last week has no logged time', () => {
    sheetsState.data = [];
    renderAtUrl();

    expect(copyButton()).toBeDisabled();
    expect(screen.getByTestId('timesheets-copy-reason')).toBeVisible();
  });

  it('disables the copy action and shows its reason when last week\u2019s projects are all already in this week', () => {
    const currentWeek = currentWeekStr();
    const lastWeek = lastWeekStr();
    sheetsState.data = [
      sheet('Draft', currentWeek, [
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', currentWeek, 2),
      ]),
      sheet('Draft', lastWeek, [
        entry('p-solar-1', 'Meridian Solar Phase 1', 'SP-2401', lastWeek, 8),
      ]),
    ];
    renderAtUrl();

    expect(copyButton()).toBeDisabled();
    expect(screen.getByTestId('timesheets-copy-reason')).toBeVisible();
  });
});

function shiftDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}
