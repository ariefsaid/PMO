/** #3707: the List offers a grip per task, turns it off under a column sort and says why. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MilestoneGroupedList from './MilestoneGroupedList';
import type { TaskWithRefs } from '@/src/lib/db/tasks';

const task = (id: string, name: string) => ({ id, name, status: 'To Do', project_id: 'p1', org_id: 'o1', created_at: '2026-01-01T00:00:00Z', dependencies: [] }) as unknown as TaskWithRefs;
const tasks = [task('a', 'First'), task('b', 'Second')];
const columns = [
  { key: 'name', header: 'Task', label: 'Task', kind: 'primary', cell: (x: TaskWithRefs) => <span>{x.name}</span> },
  { key: 'due', header: 'Due', label: 'Due', sortValue: () => null, cell: () => <span /> },
];
const reorder = { placeOf: () => 'p', onDrop: vi.fn(), savingId: null, userId: 'u1', onUseManualOrder: vi.fn() };
const view = (extra: Record<string, unknown> = {}) => render(<MilestoneGroupedList
  milestones={[]} tasks={tasks} sourceTasks={tasks} today="2026-06-22" buildColumns={() => columns as never} canCreate
  rowMenu={() => []} hashTaskId={null} selection={{ selectedIds: new Set(), onChange: vi.fn() }}
  onAddTask={vi.fn()} onActivate={vi.fn()} {...extra}
/>);

describe('MilestoneGroupedList drag to reorder', () => {
  it('offers one grip a task, not a tab stop, with the Order header for screen readers', () => {
    view({ reorder });
    const grips = screen.getAllByTestId('task-drag-grip');
    expect(grips).toHaveLength(2);
    expect(grips[0]).toHaveAttribute('tabindex', '-1');
    expect(grips[0]).toHaveAttribute('aria-label', 'Drag to reorder');
    expect(within(screen.getByRole('table')).getByRole('columnheader', { name: 'Order' })).toBeInTheDocument();
  });

  it('offers no grip column without the right to reorder', () => {
    view();
    expect(screen.queryByTestId('task-drag-grip')).toBeNull();
    expect(within(screen.getByRole('table')).queryByRole('columnheader', { name: 'Order' })).toBeNull();
  });

  it('REQ-11, REQ-17: under a column sort the grips are off and the notice names the column and clears the sort', async () => {
    view({ reorder, sort: { key: 'due', dir: 'asc' } });
    for (const grip of screen.getAllByTestId('task-drag-grip')) expect(grip).toHaveAttribute('aria-disabled', 'true');
    const notice = screen.getByTestId('task-drag-sort-notice');
    expect(notice).toHaveTextContent('Dragging is off because the list is sorted by Due.');
    await userEvent.click(within(notice).getByRole('button', { name: 'Use manual order' }));
    expect(reorder.onUseManualOrder).toHaveBeenCalledTimes(1);
  });
});
