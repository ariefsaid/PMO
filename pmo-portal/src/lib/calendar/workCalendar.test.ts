import { describe, expect, it } from 'vitest';
import { id as idLocale } from 'date-fns/locale/id';
import { periodName, periodRange, parseWorkView, parseWorkDate, loadWindowFor, toWorkEvents, movedTaskDates, windowForRange, daysLate, countLate, otherTasksInWeek, nearestOutside, dueDateMove, type WorkTask } from './workCalendar';

const late = (days: number) => `Late ${days} days`;

const task = (o: Partial<WorkTask> = {}): WorkTask => ({
  id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
  start_date: null, end_date: '2026-11-12', assignee_id: null, assignee_name: null, created_by: null, ...o,
});

describe('toWorkEvents (#1982)', () => {
  it('places a task on its due date as a one-day all-day event', () => {
    const [ev] = toWorkEvents([task()], []);
    expect(ev.allDay).toBe(true);
    expect(ev.start).toEqual(new Date(2026, 10, 12));
    expect(ev.end).toEqual(new Date(2026, 10, 13));
    expect(ev.data).toMatchObject({ kind: 'task', id: 't1', projectId: 'p1' });
  });  it('places a milestone on its target date, read-only', () => {
    const [ev] = toWorkEvents([], [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }]);
    expect(ev.start).toEqual(new Date(2026, 10, 30));
    expect(ev.readOnly).toBe(true);
    expect(ev.data).toMatchObject({ kind: 'milestone', id: 'm1' });
  });
  it('marks a task draggable only when the caller allows it', () => {
    const [yes] = toWorkEvents([task()], [], () => true);
    const [no] = toWorkEvents([task()], [], () => false);
    expect(yes.readOnly).toBe(false);
    expect(no.readOnly).toBe(true);
  });
  it('puts the name first and the project after it when asked (cross-project view)', () => {
    const [ev] = toWorkEvents([task()], [], () => true, { withProject: true });
    expect(ev.title).toBe('Pour slab · Tower A');
  });
});

// C13 (DS calendar #4): a chip carries the facts its own record holds — whose task it is, and
// whether it is already past its due date. `today` is passed by the page (the org day), so this
// module stays clock-free and testable.
describe('toWorkEvents — C13 chip facts (DS calendar #4)', () => {
  it('names the assignee on the task chip', () => {
    const [ev] = toWorkEvents([task({ assignee_name: 'Sam Member' })], []);
    expect(ev.title).toBe('Pour slab · Sam Member');
  });

  it('keeps the name first, then the project, and puts the assignee last', () => {
    const [ev] = toWorkEvents([task({ assignee_name: 'Sam Member' })], [], () => false, { withProject: true });
    expect(ev.title).toBe('Pour slab · Tower A · Sam Member');
  });

  it('says how many days a task is late, from the org day passed in', () => {
    const [ev] = toWorkEvents([task()], [], () => false, { today: '2026-11-20', late });
    expect(ev.title).toBe('Pour slab · Late 8 days');
    expect(ev.data).toMatchObject({ kind: 'task', lateDays: 8, done: false });
  });

  it('does not call a task due today late', () => {
    const [ev] = toWorkEvents([task()], [], () => false, { today: '2026-11-12', late });
    expect(ev.title).toBe('Pour slab');
    expect(ev.data).toMatchObject({ lateDays: null });
  });

  it('never calls a finished task late', () => {
    const [ev] = toWorkEvents([task({ status: 'Done' })], [], () => false, { today: '2026-11-20', late });
    expect(ev.data).toMatchObject({ lateDays: null, done: true });
  });

  it('claims no lateness without an org day', () => {
    const [ev] = toWorkEvents([task()], [], () => false, { late });
    expect(ev.data).toMatchObject({ lateDays: null });
  });

  it('leaves a phase without owner words and names its project from the project lookup', () => {
    const [ev] = toWorkEvents([], [{ id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' }], () => false, { today: '2026-12-31', late, projectName: () => 'Tower A', withProject: true });
    expect(ev.title).toBe('Handover · Tower A');
    expect(ev.data).toMatchObject({ kind: 'milestone', projectName: 'Tower A', assigneeName: null });
  });

  it('calls a phase late only when its row says it is unfinished (unknown claims nothing)', () => {
    const unknown = { id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-30' };
    const [a] = toWorkEvents([], [unknown], () => false, { today: '2026-12-09', late });
    const [b] = toWorkEvents([], [{ ...unknown, done: false }], () => false, { today: '2026-12-09', late });
    const [c] = toWorkEvents([], [{ ...unknown, done: true }], () => false, { today: '2026-12-09', late });
    expect(a.data).toMatchObject({ lateDays: null });
    expect(b.data).toMatchObject({ lateDays: 9 });
    expect(c.data).toMatchObject({ lateDays: null, done: true });
  });
});

describe('toWorkEvents — phase name', () => {
  it('carries the phase a task belongs to, null when it has none', () => {
    const [a, b] = toWorkEvents([task({ milestone_name: 'Pondasi' }), task({ id: 't2' })], []);
    expect(a.data).toMatchObject({ phaseName: 'Pondasi' });
    expect(b.data).toMatchObject({ phaseName: null });
  });
});

describe('daysLate', () => {
  it('counts whole calendar days past the org day', () => {
    expect(daysLate('2026-12-17', '2026-12-24')).toBe(7);
    expect(daysLate('2026-12-24', '2026-12-24')).toBeNull();
    expect(daysLate('2026-12-25', '2026-12-24')).toBeNull();
    expect(daysLate('2026-12-17', undefined)).toBeNull();
  });
});

describe('countLate', () => {
  const window = { from: '2026-11-30', to: '2027-01-04' };
  it('counts late open tasks and unfinished late phases inside the window only', () => {
    const tasks = [task({ id: 'a', end_date: '2026-12-17' }), task({ id: 'b', end_date: '2026-12-22', status: 'Done' }), task({ id: 'c', end_date: '2026-12-30' }), task({ id: 'd', end_date: '2026-11-01' })];
    const phases = [{ id: 'm1', projectId: 'p', name: 'x', targetDate: '2026-12-15', done: false }, { id: 'm2', projectId: 'p', name: 'y', targetDate: '2026-12-15' }];
    expect(countLate(tasks, phases, '2026-12-24', window)).toEqual({ tasks: 1, phases: 1 });
  });
  it('is zero without an org day or a window', () => {
    expect(countLate([task()], [], undefined, window)).toEqual({ tasks: 0, phases: 0 });
    expect(countLate([task()], [], '2026-12-24', null)).toEqual({ tasks: 0, phases: 0 });
  });
});

describe('otherTasksInWeek (#3592 workload line)', () => {
  const loaded = { from: '2026-11-30', to: '2027-01-04' };
  const mine = task({ id: 'mine', assignee_id: 'u1', end_date: '2026-12-17' });
  const other = task({ id: 'o1', name: 'Hitung', assignee_id: 'u1', end_date: '2026-12-30' });
  it('lists the assignee\'s other open tasks in the Monday week of the target day', () => {
    const list = otherTasksInWeek(mine, '2026-12-28', [mine, other, task({ id: 'x', assignee_id: 'u2', end_date: '2026-12-29' }), task({ id: 'y', assignee_id: 'u1', end_date: '2026-12-29', status: 'Done' }), task({ id: 'z', assignee_id: 'u1', end_date: '2026-12-21' })], loaded);
    expect(list?.map((t) => t.id)).toEqual(['o1']);
  });
  it('returns null when the target week is not inside the loaded window', () => {
    expect(otherTasksInWeek(mine, '2027-01-05', [mine, other], loaded)).toBeNull();
    expect(otherTasksInWeek(mine, '2026-12-28', [mine, other], null)).toBeNull();
  });
  it('returns null for an unassigned task and an empty list (never spare capacity) when nobody else is found', () => {
    expect(otherTasksInWeek(task({ assignee_id: null }), '2026-12-28', [other], loaded)).toBeNull();
    expect(otherTasksInWeek(mine, '2026-12-28', [mine], loaded)).toEqual([]);
  });
});

describe('nearestOutside', () => {
  const window = { from: '2027-02-01', to: '2027-03-01' };
  it('is the closest loaded item outside the window, or null when none is loaded', () => {
    const near = { id: 'm', projectId: 'p', name: 'Serah terima', targetDate: '2026-12-31' };
    expect(nearestOutside([task({ end_date: '2026-11-01' })], [near], window)).toEqual({ name: 'Serah terima', date: '2026-12-31' });
    expect(nearestOutside([task({ end_date: '2027-02-10' })], [], window)).toBeNull();
    expect(nearestOutside([], [], null)).toBeNull();
  });
});

describe('dueDateMove', () => {
  it('moves only the due date and reports the distance in days', () => {
    expect(dueDateMove(task({ start_date: '2026-11-10' }), '2026-11-20')).toEqual({ patch: { end_date: '2026-11-20' }, days: 8 });
    expect(dueDateMove(task(), '2026-11-05')).toEqual({ patch: { end_date: '2026-11-05' }, days: -7 });
  });
  it('refuses the same day, an empty day and a due date before the start', () => {
    expect(dueDateMove(task(), '2026-11-12')).toBeNull();
    expect(dueDateMove(task(), '')).toBeNull();
    expect(dueDateMove(task({ start_date: '2026-11-10' }), '2026-11-09')).toBeNull();
  });
});

describe('movedTaskDates', () => {
  it('moves the due date', () => {
    expect(movedTaskDates(task(), new Date(2026, 10, 20))).toEqual({ end_date: '2026-11-20' });
  });
  it('shifts the start by the same distance so the duration is kept', () => {
    expect(movedTaskDates(task({ start_date: '2026-11-10' }), new Date(2026, 10, 20)))
      .toEqual({ start_date: '2026-11-18', end_date: '2026-11-20' });
  });
});

describe('windowForRange', () => {
  it('turns the visible range into a [from, to) ISO window', () => {
    expect(windowForRange({ start: new Date(2026, 9, 26), end: new Date(2026, 11, 7) }))
      .toEqual({ from: '2026-10-26', to: '2026-12-07' });
  });
});

describe('period helpers', () => {
  const locale = idLocale;
  it('names the period for the toolbar and for a sentence', () => {
    const date = new Date(2026, 11, 24);
    expect(periodName('month', date, locale, 'long')).toBe('Desember 2026');
    expect(periodName('agenda', date, locale, 'short')).toBe('Desember');
    expect(periodName('week', date, locale, 'long')).toBe('21 - 27 Des 2026');
    expect(periodName('week', new Date(2026, 11, 30), locale, 'long')).toBe('28 Des 2026 - 3 Jan 2027');
    expect(periodName('day', date, locale, 'short')).toBe('24 Des');
  });
  it('cuts the month, week or day out of an anchor day', () => {
    const date = new Date(2026, 11, 24);
    expect(periodRange('month', date)).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(periodRange('week', date)).toEqual({ from: '2026-12-21', to: '2026-12-28' });
    expect(periodRange('day', date)).toEqual({ from: '2026-12-24', to: '2026-12-25' });
  });
  it('falls back for a malformed view or date', () => {
    expect(parseWorkView('week', 'month')).toBe('week');
    expect(parseWorkView('weeks', 'month')).toBe('month');
    expect(parseWorkView(null, 'agenda')).toBe('agenda');
    expect(parseWorkDate('2026-12-24')).toEqual(new Date(2026, 11, 24));
    expect(parseWorkDate('2026-13-45')).toBeUndefined();
    expect(parseWorkDate('24-12-2026')).toBeUndefined();
    expect(parseWorkDate(null)).toBeUndefined();
  });
});

describe('loadWindowFor', () => {
  it('is the month grid of the day, whole weeks, whatever the view', () => {
    expect(loadWindowFor(new Date(2026, 11, 24), 1)).toEqual({ from: '2026-11-30', to: '2027-01-04' });
    expect(loadWindowFor(new Date(2026, 11, 1), 1)).toEqual({ from: '2026-11-30', to: '2027-01-04' });
    expect(loadWindowFor(new Date(2026, 10, 12), 0)).toEqual({ from: '2026-11-01', to: '2026-12-06' });
  });
});
