/**
 * #1982 — the cross-project Calendar page: shows a task on its due date, opens on ?date=, and the
 * drag gate follows the real role's edit permission. REAL WorkCalendar; only hooks/auth are mocked.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import enCalendar from '../../public/locales/en/calendar.json';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { formatDay } from '@/src/lib/format';
import CalendarPage from '../Calendar';
import { offlineFrame } from '@/src/auth/offlineFrame';
import type { CalendarTask } from '@/src/lib/db/tasks';

const { track } = vi.hoisted(() => ({ track: { started: vi.fn(), done: vi.fn(), cancel: vi.fn() } }));
vi.mock('@/src/lib/analytics', () => ({
  safeTrack: (fn: () => void) => fn(),
  trackJobStarted: track.started,
  trackJobDone: track.done,
  cancelJobStarted: track.cancel,
}));
const may = vi.fn(() => true);
const { moveTask, calendarState } = vi.hoisted(() => {
  /** One calendar task fixture — typed, so a test may vary any field (owner, project, dates). */
  type TaskFixture = Omit<CalendarTask, 'status'> & { status: string };
  const baseTask: TaskFixture = {
    id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
    start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
  };
  return {
    moveTask: vi.fn(),
    calendarState: {
      tasks: [baseTask] as TaskFixture[],
      milestones: [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }] as Array<{ id: string; projectId: string; name: string; targetDate: string; projectName?: string; done?: boolean }>,
      milestonesError: false,
      today: '2026-11-10',
      refetch: vi.fn(),
      /** Separate refetch spies: a phase retry must call only the leg that failed. */
      projectsRefetch: vi.fn(),
      milestonesRefetch: vi.fn(),
      projectsError: false,
      projectsFetching: false,
      milestonesFetching: false,
      /** The milestone read has no data yet (in flight, not failed). */
      milestonesLoading: false,
      /** Every window the phase read was rendered with, so a test can count the request keys. */
      phaseWindows: [] as { from: string; to: string }[],
      tasksError: false,
      /** The first task read has no answer yet. */
      tasksPending: false,
      tasksFetching: false,
      /** Every argument `useCalendarTasks` was rendered with, so a test can count the request keys. */
      taskWindows: [] as Array<{ from: string; to: string } | null>,
    },
  };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => may }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({ useOwnershipCacheSynced: () => true }));
// The org day drives the C13 lateness fact; pinned per test so the marker is deterministic.
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => calendarState.today }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeTaskWrite: () => 'internal' }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => ({
    data: calendarState.projectsError || calendarState.projectsFetching ? undefined : [{ id: 'p1' }],
    isError: calendarState.projectsError,
    isPending: calendarState.projectsFetching,
    isFetched: calendarState.projectsRefetch.mock.calls.length > 0,
    isFetching: calendarState.projectsFetching,
    refetch: calendarState.projectsRefetch,
  }),
}));
vi.mock('@/src/hooks/useWorkCalendar', () => ({
  useCalendarTasks: (window: { from: string; to: string } | null) => {
    calendarState.taskWindows.push(window);
    return {
      data: calendarState.tasksError || calendarState.tasksPending ? undefined : calendarState.tasks,
      isError: calendarState.tasksError,
      isFetching: calendarState.tasksFetching,
      refetch: calendarState.refetch,
    };
  },
  useCalendarPhases: (window: { from: string; to: string }) => {
    calendarState.phaseWindows.push(window);
    return {
      data: calendarState.milestonesError || calendarState.milestonesLoading ? undefined : calendarState.milestones,
      isError: calendarState.milestonesError,
      isPending: calendarState.milestonesLoading,
      isFetched: calendarState.milestonesRefetch.mock.calls.length > 0,
      isFetching: calendarState.milestonesFetching,
      refetch: calendarState.milestonesRefetch,
    };
  },
  useMoveCalendarTask: () => ({ mutateAsync: moveTask }),
}));

// The page navigates with the REAL router (the chip/toolbar journeys below assert the resulting
// URL), so a sibling probe reads `useLocation()`.
const LocationProbe: React.FC = () => {
  const location = useLocation();
  // A <div>, not <output>: <output> carries the implicit status role, which would collide with the
  // toast announcement the older move-saves test asserts on.
  return <div data-testid="location-probe" data-search={location.search}>{location.pathname}</div>;
};

const BackButton: React.FC = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>back</button>;
};

const renderTree = (url = '/calendar?date=2026-11-10') => (
  <MemoryRouter initialEntries={[url]}>
    <ToastProvider><LocationProbe /><CalendarPage /></ToastProvider>
  </MemoryRouter>
);

const renderPage = (url = '/calendar?date=2026-11-10') => render(renderTree(url));

beforeAll(() => { i18next.addResourceBundle('en', 'calendar', enCalendar, true, true); });

const EXPLAINER = 'Shows tasks and phases that have a date. Meetings are not shown.';

/** Per-test reset of the read state + the request log (a stale refetch would hide a new request). */
const resetReads = () => {
  calendarState.tasksError = false;
  calendarState.tasksPending = false;
  calendarState.tasksFetching = false;
  calendarState.taskWindows.length = 0;
  calendarState.refetch.mockClear();
  calendarState.projectsRefetch.mockClear();
  calendarState.milestonesRefetch.mockClear();
  calendarState.projectsFetching = false;
  calendarState.milestonesFetching = false;
  calendarState.milestonesLoading = false;
  calendarState.phaseWindows.length = 0;
};

/** The distinct task-read keys the page asked for (one key = one request). */
const taskWindowKeys = () => new Set(
  calendarState.taskWindows
    .filter((window): window is { from: string; to: string } => window !== null)
    .map((window) => `${window.from}..${window.to}`),
);

describe('Calendar page (#1982)', () => {
  beforeEach(() => {
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    calendarState.today = '2026-11-10';
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });

  it('opens on ?date= and shows the task (with project) and the milestone', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
    expect(screen.getByText('Handover')).toBeInTheDocument();
  });

  it('#3201 with no connection it says that it waits, and never shows an empty month', () => {
    calendarState.tasksPending = true;
    renderPage();
    act(() => offlineFrame.start());
    expect(screen.getByRole('heading', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.getAllByText('Waiting for a connection…').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('work-calendar')).toBeNull();
    act(() => offlineFrame.end());
    expect(screen.getByTestId('work-calendar')).toBeInTheDocument();
  });

  it('asks the real-role edit gate for the task before it can be dragged', () => {
    may.mockReturnValue(false);
    renderPage();
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
    expect(may).toHaveBeenCalledWith('edit', 'task', expect.objectContaining({ currentUserId: 'u1' }));
  });

  it('C2 Calendar.tsx:60-69 announces the new due date after the confirmed move saves', async () => {
    const dayCell = (day: number) => document.querySelector<HTMLElement>(`[data-ec-day="${new Date(2026, 10, day).getTime()}"]`)!;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const ms = this.dataset.ecDay;
      if (!ms) return new DOMRect(0, 0, 0, 0);
      const day = new Date(Number(ms));
      const idx = Math.round((day.getTime() - new Date(2026, 9, 25).getTime()) / 86_400_000);
      return new DOMRect((idx % 7) * 100, Math.floor(idx / 7) * 100, 100, 100);
    });
    try {
      renderPage();
      const at = (el: HTMLElement) => ({ clientX: Number(el.getBoundingClientRect().x) + 50, clientY: Number(el.getBoundingClientRect().y) + 50, pointerId: 1, button: 0 });
      const chip = screen.getByText('Pour slab').closest('button')!;
      fireEvent.pointerDown(chip, { ...at(dayCell(12)), pointerType: 'mouse' });
      await act(async () => { fireEvent.pointerMove(window, { ...at(dayCell(12)), clientX: at(dayCell(12)).clientX + 30, pointerId: 1 }); });
      await act(async () => { fireEvent.pointerMove(window, { ...at(dayCell(18)), pointerId: 1 }); });
      await act(async () => { fireEvent.pointerUp(window, { ...at(dayCell(18)), pointerId: 1 }); });

      const dialog = await screen.findByRole('dialog', { name: 'Move task due date?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move task' }));
      await waitFor(() => expect(moveTask).toHaveBeenCalledWith({
        task: expect.objectContaining({ id: 't1' }),
        patch: { end_date: '2026-11-18' },
      }));
      expect(await screen.findByRole('status')).toHaveTextContent(`Task due date updated Pour slab is now due ${formatDay('2026-11-18')}.`);
    } finally {
      rectSpy.mockRestore();
    }
  });
});

// Floor (all-screens/floor-tests/calendar.md items 2, 7-10): the toolbar navigates the period, and
// a chip is a doorway to its project — including for a read-only viewer (drag off, open still on).
// C5 (DS calendar #1 / #3): the calendar may not look complete when a read failed or when work
// without a due date exists — both are stated.
describe('Calendar — C5 unknown never shown as nothing', () => {
  beforeEach(() => {
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
  });

  it('a failed phase read is named with a retry, not painted as a calendar with no phases', async () => {
    calendarState.milestonesError = true;
    renderPage();
    expect(screen.getByText(/Phases could not be loaded/i)).toBeInTheDocument();
    expect(screen.queryByText('Handover')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calendarState.milestonesRefetch).toHaveBeenCalledTimes(1));
  });

  it('a failed project read is named too, and the phases stay on the calendar with their project (#2995)', () => {
    calendarState.milestonesError = false;
    calendarState.projectsError = true;
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30', projectName: 'Tower A' }];
    renderPage();
    expect(screen.getByText(/The project list could not be loaded/i)).toBeInTheDocument();
    expect(screen.queryByText(/Phases could not be loaded/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Handover'));
    expect(within(screen.getByRole('dialog')).getByText(/Tower A/)).toBeInTheDocument();
  });

  it('C13: the chip names whose task it is and marks one that is past its due date', () => {
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: 'u2', assignee_name: 'Sam Member', created_by: 'u1',
    }];
    calendarState.today = '2026-11-20';
    renderPage();
    const chip = screen.getByText('Pour slab').closest('button')!;
    expect(chip).toHaveAccessibleName(/Pour slab · Late 8 days · Tower A · Sam Member/);
    expect(within(chip).getByText('Late 8 days')).toBeInTheDocument();
  });
});

describe('Calendar — floor: toolbar and chip journeys (floor-tests/calendar.md 2, 7-10)', () => {
  beforeEach(() => {
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    calendarState.today = '2026-11-10';
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });

  const periodTitle = () => screen.getByTestId('work-calendar-toolbar').querySelector('h2')!;
  const chip = (text: string) => screen.getByText(text).closest('button')!;

  it('floor 2: Today / Previous / Next move the displayed period', async () => {
    renderPage();
    expect(periodTitle()).toHaveTextContent('November 2026');

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(periodTitle()).toHaveTextContent('December 2026'));

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(periodTitle()).toHaveTextContent('November 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(periodTitle()).toHaveTextContent('October 2026'));

    // Today is the org day (pinned to 10 Nov 2026 here), not the device clock.
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(periodTitle()).toHaveTextContent('November 2026'));
  });

  it('floor 7: a task chip opens a drawer, and Open task goes to the project Tasks route with ?open=', async () => {
    renderPage();
    fireEvent.click(chip('Pour slab'));
    expect(screen.getByTestId('location-probe').dataset.search).toBe('?date=2026-11-10');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Open task' }));
    const probe = screen.getByTestId('location-probe');
    expect(probe).toHaveTextContent('/projects/p1/tasks');
    expect(probe.dataset.search).toBe('?open=t1');
  });

  it('floor 8: a phase chip opens a drawer, and Open phase goes to the project timeline', async () => {
    renderPage();
    fireEvent.click(chip('Handover'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Open phase' }));
    const probe = screen.getByTestId('location-probe');
    expect(probe).toHaveTextContent('/projects/p1/tasks');
    // #3592: the address names the phase, so the timeline can bring it into view.
    expect(probe.dataset.search).toBe('?view=timeline&open=m1');
  });

  it('floor 9: a task with no project opens its drawer but has nowhere to go', async () => {
    calendarState.tasks = [{
      id: 't2', name: 'Book the crane', status: 'To Do', project_id: null, project_name: null,
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    renderPage();
    fireEvent.click(chip('Book the crane'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Open task' })).toBeNull();
    expect(screen.getByTestId('location-probe').dataset.search).toBe('?date=2026-11-10');
  });

  it('floor 10: a read-only viewer still opens a task (drag and the date move are what is denied)', async () => {
    may.mockReturnValue(false);
    renderPage();
    fireEvent.click(chip('Pour slab'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The task creator or a project manager can move it.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open task' }));
    expect(screen.getByTestId('location-probe').dataset.search).toBe('?open=t1');
  });
});

// Move 1 (judging calendar.md #1): an empty month says so in one line and links to where the plan
// is readable; a failed read says so with a Retry that re-runs the SAME read (no second request).
describe('Calendar — move 1: an empty month says so, a failed read retries', () => {
  beforeEach(() => {
    calendarState.tasks = [];
    calendarState.milestones = [];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    calendarState.today = '2026-11-10';
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });

  it('names the empty month and offers the list where every task lives', () => {
    renderPage();
    expect(screen.getByText('No tasks or phases in November 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Tasks' })).toHaveAttribute('href', '/my-tasks');
  });

  it('does not claim emptiness while the window read is still in flight', () => {
    calendarState.tasksFetching = true;
    renderPage();
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
  });

  it('does not claim emptiness when the phase read failed (that warning already speaks)', () => {
    calendarState.milestonesError = true;
    renderPage();
    expect(screen.getByText(/Phases could not be loaded/i)).toBeInTheDocument();
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
  });

  it('puts an icon on the phases-failed notice', () => {
    calendarState.milestonesError = true;
    renderPage();
    const notice = screen.getByText(/Phases could not be loaded/i).closest('div') as HTMLElement;
    expect(notice.querySelector('svg')).not.toBeNull();
  });

  it('on a phone hides the page title visually and puts the help beside the period', () => {
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q.includes('max-width: 639px'), media: q, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      renderPage();
      const h1 = screen.getByRole('heading', { level: 1 });
      expect(h1.querySelector('.sr-only')).not.toBeNull();
      expect(screen.getAllByRole('button', { name: /help|about/i }).length).toBeGreaterThan(0);
    } finally { window.matchMedia = original; }
  });

  it('shows nothing once the month holds an item', () => {
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    renderPage();
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
  });

  it('reads the visible window once on a normal load and adds no request', () => {
    renderPage();
    expect(taskWindowKeys().size).toBe(1);
    expect(calendarState.refetch).not.toHaveBeenCalled();
  });

  it('knows its month at the first draw, so the grid is never drawn empty first (#3785)', () => {
    renderPage();
    expect(calendarState.taskWindows[0]).not.toBeNull();
    expect(new Set(calendarState.taskWindows.map((w) => JSON.stringify(w))).size).toBe(1);
  });

  it('asks for milestones only inside the visible window, and only once the window is known', () => {
    renderPage();
    expect(new Set(calendarState.phaseWindows.map((w) => JSON.stringify(w)))).toEqual(new Set([JSON.stringify(calendarState.taskWindows.at(-1))]));
  });

  it('a failed read offers Retry, which re-runs the same read', () => {
    // The app's own order: the calendar mounts, reports its visible window (so the read is asked for
    // once), and only then does that read fail. Mounting straight into the error state would never
    // report a window — the error replaces the calendar — so the window is reported first.
    const { rerender } = renderPage();
    expect(taskWindowKeys().size).toBe(1);

    calendarState.tasksError = true;
    rerender(renderTree());
    expect(screen.getByText('The calendar could not be loaded.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(calendarState.refetch).toHaveBeenCalledTimes(1);
    // the retry re-runs the one read already asked for; it never opens a second window
    expect(taskWindowKeys().size).toBe(1);
  });
});

describe('Calendar scope and empty month', () => {
  beforeEach(() => {
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    calendarState.today = '2026-11-10';
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });

  it('lets a reader check which kinds of work appear in the calendar', () => {
    renderPage();
    const help = screen.getByRole('button', { name: 'About Calendar' });
    fireEvent.click(help);
    expect(screen.getByText(EXPLAINER)).toBeInTheDocument();
  });

  it('keeps the empty month line, its My Tasks link, and a 44px tap area that does not grow the line', () => {
    calendarState.tasks = [];
    calendarState.milestones = [];
    renderPage();
    expect(screen.getByText('No tasks or phases in November 2026')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'My Tasks' });
    expect(link).toHaveAttribute('href', '/my-tasks');
    // The shared tap-area pattern (index.css): `.touch-target` gives the ≥44px hit region on a
    // coarse pointer, `.touch-target-overlay` keeps its own box (and so the line's height) small.
    expect(link).toHaveClass('touch-target', 'touch-target-overlay');
  });
});

// Move 3 (judging calendar.md #3): the day number leads the cell (top-left, so position and reading
// order agree) and today is a ring around the number, exposed as the current date, not colour alone.
describe('Calendar — move 3: the day number leads the cell, today is marked', () => {
  beforeEach(() => {
    // the grid's own "today" reads the clock; pin it so the marker is deterministic
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 10, 9, 0, 0) });
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => { vi.useRealTimers(); });

  const cellFor = (day: number) =>
    document.querySelector<HTMLElement>(`[data-ec-day="${new Date(2026, 10, day).getTime()}"]`)!;
  const dayNumber = (day: number) =>
    cellFor(day).querySelector<HTMLElement>('[data-slot="event-calendar-month-day-number"]')!;

  it('puts the day number first in the cell, before the day it is', () => {
    renderPage();
    // the cell's content leads with a row whose first child is the day number
    expect(cellFor(12).firstElementChild?.firstElementChild).toBe(dayNumber(12).parentElement);
  });

  it('marks today as the current date on its day number', () => {
    renderPage();
    expect(cellFor(10)).toHaveAttribute('data-today');
    expect(dayNumber(10)).toHaveAttribute('aria-current', 'date');
    expect(dayNumber(11)).not.toHaveAttribute('aria-current');
  });

  it('draws today as the number on a filled primary disc (approved picture)', () => {
    renderPage();
    // The approved picture draws today as the number on a filled primary disc (it replaces the earlier
    // offset ring): colour is never the only signal, aria-current says it too.
    expect(dayNumber(10)).toHaveClass('bg-primary', 'text-primary-foreground');
    expect(dayNumber(11)).not.toHaveClass('bg-primary');
  });
});

// Phase retry (#3546 calendar row): the phase reads are a chain, so Retry re-runs only the leg that
// failed. A disabled milestone read (no project ids yet) is never run by hand, and a pending or failed
// phase read never shows the empty-month line.
describe('Calendar — phase retry re-runs only the failed leg', () => {
  beforeEach(() => {
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null,
    }];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }];
    calendarState.today = '2026-11-10';
    calendarState.projectsError = false;
    calendarState.milestonesError = false;
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });

  it('a failed project list retries only the project list, never the milestone read', () => {
    calendarState.projectsError = true;
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(calendarState.projectsRefetch).toHaveBeenCalledTimes(1);
    expect(calendarState.milestonesRefetch).not.toHaveBeenCalled();
    expect(calendarState.refetch).not.toHaveBeenCalled();
  });

  it('a failed milestone read retries only the milestone read', () => {
    calendarState.milestonesError = true;
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(calendarState.milestonesRefetch).toHaveBeenCalledTimes(1);
    expect(calendarState.projectsRefetch).not.toHaveBeenCalled();
    expect(calendarState.refetch).not.toHaveBeenCalled();
  });

  it.each(['projects', 'milestones'] as const)('keeps Retry focused when %s changes from error to pending', (leg) => {
    calendarState[`${leg}Error`] = true;
    const { rerender } = renderPage();
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    calendarState[`${leg}Error`] = false;
    calendarState[`${leg}Fetching`] = true;
    calendarState.milestonesLoading = true;
    rerender(renderTree());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(retry);
    expect(calendarState[`${leg}Refetch`]).toHaveBeenCalledTimes(1);
  });

  it('a second activation while the retry runs sends no extra request and keeps focus on Retry', () => {
    calendarState.projectsError = true;
    const { rerender } = renderPage();
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);

    calendarState.projectsFetching = true;
    rerender(renderTree());
    const during = screen.getByRole('button', { name: 'Retry' });
    expect(during).toBe(retry);
    expect(during).toHaveAttribute('aria-disabled', 'true');
    expect(during).toHaveAttribute('aria-busy', 'true');
    expect(document.activeElement).toBe(during);
    fireEvent.click(during);
    expect(calendarState.projectsRefetch).toHaveBeenCalledTimes(1);
    expect(calendarState.milestonesRefetch).not.toHaveBeenCalled();
  });

  it('a retry that is still pending never shows an empty month, and the working tasks stay visible', () => {
    calendarState.milestonesError = true;
    calendarState.tasks = [];
    calendarState.milestonesFetching = true;
    renderPage();
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
    expect(screen.getByText(/Phases could not be loaded/i)).toBeInTheDocument();
  });

  it('a milestone read still in flight never shows an empty month', () => {
    calendarState.tasks = [];
    calendarState.milestonesLoading = true;
    calendarState.milestonesFetching = true;
    renderPage();
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
  });

  it.each(['pending', 'error'])('never calls the agenda empty while phases are %s', (phase) => {
    calendarState.tasks = [];
    calendarState.milestonesError = phase === 'error';
    calendarState.milestonesLoading = phase === 'pending';
    calendarState.milestonesFetching = phase === 'pending';
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
    expect(screen.queryByText('Nothing due in this period')).not.toBeInTheDocument();
    if (phase === 'error') expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    else expect(screen.getByText('Loading events')).toBeInTheDocument();
  });

  it('reports an empty month when both window reads are empty, without waiting on the project list (#2995)', () => {
    calendarState.tasks = [];
    calendarState.milestones = [];
    calendarState.projectsFetching = true;
    renderPage();
    expect(screen.getByText('No tasks or phases in November 2026')).toBeInTheDocument();
  });
});


// #2556 / #3592: view, date and filters live in the address; the finding line counts late work in the
// shown period; filters narrow what is loaded; a date move reports a started and a done event.
describe('Calendar — approved redraw: address, finding line, filters, measurement', () => {
  const T = (o: Record<string, unknown>) => ({
    id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
    start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null, ...o,
  });
  beforeEach(() => {
    calendarState.tasks = [
      T({ id: 'a', name: 'Pour slab', end_date: '2026-11-03', assignee_id: 'u1', assignee_name: 'Rani P.' }),
      T({ id: 'b', name: 'Safety report', end_date: '2026-11-05', assignee_id: 'u2', assignee_name: 'Bayu S.', project_id: 'p2', project_name: 'Pipe A' }),
      T({ id: 'c', name: 'Send paint', end_date: '2026-11-20', assignee_id: 'u1', assignee_name: 'Rani P.' }),
    ];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Foundation', targetDate: '2026-11-04', done: false }];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    calendarState.today = '2026-11-10';
    resetReads();
    track.started.mockClear(); track.done.mockClear(); track.cancel.mockClear();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
    moveTask.mockReset().mockResolvedValue(undefined);
  });
  const search = () => screen.getByTestId('location-probe').dataset.search;

  it('counts late tasks and phases in the shown period, and the link opens the agenda filtered to late', async () => {
    renderPage();
    const finding = screen.getByTestId('calendar-finding');
    expect(finding).toHaveTextContent('2 tasks past due · 1 phase late in November');
    fireEvent.click(within(finding).getByRole('link', { name: 'See what is late' }));
    await waitFor(() => expect(search()).toContain('view=agenda'));
    expect(search()).toContain('late=1');
    expect(search()).toContain('date=2026-11-01');
    expect(screen.queryByText('Send paint')).toBeNull();
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
  });

  it('keeps the finding line out when nothing is late and claims lateness only from the org day', () => {
    calendarState.today = '2026-11-01';
    renderPage();
    expect(screen.queryByTestId('calendar-finding')).toBeNull();
  });

  it('reads view, date and filters from the address and falls back on a malformed value', () => {
    renderPage('/calendar?view=week&date=2026-11-10&scope=mine&late=1&project=p1');
    expect(screen.getByRole('tab', { name: 'Week' })).toHaveAttribute('aria-selected', 'true');
    renderPage('/calendar?view=bogus&date=not-a-date&project=%3Cscript%3E');
    expect(screen.getAllByRole('tab', { name: 'Month' }).some((tab) => tab.getAttribute('aria-selected') === 'true')).toBe(true);
  });

  it('writes a filter to the address, narrows the loaded work without a new read, and Back undoes it', async () => {
    const view = render(
      <MemoryRouter initialEntries={['/calendar?date=2026-11-10']}>
        <ToastProvider><LocationProbe /><CalendarPage /><BackButton /></ToastProvider>
      </MemoryRouter>,
    );
    const reads = taskWindowKeys().size;
    fireEvent.click(screen.getByRole('button', { name: 'Mine' }));
    await waitFor(() => expect(search()).toContain('scope=mine'));
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
    expect(screen.queryByText('Safety report')).toBeNull();
    expect(screen.queryByText('Foundation')).toBeNull();
    expect(taskWindowKeys().size).toBe(reads);
    fireEvent.click(screen.getByRole('button', { name: 'back' }));
    await waitFor(() => expect(search()).not.toContain('scope=mine'));
    expect(screen.getByText('Safety report')).toBeInTheDocument();
    view.unmount();
  });

  it('says what the filters hid when they leave the period empty, and Clear filters restores it', async () => {
    renderPage('/calendar?date=2026-11-10&scope=mine&project=p1');
    calendarState.tasks = calendarState.tasks.filter((t) => t.assignee_id !== 'u1');
    cleanup();
    renderPage('/calendar?date=2026-11-10&scope=mine&project=p1');
    const card = await screen.findByTestId('work-calendar-no-match');
    expect(card).toHaveTextContent('tasks of others are hidden');
    fireEvent.click(within(card).getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(search()).toBe('?date=2026-11-10'));
  });

  it('a date move from the drawer sends a started and a done event through the job helpers', async () => {
    renderPage();
    fireEvent.click(screen.getByText('Pour slab').closest('button')!);
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText('Move the due date to');
    fireEvent.change(input, { target: { value: '2026-11-18' } });
    fireEvent.blur(input);
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Move to / }));
    await waitFor(() => expect(moveTask).toHaveBeenCalledWith({ task: expect.objectContaining({ id: 'a' }), patch: { end_date: '2026-11-18' } }));
    await waitFor(() => expect(track.done).toHaveBeenCalledWith('PM-9'));
    expect(track.started).toHaveBeenCalledWith('PM-9');
  });

  it('a failed move starts no done event and clears the open start', async () => {
    moveTask.mockRejectedValue(new Error('nope'));
    renderPage();
    fireEvent.click(screen.getByText('Pour slab').closest('button')!);
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText('Move the due date to');
    fireEvent.change(input, { target: { value: '2026-11-18' } });
    fireEvent.blur(input);
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Move to / }));
    await waitFor(() => expect(track.cancel).toHaveBeenCalledWith('PM-9'));
    expect(track.done).not.toHaveBeenCalled();
  });

  it('reads once: month to week to day and back asks for one tasks read and one phase dates read; a new month asks for one more', async () => {
    renderPage();
    const reads = () => ({
      tasks: taskWindowKeys().size,
      phases: new Set(calendarState.phaseWindows.map((w) => `${w.from}..${w.to}`)).size,
    });
    expect(reads()).toEqual({ tasks: 1, phases: 1 });
    for (const name of ['Week', 'Day', 'Month']) fireEvent.click(screen.getByRole('tab', { name }));
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(search()).toContain('date=2026-11-17'));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(reads()).toEqual({ tasks: 1, phases: 1 });
    fireEvent.click(screen.getByRole('tab', { name: 'Month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(reads()).toEqual({ tasks: 2, phases: 2 }));
  });
});

// #3592: the way to a phase and back, on a phone and with the keyboard.
describe('Calendar — #3592 to a phase and back', () => {
  let original: typeof window.matchMedia;
  const asPhone = () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('max-width: 639px'), media: q, addEventListener: () => {}, removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  };
  beforeEach(() => {
    original = window.matchMedia;
    calendarState.tasks = [{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-10-05', assignee_id: null, assignee_name: null, created_by: null,
    }];
    calendarState.milestones = [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-10-14' }];
    calendarState.milestonesError = false;
    calendarState.projectsError = false;
    calendarState.today = '2026-11-10';
    resetReads();
    HTMLElement.prototype.scrollTo = vi.fn();
    may.mockReturnValue(true);
  });
  afterEach(() => { window.matchMedia = original; });

  const renderJourney = (url: string) => render(
    <MemoryRouter initialEntries={[url]}>
      <ToastProvider>
        <LocationProbe />
        <Routes>
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="*" element={<BackButton />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
  const openPhase = async () => {
    fireEvent.click(screen.getByText('Handover').closest('button')!);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Open phase' }));
  };

  it('on a phone, Open phase goes to the project Overview and names the phase', async () => {
    asPhone();
    renderJourney('/calendar?date=2026-10-01');
    await openPhase();
    const probe = screen.getByTestId('location-probe');
    expect(probe.textContent).toBe('/projects/p1');
    expect(probe.dataset.search).toBe('?open=m1');
  });

  it.each(['agenda', 'month'])('on a phone, Back shows the day the person chose in the %s', async (view) => {
    asPhone();
    renderJourney(`/calendar?date=2026-10-01&view=${view}`);
    // The agenda's strip shows the week of 5 October; the month shows every day.
    const name = view === 'agenda' ? /^Thursday, 8 October/ : /^Wednesday, 14 October/;
    fireEvent.click(screen.getByRole('button', { name }));
    const chosen = () => screen.getByRole('button', { pressed: true, name });
    expect(chosen()).toBeInTheDocument();
    await openPhase();
    fireEvent.click(await screen.findByRole('button', { name: 'back' }));
    expect(chosen()).toBeInTheDocument();
  });

  it('choosing a day adds no step to Back, and another month forgets the day', async () => {
    asPhone();
    calendarState.tasks = [{ ...calendarState.tasks[0], end_date: '2026-11-12' }];
    renderJourney('/calendar?date=2026-10-01&view=month');
    fireEvent.click(screen.getByRole('button', { name: /^Wednesday, 14 October/ }));
    expect(screen.getByTestId('location-probe').dataset.search).toContain('day=2026-10-14');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('location-probe').dataset.search).not.toContain('day=');
    expect(screen.getByRole('button', { pressed: true, name: /^Tuesday, 10 November/ })).toBeInTheDocument();
  });

  it.each([['desktop', false], ['phone', true]])('on a %s, Back returns the focus to the phase that was opened, once', async (_name, phone) => {
    if (phone) asPhone();
    renderJourney('/calendar?date=2026-10-01');
    await openPhase();
    fireEvent.click(await screen.findByRole('button', { name: 'back' }));
    await waitFor(() => expect(screen.getByText('Handover').closest('button')).toHaveFocus());
  });

  it('Back shows a late phase that was behind "more late" and gives it the focus', async () => {
    asPhone();
    calendarState.milestones = [
      { id: 'm2', projectId: 'p1', name: 'Survey', targetDate: '2026-10-02', done: false },
      { id: 'm3', projectId: 'p1', name: 'Design', targetDate: '2026-10-03', done: false },
      { id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-10-14', done: false },
    ];
    renderJourney('/calendar?date=2026-10-01');
    fireEvent.click(screen.getByRole('button', { name: /more late/ }));
    await openPhase();
    fireEvent.click(await screen.findByRole('button', { name: 'back' }));
    await waitFor(() => expect(screen.getByText('Handover').closest('button')).toHaveFocus());
  });

  it('Back to a phase inside "+N more" gives the focus to that day\'s more button', async () => {
    calendarState.tasks = [];
    calendarState.milestones = ['Alpha', 'Beta', 'Handover'].map((name, i) => ({ id: name === 'Handover' ? 'm1' : `a${i}`, projectId: 'p1', name, targetDate: '2026-10-14' }));
    renderJourney('/calendar?date=2026-10-01');
    const more = () => document.querySelector<HTMLElement>('[data-slot=event-calendar-more]')!;
    fireEvent.click(more());
    await screen.findByText('Handover');
    await openPhase();
    fireEvent.click(await screen.findByRole('button', { name: 'back' }));
    await waitFor(() => expect(more()).toHaveFocus());
  });
});
