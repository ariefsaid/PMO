/** #1574: the Schedule group of a task record: plan, now, the gap and the percent, for a leaf and for a parent. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ProjectTabTask } from '@/src/lib/db/tasks';

vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));
vi.mock('@/src/components/history/RecordHistory', () => ({ RecordHistory: () => null }));
vi.mock('./TaskProofPanel', () => ({ TaskProofPanel: () => null }));
import { TaskRecordBody } from './TaskRecordBody';

const y = new Date().getFullYear();
const task = (id: string, o: object = {}) => ({ id, name: id, status: 'In Progress', parent_task_id: null, archived_at: null, tombstoned_at: null, start_date: null, end_date: null, assignee: null, dependencies: [], ...o }) as unknown as ProjectTabTask;
const planned = { start_date: `${y}-03-29`, end_date: `${y}-04-09`, baseline_start: `${y}-03-22`, baseline_end: `${y}-04-02`, baseline_set_at: `${y}-02-12T04:00:00Z` };
const show = (t: ProjectTabTask, all: ProjectTabTask[], extra = {}) => {
  render(<MemoryRouter><TaskRecordBody task={t} allTasks={all} externallyOwned={false} pendingPush={{ status: 'idle' } as never} {...extra} /></MemoryRouter>);
  return within(screen.getByRole('region', { name: 'Schedule' }));
};
const fact = (g: ReturnType<typeof within>, term: string) => g.getByText(term).nextElementSibling;

describe('TaskRecordBody schedule (#1574)', () => {
  it('compares a leaf with its plan and shows its own percent', () => {
    const t = task('t', { ...planned, percent_complete: 20 });
    const g = show(t, [t]);
    expect(fact(g, 'Planned (baseline)')).toHaveTextContent('22 Mar – 2 Apr');
    expect(fact(g, 'Now')).toHaveTextContent('29 Mar – 9 Apr');
    expect(fact(g, 'Vs baseline')).toHaveTextContent('7 days late');
    expect(fact(g, 'Complete')).toHaveTextContent('20%');
  });

  it('a parent shows the roll-up of its subtasks', () => {
    const p = task('p');
    const g = show(p, [p, task('a', { ...planned, parent_task_id: 'p', percent_complete: 20 }), task('b', { parent_task_id: 'p', status: 'Done' })]);
    expect(fact(g, 'Complete')).toHaveTextContent('60%From 2 subtasks');
    expect(fact(g, 'Now')).toHaveTextContent('29 Mar – 9 Apr');
  });

  it('without a baseline it leaves the two baseline lines out', () => {
    const t = task('t', { start_date: `${y}-03-29`, end_date: `${y}-04-09` });
    const g = show(t, [t]);
    expect(g.queryByText('Planned (baseline)')).toBeNull();
    expect(g.queryByText('Vs baseline')).toBeNull();
    expect(fact(g, 'Complete')).toHaveTextContent('0%');
  });

  it('says nothing about a parent whose project list has not arrived', () => {
    const p = task('p');
    const g = show(p, [p, task('a', { parent_task_id: 'p' })], { rollupTasks: undefined, rollupPending: true });
    expect(fact(g, 'Complete')).toHaveTextContent('—');
  });
});
