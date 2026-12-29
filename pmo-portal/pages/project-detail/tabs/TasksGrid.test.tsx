/**
 * The compact Tasks list frame: a person narrows the list by status tab, by name and to their own
 * tasks, switches the layout, hides a column, clears filters that keep nothing, and sees the bulk
 * bar take the toolbar's place while rows are ticked. Row behaviour is proven by the TasksTab suites.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import TasksGrid, { type TasksGridProps } from './TasksGrid';

const width = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => width.desktop }));
beforeEach(() => { width.desktop = true; });

const setup = (over: Partial<TasksGridProps> = {}) => {
  const props: TasksGridProps = {
    title: 'Tasks', total: 4, shown: 4,
    statusCounts: { 'To Do': 2, 'In Progress': 1, Blocked: 0, Done: 1 },
    status: 'all', onStatus: vi.fn(), search: '', onSearch: vi.fn(), scope: 'all', onScope: vi.fn(),
    filters: null, groupMode: 'phase', onGroupMode: vi.fn(),
    columns: [{ key: 'name', label: 'Task', locked: true }, { key: 'priority', label: 'Priority' }],
    hiddenColumns: new Set(), onToggleColumn: vi.fn(), view: 'list', onView: vi.fn(), onClearFilters: vi.fn(),
    children: <p>rows</p>,
    ...over,
  };
  render(<TasksGrid {...props} />);
  return props;
};

describe('TasksGrid', () => {
  it('filters by a status tab, by name, and to the person’s own tasks', async () => {
    const props = setup();
    const statuses = screen.getByRole('group', { name: 'Tasks by status' });
    expect(within(statuses).getByRole('button', { name: /All tasks\s*4/ })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(statuses).getByRole('button', { name: /In progress\s*1/i }));
    expect(props.onStatus).toHaveBeenCalledWith('In Progress');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search tasks' }), 'r');
    await waitFor(() => expect(props.onSearch).toHaveBeenCalledWith('r')); // the box reports once typing settles (#2079)
    await userEvent.click(screen.getByRole('button', { name: 'Mine' }));
    expect(props.onScope).toHaveBeenCalledWith('mine');
    expect(screen.getByText('Showing 4 of 4 tasks')).toBeInTheDocument();
  });

  it('switches the layout and hides a column from Settings', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Board' }));
    expect(props.onView).toHaveBeenCalledWith('board');
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Priority' }));
    expect(props.onToggleColumn).toHaveBeenCalledWith('priority');
  });

  it('on a phone keeps scope and layout in one row: a scope select and the Settings menu', async () => {
    width.desktop = false;
    const props = setup();
    expect(screen.queryByText('contains')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Board' })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Task scope' }), 'Mine');
    expect(props.onScope).toHaveBeenCalledWith('mine');
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('menuitemradio', { name: 'List' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemcheckbox', { name: 'Priority' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Board' }));
    expect(props.onView).toHaveBeenCalledWith('board');
  });

  it('offers Clear filters when the filters keep nothing', async () => {
    const props = setup({ shown: 0 });
    expect(screen.getByText('No tasks match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(props.onClearFilters).toHaveBeenCalled();
  });

  it('shows the bulk bar in place of the toolbar while rows are ticked', () => {
    setup({ bulkBar: <div role="group" aria-label="Bulk task actions" /> });
    expect(screen.getByRole('group', { name: 'Bulk task actions' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: 'Search tasks' })).not.toBeInTheDocument();
  });

  it('describes one recovered task in the singular in the title and range', () => {
    setup({ total: 1, shown: 1, statusCounts: { 'To Do': 1, 'In Progress': 0, Blocked: 0, Done: 0 } });
    expect(screen.getByText('1 task')).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 1 task')).toBeInTheDocument();
  });

  it('shows no counts while the tasks load, never zeros', () => {
    setup({ loading: true, total: 0, shown: 0, statusCounts: { 'To Do': 0, 'In Progress': 0, Blocked: 0, Done: 0 } });
    expect(screen.queryByText('0 tasks')).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing 0 of 0/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All tasks' })).toHaveAttribute('aria-pressed', 'true');
  });
});
