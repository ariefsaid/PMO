import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import MilestoneGroupedList from './MilestoneGroupedList';

afterEach(() => vi.unstubAllGlobals());

describe('a large task list', () => {
  it('mounts only a window of tasks and can reach and select tasks farther down', () => {
    const tasks = Array.from({ length: 300 }, (_, i) => ({
      id: `task-${i}`, name: `Task ${String(i).padStart(3, '0')}`, status: 'To Do',
      project_id: 'p1', org_id: 'o1', created_at: '2026-01-01T00:00:00Z', dependencies: [],
    })) as unknown as TaskWithRefs[];
    const onSelect = vi.fn();
    render(<MilestoneGroupedList
      milestones={[]} tasks={tasks} sourceTasks={tasks} today="2026-06-22"
      buildColumns={() => [{ key: 'name', header: 'Task', label: 'Task', cell: (task) => task.name }]}
      canCreate={false} rowMenu={() => []} hashTaskId={null}
      selection={{ selectedIds: new Set(), onChange: onSelect, rowLabel: (task) => `Select ${task.name}` }}
      onAddTask={vi.fn()} onActivate={vi.fn()}
    />);

    const table = screen.getByRole('table');
    expect(within(table).getByText('Task 000')).toBeInTheDocument();
    expect(within(table).queryByText('Task 250')).toBeNull();
    expect(within(table).getAllByRole('row').length).toBeLessThan(50);
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select all tasks' }));
    expect(onSelect).toHaveBeenLastCalledWith(new Set(tasks.map((task) => task.id)));
    const viewport = screen.getByTestId('task-grid-viewport');
    fireEvent.scroll(viewport, { target: { scrollTop: 12000 } });
    const visibleTask = within(table).getAllByRole('checkbox').find((checkbox) => checkbox.getAttribute('aria-label')?.startsWith('Select Task 2'));
    expect(visibleTask).toBeDefined();
    const taskNumber = Number(visibleTask!.getAttribute('aria-label')!.match(/\d+$/)![0]);
    fireEvent.click(visibleTask!);
    expect(onSelect).toHaveBeenLastCalledWith(new Set([`task-${taskNumber}`]));
  });

  it('counts only live leaf tasks in work-order progress', () => {
    const base = { project_id: 'p1', org_id: 'o1', work_order_id: 'w1', archived_at: null, created_at: '2026-01-01T00:00:00Z', dependencies: [] };
    const tasks = [
      { ...base, id: 'p', name: 'Parent', parent_task_id: null, status: 'Done' },
      { ...base, id: 'a', name: 'First child', parent_task_id: 'p', status: 'Done' },
      { ...base, id: 'b', name: 'Second child', parent_task_id: 'p', status: 'To Do' },
      { ...base, id: 'c', name: 'Archived child', parent_task_id: 'p', status: 'Done', archived_at: '2026-01-01' },
    ] as unknown as TaskWithRefs[];
    render(<MilestoneGroupedList
      milestones={[]} groupMode="workOrder" workOrderLabels={new Map([['w1', 'Work order']])}
      tasks={tasks} sourceTasks={tasks} today="2026-06-22"
      buildColumns={() => [{ key: 'name', header: 'Task', label: 'Task', cell: (task) => task.name }]}
      canCreate={false} rowMenu={() => []} hashTaskId={null}
      selection={{ selectedIds: new Set(), onChange: vi.fn() }} onAddTask={vi.fn()} onActivate={vi.fn()}
    />);
    expect(screen.getByRole('progressbar', { name: 'Group progress' })).toHaveAttribute('aria-valuenow', '50');
  });

  it('stays at the end when measured rows grow after a scroll to the bottom', () => {
    let notify: ResizeObserverCallback = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe() {}
      disconnect() {}
    });
    const tasks = Array.from({ length: 100 }, (_, i) => ({
      id: `task-${i}`, name: `Task ${i}`, status: 'To Do', project_id: 'p1', org_id: 'o1', dependencies: [],
    })) as unknown as TaskWithRefs[];
    render(<MilestoneGroupedList
      milestones={[]} tasks={tasks} sourceTasks={tasks} today="2026-06-22"
      buildColumns={() => [{ key: 'name', header: 'Task', label: 'Task', cell: (task) => task.name }]}
      canCreate={false} rowMenu={() => []} hashTaskId={null}
      selection={{ selectedIds: new Set(), onChange: vi.fn() }} onAddTask={vi.fn()} onActivate={vi.fn()}
    />);
    const viewport = screen.getByTestId('task-grid-viewport');
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 5000 });
    fireEvent.scroll(viewport, { target: { scrollTop: 4500 } });
    const row = viewport.querySelector('tbody tr[data-row-id]')!;
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ height: 100 } as DOMRect);
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 6000 });
    act(() => notify([{ target: row } as ResizeObserverEntry], {} as ResizeObserver));
    expect(viewport.scrollTop).toBe(6000);
  });
});
