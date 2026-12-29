/**
 * AC-JR-W5-01 (part 1) — ProjectGantt `onActivateTask` / GanttBarRow `onActivate`.
 *
 * Spec override (owner directive): the prior spec marked the Gantt read-only by
 * design. The owner explicitly directs making Gantt bars activate a task. This
 * test covers the SHARED SEAM only (T22) — wiring TasksTab to pass `onActivateTask`
 * is consumer task T23 and is NOT covered here.
 *
 * Reference: docs/plans/2026-06-15-jtbd-remediation.md W5-T22.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import ProjectGantt from '../ProjectGantt';

function makeTask(
  overrides: Partial<TaskWithRefs> & { id: string; name: string },
): TaskWithRefs {
  return {
    org_id: 'org-1',
    project_id: 'p1',
    status: 'To Do',
    assignee_id: null,
    milestone_id: null,
    created_at: '2026-01-01T00:00:00Z',
    completed_at: null,
    created_by: null,
    tombstoned_at: null,
    work_order_id: null,
    proof_required: false, section_id: null, task_group_id: null,
    procurement_id: null, expense_claim_id: null, material_request_id: null, expiry_document_id: null, work_order_check: false, baseline_start: null, baseline_end: null, baseline_set_at: null, baseline_set_by: null, percent_complete: null,
    closed_by_record_type: null, closed_by_record_status: null, closed_by_record_at: null,
    crew_tool_report_id: null,
    meeting_id: null,
    sort_order: null, source_updated_at: null,
    description: null,
    priority: null,
    parent_task_id: null,
    archived_at: null,
    assignee: null,
    dependencies: [],
    start_date: null,
    end_date: null,
    ...overrides,
  };
}

const datatedTask = makeTask({
  id: 'task-1',
  name: 'Foundation Work',
  start_date: '2026-01-01',
  end_date: '2026-01-15',
});

const tasks = [datatedTask];
const milestones: MilestoneWithProgress[] = [];

describe('AC-JR-W5-01: ProjectGantt onActivateTask / GanttBarRow onActivate', () => {
  it('AC-JR-W5-01: bar has role=button and calls onActivateTask with the task when clicked', () => {
    const spy = vi.fn();
    render(<ProjectGantt tasks={tasks} milestones={milestones} onActivateTask={spy} onSwitchView={vi.fn()} />);

    // The bar should be a button (role=button)
    const btn = screen.getByRole('button', { name: /Foundation Work/i });
    expect(btn).toBeInTheDocument();

    fireEvent.click(btn);
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith(datatedTask);
  });

  it('AC-JR-W5-01: bar activates via keyboard Enter', async () => {
    const spy = vi.fn();
    render(<ProjectGantt tasks={tasks} milestones={milestones} onActivateTask={spy} onSwitchView={vi.fn()} />);

    const btn = screen.getByRole('button', { name: /Foundation Work/i });
    btn.focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(spy).toHaveBeenCalledOnce();
    expect(spy).toHaveBeenCalledWith(datatedTask);
  });

  it('AC-JR-W5-01: bar activates via keyboard Space', async () => {
    const spy = vi.fn();
    render(<ProjectGantt tasks={tasks} milestones={milestones} onActivateTask={spy} onSwitchView={vi.fn()} />);

    const btn = screen.getByRole('button', { name: /Foundation Work/i });
    btn.focus();
    await userEvent.setup().keyboard(' ');
    expect(spy).toHaveBeenCalledOnce();
  });

  it('AC-JR-W5-01: without onActivateTask the bar still shows the task and clicking it does nothing', () => {
    render(<ProjectGantt tasks={tasks} milestones={milestones} onSwitchView={vi.fn()} />);
    expect(screen.getAllByText('Foundation Work').length).toBeGreaterThan(0);
    // The ReUI bar is always a native button; with no handler a click is a no-op.
    fireEvent.click(screen.getByRole('button', { name: /Foundation Work/i }));
  });

  it('AC-JR-W5-01: bar has cursor-pointer class when onActivateTask is provided', () => {
    const spy = vi.fn();
    render(<ProjectGantt tasks={tasks} milestones={milestones} onActivateTask={spy} onSwitchView={vi.fn()} />);
    const btn = screen.getByRole('button', { name: /Foundation Work/i });
    expect(btn.className).toContain('cursor-pointer');
  });

  it('AC-JR-W5-01: bar has focus-visible ring class when onActivateTask is provided', () => {
    const spy = vi.fn();
    render(<ProjectGantt tasks={tasks} milestones={milestones} onActivateTask={spy} onSwitchView={vi.fn()} />);
    const btn = screen.getByRole('button', { name: /Foundation Work/i });
    expect(btn.className).toContain('focus-visible:');
  });
});
