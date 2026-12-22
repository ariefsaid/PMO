vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [] }) }));
// These fixtures use internal projects with no linked work orders, except the draft-without-SPK case.
const spkState = vi.hoisted(() => ({ missing: false }));
vi.mock('@/pages/timesheets/useTimesheetSpkRequirements', () => ({
  useTimesheetSpkRequirements: (_user: unknown, rows: Array<{ projectId: string }>) => ({
    requirements: Object.fromEntries(rows.map((row) => [row.projectId, spkState.missing ? 'required' : 'optional'])),
    missing: spkState.missing ? rows.map((row) => row.projectId) : [], unavailable: false,
  }),
}));
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { TimesheetWithEntries } from '@/src/lib/db/timesheets';
import type { EntryUpsert } from '@/src/lib/timesheet-edit';
import { pickOption } from '@/src/test/pickCombobox';
import Timesheets from './Timesheets';

const repositoryMocks = vi.hoisted(() => ({
  list: vi.fn(),
  listAwaitingApproval: vi.fn(),
  getPushState: vi.fn(),
  saveWeek: vi.fn(),
  submit: vi.fn(),
  listPickerOptions: vi.fn(),
  listManagerChoices: vi.fn(),
}));

vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    timesheet: {
      list: repositoryMocks.list,
      listAwaitingApproval: repositoryMocks.listAwaitingApproval,
      getPushState: repositoryMocks.getPushState,
      saveWeek: repositoryMocks.saveWeek,
      submit: repositoryMocks.submit,
    },
    project: { listPickerOptions: repositoryMocks.listPickerOptions },
    profile: { listManagerChoices: repositoryMocks.listManagerChoices },
  },
}));

const projects = [
  { id: 'pQ', name: 'Acme Internal Platform', code: 'P003', status: 'Ongoing Project', client: null, pm: null },
];

function emptySheetRepository({ holdReads = false } = {}) {
  let sheet: TimesheetWithEntries | null = null;
  let holdRefetches = holdReads;
  let listReads = 0;
  const waitingReads: Array<(sheets: TimesheetWithEntries[]) => void> = [];

  repositoryMocks.list.mockImplementation(async () => {
    listReads += 1;
    if (holdRefetches && listReads > 1) {
      return await new Promise<TimesheetWithEntries[]>((resolve) => waitingReads.push(resolve));
    }
    return sheet ? [sheet] : [];
  });
  repositoryMocks.listAwaitingApproval.mockResolvedValue([]);
  repositoryMocks.getPushState.mockResolvedValue(null);
  repositoryMocks.listPickerOptions.mockResolvedValue(projects);
  repositoryMocks.saveWeek.mockImplementation(async (
    currentTimesheetId: string | null,
    weekStartDate: string,
    upserts: EntryUpsert[],
  ) => {
    if (!currentTimesheetId && sheet) {
      throw Object.assign(new Error('duplicate timesheet week'), { code: '23505' });
    }
    const id = currentTimesheetId ?? 'ts-created';
    const entries = upserts.map((upsert) => ({
      id: `${id}-${upsert.project_id}-${upsert.entry_date}`,
      timesheet_id: id,
      project_id: upsert.project_id,
      entry_date: upsert.entry_date,
      hours: upsert.hours,
      notes: upsert.notes,
      project: { name: 'Acme Internal Platform', code: 'P003' },
    }));
    sheet = {
      id,
      user_id: 'u1',
      week_start_date: weekStartDate,
      status: 'Draft',
      submitted_at: null,
      approved_by: null,
      approved_at: null,
      org_id: 'org1',
      entries,
    } as unknown as TimesheetWithEntries;
    return id;
  });
  repositoryMocks.submit.mockImplementation(async (id: string) => {
    if (!sheet || sheet.id !== id) throw new Error('Timesheet not found');
    sheet = { ...sheet, status: 'Submitted', submitted_at: '2026-06-03T12:00:00.000Z' } as TimesheetWithEntries;
  });

  return {
    releaseReads() {
      holdRefetches = false;
      for (const resolve of waitingReads.splice(0)) resolve(sheet ? [sheet] : []);
    },
    waitingReads,
  };
}

const authValue = {
  session: null,
  currentUser: { id: 'u1', org_id: 'org1', role: 'Project Manager', manager_id: 'm1' },
  role: 'Project Manager',
  loading: false,
  profileError: null,
  profileErrorKind: null,
  signInWithPassword: vi.fn(),
  signInWithMagicLink: vi.fn(),
  signInWithMicrosoft: vi.fn(),
  requestPasswordReset: vi.fn(),
  updatePassword: vi.fn(),
  resendEmailConfirmation: vi.fn(),
  signOut: vi.fn(),
  refreshCurrentUser: vi.fn(),
} as unknown as AuthContextValue;

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={authValue}>
        <ImpersonationProvider realRole="Project Manager">
          <MemoryRouter>
            <ToastProvider>
              <Timesheets />
            </ToastProvider>
          </MemoryRouter>
        </ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return result;
}

async function enterHours() {
  const user = userEvent.setup();
  await user.click(within(await screen.findByTestId('timesheets-add-project-control')).getByRole('button', { name: 'Add row' }));
  await pickOption(await screen.findByRole('combobox', { name: /add a project/i }), /Acme Internal Platform/);
  await user.click(within((document.getElementById('timesheets-new-row') as HTMLElement)).getByRole('button', { name: 'Add this row' }));
  await user.type(screen.getByLabelText('Acme Internal Platform, Mon hours'), '8');
  return user;
}

async function confirmSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /^submit (.* hours for )?week/i }));
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: /^Submit week$/i }));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-06-03T12:00:00'));
  repositoryMocks.list.mockReset();
  repositoryMocks.listAwaitingApproval.mockReset();
  repositoryMocks.getPushState.mockReset();
  repositoryMocks.saveWeek.mockReset();
  repositoryMocks.submit.mockReset();
  repositoryMocks.listPickerOptions.mockReset();
});

afterEach(() => {
  spkState.missing = false;
  cleanup();
  vi.useRealTimers();
});

describe('AC-TM-018: save a new week before submitting it', () => {
  it('reuses the created sheet id when Submit follows Save before the week refetch completes', async () => {
    const server = emptySheetRepository({ holdReads: true });
    renderPage();
    const user = await enterHours();
    const footer = screen.getByTestId('timesheets-footer');

    await user.click(within(footer).getByRole('button', { name: /^Save draft$/i }));
    await waitFor(() => expect(repositoryMocks.saveWeek).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(server.waitingReads.length).toBeGreaterThan(0));
    await user.type(screen.getByLabelText('Acme Internal Platform, Mon hours'), '.5');
    await waitFor(() => expect(within(footer).getByRole('button', { name: /^Save draft$/i })).toBeEnabled());

    await confirmSubmit(user);

    await waitFor(() => expect(repositoryMocks.submit).toHaveBeenCalledWith('ts-created'));
    expect(repositoryMocks.saveWeek.mock.calls.map(([id]) => id)).toEqual([null, 'ts-created']);
    expect(repositoryMocks.saveWeek.mock.calls[1][2][0]).toMatchObject({ id: repositoryMocks.saveWeek.mock.calls[0][2][0].id, original_hours: 8, hours: 8.5 });
    expect(repositoryMocks.saveWeek.mock.calls.filter(([id]) => id === null)).toHaveLength(1);
    expect(repositoryMocks.saveWeek.mock.invocationCallOrder[1]).toBeLessThan(
      repositoryMocks.submit.mock.invocationCallOrder[0],
    );

    server.releaseReads();
    await waitFor(() => expect(screen.getByText('Submitted')).toBeInTheDocument());
  });

  it('uses the created sheet id when Save is pressed again before the week refetch completes', async () => {
    const server = emptySheetRepository({ holdReads: true });
    renderPage();
    const user = await enterHours();
    const saveButton = within(screen.getByTestId('timesheets-footer')).getByRole('button', { name: /^Save draft$/i });

    await user.click(saveButton);
    await waitFor(() => expect(repositoryMocks.saveWeek).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(server.waitingReads.length).toBeGreaterThan(0));
    await user.type(screen.getByLabelText('Acme Internal Platform, Mon hours'), '.5');
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    await waitFor(() => expect(repositoryMocks.saveWeek).toHaveBeenCalledTimes(2));
    expect(repositoryMocks.saveWeek.mock.calls.map(([id]) => id)).toEqual([null, 'ts-created']);
    expect(repositoryMocks.saveWeek.mock.calls[1][2][0]).toMatchObject({ id: repositoryMocks.saveWeek.mock.calls[0][2][0].id, original_hours: 8, hours: 8.5 });
    expect(repositoryMocks.saveWeek.mock.calls.filter(([id]) => id === null)).toHaveLength(1);

    server.releaseReads();
  });

  it('still saves once and then submits when Submit is the first action on a new week', async () => {
    emptySheetRepository();
    renderPage();
    const user = await enterHours();

    await confirmSubmit(user);

    await waitFor(() => expect(repositoryMocks.submit).toHaveBeenCalledWith('ts-created'));
    expect(repositoryMocks.saveWeek).toHaveBeenCalledTimes(1);
    expect(repositoryMocks.saveWeek.mock.calls[0][0]).toBeNull();
  });
});

describe('A row without its SPK can be saved as a draft', () => {
  it('keeps Save draft active and saves, while Submit stays off with its reason', async () => {
    spkState.missing = true;
    emptySheetRepository();
    renderPage();
    const user = await enterHours();
    const footer = screen.getByTestId('timesheets-footer');
    const submit = within(footer).getByRole('button', { name: /submit .* hours for week/i });
    expect(submit).toBeDisabled();
    expect(footer).toHaveTextContent('Choose a work order for 1 row first');
    await user.click(within(footer).getByRole('button', { name: /^Save draft$/i }));
    await waitFor(() => expect(repositoryMocks.saveWeek).toHaveBeenCalledTimes(1));
    expect(repositoryMocks.submit).not.toHaveBeenCalled();
  });

  it('says that the draft save failed beside the missing SPK, and offers a retry', async () => {
    spkState.missing = true;
    emptySheetRepository();
    repositoryMocks.saveWeek.mockRejectedValue(new Error('network'));
    renderPage();
    const user = await enterHours();
    const footer = screen.getByTestId('timesheets-footer');
    await user.click(within(footer).getByRole('button', { name: /^Save draft$/i }));
    await waitFor(() => expect(footer).toHaveTextContent('Save failed. Your hours are kept: try again.'));
    expect(footer).toHaveTextContent('Choose a work order for 1 row first');
    expect(within(footer).getByRole('button', { name: 'Retry save' })).toBeEnabled();
  });
});

describe('JOB-TS-SUBMIT: submitting the week says what is sent and to whom', () => {
  it('the confirmation and the result name the hours, the week and the line manager', async () => {
    emptySheetRepository();
    repositoryMocks.listManagerChoices.mockResolvedValue([{ id: 'm1', full_name: 'Bu Sari', role: 'Project Manager' }]);
    renderPage();
    const user = await enterHours();
    await user.click(screen.getByRole('button', { name: /^submit (.* hours for )?week/i }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText(/This sends 8 hours for .* to Bu Sari for approval/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Submit week$/i }));
    expect((await screen.findAllByText(/8 hours for .* sent to Bu Sari for approval/)).length).toBeGreaterThan(0);
  });
});

