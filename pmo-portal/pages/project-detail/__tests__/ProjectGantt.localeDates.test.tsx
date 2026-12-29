/**
 * OE07-004 (T-44): the Gantt task table's compact date cell must follow the SHARED,
 * configured date locale (`formatMonthDay`) instead of a hand-maintained English month
 * list — an Indonesian reader sees the Indonesian order ("1 Jan"), not hard-coded English.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, within } from '@testing-library/react';
import React from 'react';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import ProjectGantt from '../ProjectGantt';
import type { TaskWithRefs } from '@/src/lib/db/tasks';

function makeTask(overrides: Partial<TaskWithRefs> & { id: string; name: string }): TaskWithRefs {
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

describe('ProjectGantt task-table date rendering follows the configured date locale', () => {
  it('OE07-004: renders the compact range in the active locale (id: "1 Jan – 11 Jan 2020")', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    render(
      <ProjectGantt
        tasks={[makeTask({ id: 'a', name: 'Survey the site', start_date: '2020-01-01', end_date: '2020-01-11' })]}
        milestones={[]}
        onSwitchView={vi.fn()}
      />,
    );
    const grid = document.querySelector('[data-gantt-row-id="a"][data-slot="gantt-row-group"]') as HTMLElement;
    // A past year keeps the year on (formatDay's rule), in the reader's locale order.
    expect(within(grid).getByText('1 Jan – 11 Jan 2020')).toBeInTheDocument();
  });

  /**
   * #2088 (WIG, Locale & i18n) — the Dates column drops the year for a cross-year or old task,
   * making an old phase read as if it were this year. The shared `formatDay` keeps the weekday
   * compact form but shows the year whenever it differs from the current one.
   */
  it('#2088: a phase outside the current year shows its year in the Dates column', () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    render(
      <ProjectGantt
        tasks={[makeTask({ id: 'y', name: 'Old campaign', start_date: '2020-05-04', end_date: '2020-06-19' })]}
        milestones={[]}
        onSwitchView={vi.fn()}
      />,
    );
    const grid = document.querySelector('[data-gantt-row-id="y"][data-slot="gantt-row-group"]') as HTMLElement;
    expect(within(grid).getByText('4 May – 19 Jun 2020')).toBeInTheDocument();
  });

  it('OE07-004: keeps the null handling — a missing date renders the em-dash placeholder', () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    render(
      <ProjectGantt
        tasks={[makeTask({ id: 'p', name: 'Point task', start_date: '2020-01-05', end_date: null })]}
        milestones={[]}
        onSwitchView={vi.fn()}
      />,
    );
    const grid = document.querySelector('[data-gantt-row-id="p"][data-slot="gantt-row-group"]') as HTMLElement;
    expect(within(grid).getByText('5 Jan 2020 – —')).toBeInTheDocument();
  });
});
