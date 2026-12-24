import React from 'react';
import { setActiveLocale, resetActiveLocale } from '@/src/lib/locale/activeLocale';
import { describe, expect, it, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { WorkCalendar } from './WorkCalendar';
import enCalendar from '../../../public/locales/en/calendar.json';
import idCalendar from '../../../public/locales/id/calendar.json';
import type { WorkTask } from '@/src/lib/calendar/workCalendar';
import { formatDay } from '@/src/lib/format';

const task = (o: Partial<WorkTask> = {}): WorkTask => ({
  id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
  start_date: null, end_date: '2026-11-12', assignee_id: null, created_by: null, ...o,
});
const milestone = { id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' };

const dayCell = (y: number, m: number, d: number) =>
  document.querySelector<HTMLElement>(`[data-ec-day="${new Date(y, m, d).getTime()}"]`)!;

// An item sits inside its own day cell: read the day off the cell that holds the chip.
const chipOf = (title: string) => screen.getByText(title).closest('button')!;
const dayOf = (title: string): Date => new Date(Number(chipOf(title).closest<HTMLElement>('[data-ec-day]')!.dataset.ecDay));

beforeAll(() => { i18next.addResourceBundle('en', 'calendar', enCalendar, true, true); });

// jsdom has no layout: lay the month cells out on a 7-column grid so the drag engine can hit-test.
let rectSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  // jsdom has no Element.scrollTo (the time grid scrolls to "now" on mount)
  HTMLElement.prototype.scrollTo = vi.fn();
  rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const ms = this.dataset.ecDay;
    if (!ms) return new DOMRect(0, 0, 0, 0);
    const day = new Date(Number(ms));
    // Sunday-first grid anchored on 2026-11-01 (a Sunday) -> col = weekday, row = week index
    const idx = Math.round((day.getTime() - new Date(2026, 9, 25).getTime()) / 86_400_000);
    return new DOMRect((idx % 7) * 100, Math.floor(idx / 7) * 100, 100, 100);
  });
});
afterEach(() => { rectSpy.mockRestore(); vi.restoreAllMocks(); });

const renderCal = (over: Partial<React.ComponentProps<typeof WorkCalendar>> = {}) => {
  const props = {
    tasks: [task()], milestones: [milestone], canMoveTask: () => true,
    onMoveTask: vi.fn().mockResolvedValue(undefined), initialDate: new Date(2026, 10, 10), ...over,
  };
  return { ...render(<WorkCalendar {...props} />), props };
};

describe('WorkCalendar (#1982)', () => {
  it('shows a task on its due date and a milestone on its target date', () => {
    renderCal();
    expect(dayOf('Pour slab')).toEqual(new Date(2026, 10, 12));
    expect(dayOf('Handover')).toEqual(new Date(2026, 10, 30));
  });

  it('switches between month, week, day and agenda', () => {
    renderCal();
    for (const name of ['Week', 'Day', 'Agenda', 'Month']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
    }
  });

  it('lists the due task in the agenda view', () => {
    renderCal({ initialDate: new Date(2026, 10, 12) });
    fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
  });

  it('puts the name first and the project muted under it on the cross-project view', () => {
    renderCal({ withProject: true });
    const chip = chipOf('Pour slab');
    expect(chip.textContent).toBe('Pour slabTower A');
    expect(chip).toHaveClass('bg-muted');
  });

  it('outlines a phase and marks it "Phase" with no colour legend', () => {
    renderCal({ withProject: true, projectName: () => 'Tower A' });
    const chip = chipOf('Handover');
    expect(chip.textContent).toBe('HandoverPhase · Tower A');
    expect(chip).toHaveClass('inset-ring-input-subtle');
  });

  it('uses localized kind labels in event accessible names', async () => {
    const originalLanguage = i18next.language;
    i18next.addResourceBundle('en', 'calendar', enCalendar, true, true);
    i18next.addResourceBundle('id', 'calendar', idCalendar, true, true);
    await act(async () => { await i18next.changeLanguage('en'); });
    try {
      renderCal();
      expect(screen.getByRole('button', { name: /Task, Pour slab/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Phase, Handover/ })).toBeInTheDocument();

      await act(async () => { await i18next.changeLanguage('id'); });
      expect(screen.getByRole('button', { name: /Tugas, Pour slab/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Fase, Handover/ })).toBeInTheDocument();
    } finally {
      await act(async () => { await i18next.changeLanguage(originalLanguage); });
    }
  });

  const drag = async (from: HTMLElement, to: HTMLElement) => {
    const at = (el: HTMLElement) => ({ clientX: Number(el.getBoundingClientRect().x) + 50, clientY: Number(el.getBoundingClientRect().y) + 50, pointerId: 1, button: 0 });
    const chip = chipOf('Pour slab');
    fireEvent.pointerDown(chip, { ...at(from), pointerType: 'mouse' });
    await act(async () => { fireEvent.pointerMove(window, { ...at(from), clientX: at(from).clientX + 30, pointerId: 1 }); });
    await act(async () => { fireEvent.pointerMove(window, { ...at(to), pointerId: 1 }); });
    await act(async () => { fireEvent.pointerUp(window, { ...at(to), pointerId: 1 }); });
  };

  it('C2 Calendar.tsx:60-69 (AC-1982-drag) confirms the new due date before saving a dragged task', async () => {
    const { props } = renderCal({ tasks: [task({ start_date: '2026-11-08' })] });
    await drag(dayCell(2026, 10, 12), dayCell(2026, 10, 18));
    const dialog = await screen.findByRole('dialog', { name: 'Move task due date?' });
    expect(dialog).toHaveTextContent('Pour slab');
    expect(dialog).toHaveTextContent(formatDay('2026-11-08'));
    expect(dialog).toHaveTextContent(formatDay('2026-11-12'));
    expect(dialog).toHaveTextContent(formatDay('2026-11-14'));
    expect(dialog).toHaveTextContent(formatDay('2026-11-18'));
    expect(props.onMoveTask).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move task' }));
      await Promise.resolve();
    });
    expect(props.onMoveTask).toHaveBeenCalledTimes(1);
    expect(props.onMoveTask).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), {
      start_date: '2026-11-14',
      end_date: '2026-11-18',
    });
    expect(dayOf('Pour slab')).toEqual(new Date(2026, 10, 18));
  });

  it('puts the task back and reports the error when the save fails', async () => {
    const onMoveError = vi.fn();
    const err = new Error('nope');
    renderCal({ onMoveTask: vi.fn().mockRejectedValue(err), onMoveError });
    await drag(dayCell(2026, 10, 12), dayCell(2026, 10, 18));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Move task due date?' })).getByRole('button', { name: 'Move task' }));
    await act(async () => { await Promise.resolve(); });
    expect(onMoveError).toHaveBeenCalledWith(err, expect.objectContaining({ id: 't1' }));
    expect(dayOf('Pour slab')).toEqual(new Date(2026, 10, 12));
  });

  it('keeps the original due date when the viewer cancels a proposed move', async () => {
    const { props } = renderCal();
    await drag(dayCell(2026, 10, 12), dayCell(2026, 10, 18));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Move task due date?' })).getByRole('button', { name: 'Cancel' }));
    expect(props.onMoveTask).not.toHaveBeenCalled();
    expect(dayOf('Pour slab')).toEqual(new Date(2026, 10, 12));
  });

  it('AC-1982-readonly: a task the viewer may not edit cannot be dragged', async () => {
    const { props } = renderCal({ canMoveTask: () => false });
    await drag(dayCell(2026, 10, 12), dayCell(2026, 10, 18));
    expect(props.onMoveTask).not.toHaveBeenCalled();
    expect(dayOf('Pour slab')).toEqual(new Date(2026, 10, 12));
  });

  it('never drags a milestone', async () => {
    const { props } = renderCal();
    const chip = chipOf('Handover');
    fireEvent.pointerDown(chip, { clientX: 650, clientY: 450, pointerId: 1, button: 0, pointerType: 'mouse' });
    await act(async () => { fireEvent.pointerMove(window, { clientX: 150, clientY: 150, pointerId: 1 }); });
    await act(async () => { fireEvent.pointerUp(window, { clientX: 150, clientY: 150, pointerId: 1 }); });
    expect(props.onMoveTask).not.toHaveBeenCalled();
  });

  it('opens an item on click', () => {
    const onOpenItem = vi.fn();
    renderCal({ onOpenItem });
    // the calendar swallows clicks within 250ms of a drag ending (earlier tests drag)
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000);
    fireEvent.click(chipOf('Pour slab'));
    expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ kind: 'task', id: 't1' }));
  });

  it('toolbar speaks Indonesian from the calendar namespace', async () => {
    i18next.addResourceBundle('id', 'calendar', idCalendar, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    try {
      renderCal();
      expect(screen.getByRole('button', { name: 'Hari ini' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Sebelumnya' })).toBeTruthy();
    } finally {
      await act(async () => { await i18next.changeLanguage('en'); });
    }
  });

  it('narrows the real weekend days, not the last two columns', async () => {
    const cols = (c: HTMLElement) => (c.querySelector('[style*="--ec-work-cols"]') as HTMLElement).style.getPropertyValue('--ec-work-cols').split(' ');
    const { container } = renderCal();
    // English starts on Sunday: Sunday and Saturday are the first and last columns.
    expect(cols(container).map((c) => c.includes('.72'))).toEqual([true, false, false, false, false, false, true]);
    setActiveLocale({ locale: 'id-ID', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    try {
      const idr = renderCal();
      // Indonesian starts on Monday: Saturday and Sunday are the last two columns.
      expect(cols(idr.container).map((c) => c.includes('.72'))).toEqual([false, false, false, false, false, true, true]);
    } finally {
      resetActiveLocale();
    }
  });
});

// The project Tasks tab renders this same calendar, so the two ruled screen notes (the scope line and
// the empty-month line) are opt-in: a host that passes nothing keeps exactly today's grid.
describe('WorkCalendar — ruled screen notes are opt-in', () => {
  it('states the empty month and shows the host action when the host opts in', () => {
    renderCal({ tasks: [], milestones: [], emptyMonth: { action: <a href="/my-tasks">My Tasks</a> } });
    expect(screen.getByText('No tasks or phases in November 2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Tasks' })).toHaveAttribute('href', '/my-tasks');
  });

  it('says nothing about an empty month when the host does not opt in', () => {
    renderCal({ tasks: [], milestones: [] });
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
  });

  it('waits while the host says the window read is in flight', () => {
    renderCal({ tasks: [], milestones: [], emptyMonth: { pending: true } });
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
  });

  it('leaves the empty period to the agenda’s own sentence', () => {
    renderCal({ tasks: [], milestones: [], emptyMonth: {} });
    fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
    expect(screen.queryByText(/No tasks or phases in/)).not.toBeInTheDocument();
    expect(screen.getByText('Nothing due in this period')).toBeInTheDocument();
  });

  it('shows the one explanatory line the host supplies, inside the toolbar', () => {
    renderCal({ scopeNote: 'Shows tasks and phases that have a date. Meetings are not shown.' });
    const toolbar = screen.getByTestId('work-calendar-toolbar');
    expect(within(toolbar).getByText('Shows tasks and phases that have a date. Meetings are not shown.')).toBeInTheDocument();
  });

  it('adds no explanatory line of its own', () => {
    renderCal();
    expect(screen.queryByText(/Meetings are not shown/)).not.toBeInTheDocument();
  });
});


// #2556 / #3592: the approved redraw. Each block below is one row of the calendar rules.
describe('WorkCalendar — approved redraw', () => {
  const user = userEvent.setup();
  const late = task({ id: 'l1', name: 'Check drawing', end_date: '2026-11-03', assignee_id: 'u1', assignee_name: 'Rani P.', start_date: '2026-10-28' });
  const asked = () => vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000);

  it('says how many days an item is late, in the org day passed in, not the device clock', () => {
    renderCal({ tasks: [late], today: '2026-11-10' });
    expect(within(chipOf('Check drawing')).getByText('Late 7 days')).toBeInTheDocument();
  });

  it('claims no lateness for a finished task or without an org day', () => {
    renderCal({ tasks: [{ ...late, status: 'Done' }], today: '2026-11-10' });
    expect(screen.queryByText(/Late \d+ days/)).not.toBeInTheDocument();
  });

  it('shows two items on a busy day, then "+1 more" that opens the whole day', async () => {
    const busy = ['A one', 'B two', 'C three'].map((name, i) => task({ id: `b${i}`, name, end_date: '2026-11-12' }));
    renderCal({ tasks: busy, milestones: [] });
    const cell = dayCell(2026, 10, 12);
    expect(within(cell).getAllByRole('button').filter((b) => b.dataset.slot === 'event-calendar-event')).toHaveLength(2);
    await user.click(within(cell).getByText('+1 more'));
    const list = await screen.findByRole('dialog');
    expect(within(list).getByText(/3 tasks/)).toBeInTheDocument();
    expect(within(list).getByText('C three')).toBeInTheDocument();
  });

  it('week and day are columns of whole-day items with no hours', () => {
    renderCal({ initialDate: new Date(2026, 10, 12) });
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
    expect(document.querySelector('[data-slot=event-calendar-time-grid]')).toBeNull();
    expect(screen.queryByText(/^\d{1,2}:00|^\d{1,2} (AM|PM)$/)).toBeNull();
    expect(dayOf('Pour slab')).toEqual(new Date(2026, 10, 12));
    fireEvent.click(screen.getByRole('tab', { name: 'Day' }));
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
  });

  it('a task can still be dragged to another day in the week view', async () => {
    const { props } = renderCal({ initialDate: new Date(2026, 10, 12) });
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    const at = (cell: HTMLElement, dx = 0) => ({ clientX: cell.getBoundingClientRect().x + 50 + dx, clientY: cell.getBoundingClientRect().y + 50, pointerId: 1, button: 0 });
    const from = dayCell(2026, 10, 12);
    const to = dayCell(2026, 10, 14);
    fireEvent.pointerDown(chipOf('Pour slab'), { ...at(from), pointerType: 'mouse' });
    await act(async () => { fireEvent.pointerMove(window, { ...at(from, 30), pointerId: 1 }); });
    await act(async () => { fireEvent.pointerMove(window, { ...at(to), pointerId: 1 }); });
    await act(async () => { fireEvent.pointerUp(window, { ...at(to), pointerId: 1 }); });
    const dialog = await screen.findByRole('dialog', { name: 'Move task due date?' });
    expect(dialog).toHaveTextContent(formatDay('2026-11-14'));
    expect(props.onMoveTask).not.toHaveBeenCalled();
  });

  it('opens an item in a drawer with its facts, and the date move saves through onMoveTask', async () => {
    asked();
    const onOpenItem = vi.fn();
    const onMoveIntent = vi.fn();
    const onMoveSettled = vi.fn();
    const { props } = renderCal({ tasks: [late], drawer: true, today: '2026-11-10', onOpenItem, onMoveIntent, onMoveSettled });
    const opener = chipOf('Check drawing');
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Rani P.')).toBeInTheDocument();
    expect(within(dialog).getByText('Late 7 days')).toBeInTheDocument();
    expect(onOpenItem).not.toHaveBeenCalled();
    const input = within(dialog).getByLabelText('Move the due date to');
    await user.clear(input);
    await user.type(input, '20 Nov 2026');
    await user.tab();
    expect(within(dialog).getByText(/Later by 17 days\. The start stays/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: `Move to ${formatDay('2026-11-20')}` }));
    await waitFor(() => expect(props.onMoveTask).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1' }), { end_date: '2026-11-20' }));
    expect(onMoveIntent).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onMoveSettled).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1' }), 'saved'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(chipOf('Check drawing')));
    expect(dayOf('Check drawing')).toEqual(new Date(2026, 10, 20));
    void opener;
  });

  it('shows the phase the task belongs to in the drawer', async () => {
    asked();
    renderCal({ tasks: [{ ...late, milestone_name: 'Foundation' }], drawer: true });
    fireEvent.click(chipOf('Check drawing'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Foundation')).toBeInTheDocument();
  });

  it('keeps the start date out of the move and refuses a due date before it', async () => {
    asked();
    renderCal({ tasks: [late], drawer: true });
    fireEvent.click(chipOf('Check drawing'));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText('Move the due date to');
    await user.clear(input);
    await user.type(input, '27 Oct 2026');
    await user.tab();
    expect(within(dialog).getByText(/cannot be before the start/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Move' })).toBeDisabled();
  });

  it('names who can move the date when the viewer cannot, and shows no date field', async () => {
    asked();
    renderCal({ tasks: [late], drawer: true, canMoveTask: () => false });
    fireEvent.click(chipOf('Check drawing'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The task creator or a project manager can move it.')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Move the due date to')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Open task' })).toBeInTheDocument();
  });

  it('opens the project item from the drawer, and a phase gets "Open phase" and no date move', async () => {
    asked();
    const onOpenItem = vi.fn();
    renderCal({ drawer: true, onOpenItem });
    fireEvent.click(chipOf('Handover'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Move the due date to')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Open phase' }));
    expect(onOpenItem).toHaveBeenCalledWith(expect.objectContaining({ kind: 'milestone', id: 'm1' }));
  });

  describe('workload line (#3592)', () => {
    const other = task({ id: 'o1', name: 'Recount concrete', end_date: '2026-11-19', assignee_id: 'u1', assignee_name: 'Rani P.' });
    const open = async (extra: Partial<React.ComponentProps<typeof WorkCalendar>> = {}) => {
      asked();
      renderCal({ tasks: [late, other], drawer: true, onWindowChange: undefined, ...extra });
      fireEvent.click(chipOf('Check drawing'));
      const dialog = await screen.findByRole('dialog');
      const input = within(dialog).getByLabelText('Move the due date to');
      await user.clear(input);
      await user.type(input, '18 Nov 2026');
      await user.tab();
      return dialog;
    };
    it('lists the assignee\'s other open tasks in the target week from loaded tasks', async () => {
      const dialog = await open();
      expect(within(dialog).getByTestId('work-drawer-workload')).toHaveTextContent(`Rani P. also has 1 task that week: Recount concrete, ${formatDay('2026-11-19')}.`);
    });
    it('is absent when the target week is outside the loaded window, and never claims spare capacity', async () => {
      asked();
      renderCal({ tasks: [late, other], drawer: true });
      fireEvent.click(chipOf('Check drawing'));
      const dialog = await screen.findByRole('dialog');
      const input = within(dialog).getByLabelText('Move the due date to');
      await user.clear(input);
      await user.type(input, '20 Jan 2027');
      await user.tab();
      expect(within(dialog).queryByTestId('work-drawer-workload')).toBeNull();
      expect(dialog.textContent).not.toMatch(/free|spare|capacity/i);
    });
  });

  it('shows the filters in the toolbar and reports each change', async () => {
    const f = { scope: 'all' as const, onScope: vi.fn(), projects: [{ value: 'p1', label: 'Tower A' }], project: '', onProject: vi.fn(), late: true, onLate: vi.fn(), shownCount: 4, active: true, onClear: vi.fn() };
    renderCal({ filters: f });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the late filter' }));
    expect(f.onLate).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Mine' }));
    expect(f.onScope).toHaveBeenCalledWith('mine');
  });

  it('says what the filters hid and offers to clear them', () => {
    const onClear = vi.fn();
    renderCal({ tasks: [], milestones: [], emptyMonth: {}, noMatch: { title: 'Nothing of yours in November', sub: '2 tasks of others are hidden.', onClear } });
    expect(screen.getByText('Nothing of yours in November')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
  });

  it('points at the nearest loaded item when the month is empty', () => {
    const onWindowChange = vi.fn();
    renderCal({ tasks: [task({ id: 'far', name: 'Far task', end_date: '2026-08-02' })], milestones: [], initialDate: new Date(2026, 10, 10), emptyMonth: {}, onWindowChange });
    expect(screen.getByText(`Nearest: Far task, ${formatDay('2026-08-02')}.`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Go to ${formatDay('2026-08-02')}` })).toBeInTheDocument();
  });

  it('lets the host keep view and date in its address, and loads the month grid in every view', () => {
    const onWindowChange = vi.fn();
    const onViewChange = vi.fn();
    const onDateChange = vi.fn();
    const { rerender, props } = renderCal({ view: 'week', date: new Date(2026, 10, 12), onWindowChange, onViewChange, onDateChange });
    const grid = { from: '2026-11-01', to: '2026-12-06' };
    expect(onWindowChange).toHaveBeenLastCalledWith(grid);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onDateChange).toHaveBeenLastCalledWith(new Date(2026, 10, 19));
    // another week of the same month: the same window, nothing new to read
    rerender(<WorkCalendar {...props} view="week" date={new Date(2026, 10, 19)} onWindowChange={onWindowChange} />);
    rerender(<WorkCalendar {...props} view="day" date={new Date(2026, 10, 20)} onWindowChange={onWindowChange} />);
    rerender(<WorkCalendar {...props} view="month" date={new Date(2026, 10, 20)} onWindowChange={onWindowChange} />);
    expect(new Set(onWindowChange.mock.calls.map(([w]) => `${w.from}..${w.to}`))).toEqual(new Set(['2026-11-01..2026-12-06']));
    // another month: one new window
    rerender(<WorkCalendar {...props} view="month" date={new Date(2026, 11, 2)} onWindowChange={onWindowChange} />);
    expect(onWindowChange).toHaveBeenLastCalledWith({ from: '2026-11-29', to: '2027-01-03' });
    fireEvent.click(screen.getByRole('tab', { name: 'Day' }));
    expect(onViewChange).toHaveBeenLastCalledWith('day');
  });

  it('the agenda is a month: Next goes a month on', () => {
    const onDateChange = vi.fn();
    renderCal({ view: 'agenda', date: new Date(2026, 10, 12), onDateChange });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onDateChange).toHaveBeenLastCalledWith(new Date(2026, 11, 1));
  });
});

describe('WorkCalendar — phone', () => {
  const user = userEvent.setup();
  let original: typeof window.matchMedia;
  beforeEach(() => {
    original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => { window.matchMedia = original; });
  const lateTasks = [
    task({ id: 'l1', name: 'Check drawing', end_date: '2026-11-03' }),
    task({ id: 'l2', name: 'Safety report', end_date: '2026-11-05' }),
    task({ id: 'l3', name: 'Close defects', end_date: '2026-11-06' }),
    task({ id: 'n1', name: 'Send paint', end_date: '2026-11-10' }),
  ];
  const filters = { scope: 'all' as const, onScope: vi.fn(), projects: [{ value: 'p1', label: 'Tower A' }], project: '', onProject: vi.fn(), late: false, onLate: vi.fn(), shownCount: 16, active: false, onClear: vi.fn() };

  it('opens on the agenda with the late group on top, two rows and a link for the rest', async () => {
    renderCal({ tasks: lateTasks, milestones: [], today: '2026-11-10', initialDate: new Date(2026, 10, 10) });
    const late = screen.getByRole('region', { name: 'Late' });
    expect(within(late).getAllByRole('button').filter((b) => b.dataset.slot === 'work-agenda-row')).toHaveLength(2);
    expect(within(late).getByText('Late 7 days', { exact: false })).toBeInTheDocument();
    await user.click(within(late).getByRole('button', { name: '1 more late' }));
    expect(within(late).getByText('Close defects')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Today, / })).toHaveTextContent('Send paint');
  });

  it('holds project, mine and late only in a filter sheet with 44px targets', async () => {
    renderCal({ tasks: lateTasks, milestones: [], filters, today: '2026-11-10' });
    expect(screen.getByRole('button', { name: 'Today' })).toHaveClass('min-h-11');
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = await screen.findByRole('dialog', { name: 'Filter' });
    expect(within(sheet).getByRole('button', { name: 'Mine' })).toBeInTheDocument();
    await user.click(within(sheet).getByRole('checkbox', { name: 'Late only' }));
    expect(filters.onLate).toHaveBeenCalledWith(true);
    expect(within(sheet).getByRole('button', { name: 'Show 16' })).toBeInTheDocument();
  });

  it('month shows marks and the chosen day\'s list', async () => {
    renderCal({ tasks: lateTasks, milestones: [], today: '2026-11-10', initialDate: new Date(2026, 10, 10), view: 'month' });
    const day = screen.getByRole('button', { name: /Tuesday, 10 November 2026/ });
    expect(day).toHaveAttribute('aria-pressed', 'true');
    expect(day.querySelector('i')).not.toBeNull();
    expect(screen.getByText('Send paint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Tuesday, 3 November 2026/ }));
    expect(screen.getByText('Check drawing')).toBeInTheDocument();
    expect(screen.queryByText('Send paint')).toBeNull();
  });
});
