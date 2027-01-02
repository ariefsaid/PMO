/** #3192 — the project task list groups by work order: one section per work order with its done/open roll-up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import MilestoneGroupedList from './MilestoneGroupedList';
import type { TaskWithRefs } from '@/src/lib/db/tasks';

const task = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, status, project_id: 'p1', org_id: 'o1', created_at: '2026-01-01T00:00:00Z', dependencies: [], ...extra }) as unknown as TaskWithRefs;

const tasks = [
  task('t1', 'Check the drawings', 'Done', { work_order_id: 'w1', task_group_id: 'g1' }),
  task('t2', 'Check the material', 'To Do', { work_order_id: 'w1', task_group_id: 'g1' }),
  task('t3', 'Site walk', 'To Do', { work_order_id: 'w2' }),
  task('t4', 'Loose task', 'To Do'),
];
const columns = [{ key: 'name', header: 'Task', cell: (x: TaskWithRefs) => <span>{x.name}</span> }];
const group = { id: 'g1', org_id: 'o1', project_id: 'p1', name: 'WO-1 · Pump: checks', sort_order: 0, milestone_id: null, archived_at: null, created_at: '2026-01-01T00:00:00Z', source_record_id: null, source_template_id: null, source_template_name: null, work_order_id: null, procurement_id: null, progress_claim_id: null };

const renderList = (groupMode: 'phase' | 'workOrder') => render(<MilestoneGroupedList
  milestones={[]}
  taskGroups={[group]}
  groupMode={groupMode}
  workOrderLabels={new Map([['w1', 'WO-1 · Pump'], ['w2', 'WO-2 · Valve'], ['w3', 'WO-3 · No tasks']])}
  tasks={tasks}
  sourceTasks={tasks}
  today="2026-06-22"
  buildColumns={() => columns as never}
  canCreate
  rowMenu={() => []}
  hashTaskId={null}
  selection={{ selectedIds: new Set(), onChange: vi.fn(), rowLabel: (x) => x.name }}
  onAddTask={vi.fn()}
  onActivate={vi.fn()}
/>);

describe('MilestoneGroupedList — group by work order (#3192)', () => {
  it('shows one section per work order with tasks, its roll-up, and the tasks with no work order last', () => {
    renderList('workOrder');
    const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    const first = rows.findIndex((r) => r.includes('WO-1 · Pump'));
    const second = rows.findIndex((r) => r.includes('WO-2 · Valve'));
    const none = rows.findIndex((r) => r.includes('No work order'));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);
    expect(none).toBeGreaterThan(second);
    expect(screen.queryByText('WO-3 · No tasks')).toBeNull();
    // WO-1: one of its two checks is done -> 50%, one open, one folded behind "1 done".
    expect(screen.getAllByRole('progressbar', { name: 'Group progress' }).map((b) => b.getAttribute('aria-valuenow'))).toEqual(['50', '0']);
    expect(screen.getByText('1 done')).toBeInTheDocument();
    // The checks sit together under WO-1; the task group itself is not a section here.
    expect(screen.getByText('Check the material')).toBeInTheDocument();
    expect(screen.queryByText('WO-1 · Pump: checks')).toBeNull();
  });

  it('keeps the phase and task-group layout by default', () => {
    renderList('phase');
    expect(screen.getByText('WO-1 · Pump: checks')).toBeInTheDocument();
    expect(screen.queryByText('No work order')).toBeNull();
    expect(within(screen.getByRole('table')).getByText('Ungrouped')).toBeInTheDocument();
  });

  it('folds a section from its own name, and opens it again', () => {
    renderList('workOrder');
    const name = screen.getByRole('button', { name: 'WO-2 · Valve' });
    expect(name).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Site walk')).toBeInTheDocument();
    fireEvent.click(name);
    expect(screen.getByRole('button', { name: 'WO-2 · Valve' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Site walk')).toBeNull();
    // The other sections keep their tasks.
    expect(screen.getByText('Check the material')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'WO-2 · Valve' }));
    expect(screen.getByText('Site walk')).toBeInTheDocument();
  });

  describe('the group header dates', () => {
    // A day in the current year shows without its year, so the clock is pinned inside 2026.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-22T05:00:00Z') }); });
    afterEach(() => { vi.useRealTimers(); });
    const one = (dates: Record<string, unknown>) => {
      const list = [task('d1', 'Dated check', 'To Do', { work_order_id: 'w1', ...dates })];
      render(<MilestoneGroupedList
        milestones={[]} groupMode="workOrder" workOrderLabels={new Map([['w1', 'WO-1 · Pump']])}
        tasks={list} sourceTasks={list} today="2026-06-22" buildColumns={() => columns as never} canCreate
        rowMenu={() => []} hashTaskId={null} selection={{ selectedIds: new Set(), onChange: vi.fn(), rowLabel: (x) => x.name }}
        onAddTask={vi.fn()} onActivate={vi.fn()}
      />);
      return screen.getAllByRole('row')[1].textContent ?? '';
    };
    it('shows the range when the tasks have both dates', () => {
      expect(one({ start_date: '2026-12-01', end_date: '2026-12-04' })).toMatch(/1 Dec\s*–\s*4 Dec/);
    });
    it('shows "Due" and no dash when no task has a start date', () => {
      const header = one({ start_date: null, end_date: '2026-12-04' });
      expect(header).toContain('Due 4 Dec');
      expect(header).not.toMatch(/[—–-]\s*4 Dec/);
    });
    it('shows no date at all when no task has one', () => {
      const header = one({ start_date: null, end_date: null });
      expect(header).not.toMatch(/Due|Starts|—|–/);
    });
  });
});
