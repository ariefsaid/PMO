/**
 * The library-built Tasks list: a person scans tasks, narrows them by scope tab or name, opens
 * subtasks under their parent, ticks a task done, and reaches the row's actions.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import TasksGrid, { type TasksGridProps } from './TasksGrid';
import type { TaskWithRefs } from '@/src/lib/db/tasks';

const task = (id: string, name: string, extra: Partial<TaskWithRefs> = {}): TaskWithRefs => ({
  id, name, status: 'To Do', priority: null, parent_task_id: null, milestone_id: null, end_date: null,
  assignee: { id: 'u1', full_name: 'Tomas Beck' }, ...extra,
} as unknown as TaskWithRefs);

const tasks = [
  task('a', 'Panel procurement', { status: 'In Progress', priority: 'Urgent' }),
  task('a1', 'Issue RFQ', { parent_task_id: 'a', status: 'Done' }),
  task('b', 'Roof mounting'),
  task('c', 'Site survey', { status: 'Done' }),
];

const setup = (over: Partial<TasksGridProps> = {}) => {
  const props: TasksGridProps = {
    title: 'Tasks', tasks, milestones: [], taskGroups: [], today: '2026-12-06',
    view: 'list', onView: vi.fn(), onOpen: vi.fn(), mine: false, onMine: vi.fn(),
    canSetStatus: () => true, onStatusChange: vi.fn(),
    rowMenu: (t) => [{ label: 'Edit', onClick: () => editSpy(t.name) }],
    ...over,
  };
  render(<TasksGrid {...props} />);
  return props;
};
const editSpy = vi.fn();

describe('TasksGrid', () => {
  it('lists top-level tasks and shows subtasks when their parent is opened', async () => {
    setup();
    expect(screen.getByText('Panel procurement')).toBeInTheDocument();
    expect(screen.queryByText('Issue RFQ')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show subtasks of Panel procurement' }));
    expect(screen.getByText('Issue RFQ')).toBeInTheDocument();
  });

  it('narrows to active tasks from the scope tab and by name from the search', async () => {
    setup();
    await userEvent.click(screen.getByRole('tab', { name: /Active/ }));
    expect(screen.queryByText('Site survey')).not.toBeInTheDocument();
    expect(screen.getByText('Roof mounting')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search tasks' }), 'roof');
    expect(screen.queryByText('Panel procurement')).not.toBeInTheDocument();
    expect(screen.getByText('Roof mounting')).toBeInTheDocument();
  });

  it('marks a task done from its circle, and not when the person may not set its status', async () => {
    const props = setup({ canSetStatus: (t) => t.id !== 'b' });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mark Panel procurement done' }));
    expect(props.onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'Done');
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Mark Roof mounting done' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('opens a task from its row and runs a row action from its menu', async () => {
    const props = setup();
    await userEvent.click(screen.getByText('Roof mounting'));
    expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Site survey' }));
    await userEvent.click(within(document.body).getByRole('menuitem', { name: 'Edit' }));
    expect(editSpy).toHaveBeenCalledWith('Site survey');
  });
});
