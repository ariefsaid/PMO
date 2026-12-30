/** On a phone the task list keeps one column, the name, and puts the other cells on a line under it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MilestoneGroupedList from './MilestoneGroupedList';
import type { TaskWithRefs } from '@/src/lib/db/tasks';

const task = { id: 't1', name: 'Check the drawings', status: 'To Do', project_id: 'p1', org_id: 'o1', created_at: '2026-01-01T00:00:00Z', dependencies: [] } as unknown as TaskWithRefs;
const onStatus = vi.fn();
const columns = [
  { key: 'name', header: 'Task', label: 'Task', kind: 'primary', cell: (x: TaskWithRefs) => <span>{x.name}</span> },
  { key: 'status', header: 'Status', label: 'Status', cell: (x: TaskWithRefs) => <button type="button" onClick={() => onStatus(x.id)}>Status for {x.name}</button> },
];

afterEach(() => vi.unstubAllGlobals());

describe('MilestoneGroupedList on a phone', () => {
  it('shows only the name column and keeps the status changeable under the name', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<MilestoneGroupedList
      milestones={[]}
      tasks={[task]}
      sourceTasks={[task]}
      today="2026-06-22"
      buildColumns={() => columns as never}
      canCreate
      rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]}
      hashTaskId={null}
      selection={{ selectedIds: new Set(), onChange: vi.fn(), rowLabel: (x) => `Select task ${x.name}` }}
      onAddTask={vi.fn()}
      onActivate={vi.fn()}
    />);
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).not.toContain('Status');
    const row = screen.getByText('Check the drawings').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Status for Check the drawings' }));
    expect(onStatus).toHaveBeenCalledWith('t1');
    expect(within(row).getByRole('checkbox', { name: 'Select task Check the drawings' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Row actions' })).toBeInTheDocument();
  });

  it('#1574: shows the percent as a bar and the plan against now, with the gap in days', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const y = new Date().getFullYear();
    const planned = { ...task, status: 'In Progress', percent_complete: 20, start_date: `${y}-03-29`, end_date: `${y}-04-09`, baseline_start: `${y}-03-22`, baseline_end: `${y}-04-02` } as TaskWithRefs;
    render(<MilestoneGroupedList milestones={[]} tasks={[planned]} sourceTasks={[planned]} today={`${y}-03-30`} buildColumns={() => columns as never} canCreate
      rowMenu={() => []} hashTaskId={null} selection={{ selectedIds: new Set(), onChange: vi.fn() }} onAddTask={vi.fn()} onActivate={vi.fn()} />);
    const row = screen.getByText('Check the drawings').closest('tr')!;
    expect(within(row).getByRole('progressbar', { name: 'Complete' })).toHaveAttribute('aria-valuenow', '20');
    expect(row).toHaveTextContent('Plan 22 Mar – 2 Apr · Now 29 Mar – 9 Apr');
    expect(within(row).getByTestId('variance-label')).toHaveTextContent('+7 d');
  });
});
