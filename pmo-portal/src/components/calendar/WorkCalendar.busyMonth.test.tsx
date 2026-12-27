import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import calendarEn from '@/public/locales/en/calendar.json';
import { WorkCalendar } from './WorkCalendar';
import { WorkMoreContent } from './workViews';
import { WorkViewProvider } from './workViewContext';
import * as workCalendar from '@/src/lib/calendar/workCalendar';
import { firstOfEachDay, type WorkTask } from '@/src/lib/calendar/workCalendar';

vi.unmock('@/src/hooks/useFirstRows');

const tasks = Array.from({ length: 400 }, (_, i): WorkTask => ({
  id: `t${String(999 - i)}`, name: `Task ${999 - i}`, status: 'To Do', project_id: 'p1', project_name: 'Tower A',
  start_date: null, end_date: i % 2 ? '2026-11-12' : '2026-11-13', assignee_id: null, created_by: null,
}));
const milestone = { id: 'm1', projectId: 'p1', name: 'Handover', targetDate: '2026-11-12' };

it('takes the first items of each day by id and counts them all', () => {
  const first = firstOfEachDay(tasks, [milestone], 2);
  expect(first.tasks.map((t) => t.id).sort()).toEqual(['t600', 't601', 't602', 't603']);
  expect(first.totals.get('2026-11-12')).toBe(201);
});

it('a busy month first draws what its cells show, with the full counts, then holds every item', () => {
  const made = vi.spyOn(workCalendar, 'toWorkEvents');
  const seen: string[] = [];
  const Probe = () => { React.useLayoutEffect(() => { seen.push(document.body.textContent ?? ''); }); return null; };
  const props = { milestones: [milestone], canMoveTask: () => true, onMoveTask: vi.fn(), initialDate: new Date(2026, 10, 10) };
  const view = render(<><WorkCalendar tasks={[]} {...props} /><Probe /></>);
  made.mockClear(); seen.length = 0;
  view.rerender(<><WorkCalendar tasks={tasks} {...props} /><Probe /></>);
  expect(made.mock.calls[0][0]).toHaveLength(4);
  expect(made.mock.calls.at(-1)![0]).toHaveLength(400);
  // What a person sees does not change when the rest arrives.
  expect(seen[0]).toContain('199');
  expect(seen[0]).toBe(document.body.textContent);
  expect(seen[0]).toContain('Handover');
});

it('the list behind "+N more" names the full count while the month still draws only its first items', () => {
  i18next.addResourceBundle('en', 'calendar', calendarEn, true, true);
  const work = { loading: false, phone: false, open: vi.fn(), totals: new Map([['2026-11-12', 201]]), empty: null };
  render(<WorkViewProvider value={work}><WorkMoreContent day={new Date(2026, 10, 12)} segments={[]} /></WorkViewProvider>);
  expect(screen.getByText(/· 201 tasks/)).toBeInTheDocument();
});
