import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { formatSCurveAxisDate } from '@/src/lib/delivery/sCurve';

// ── Stub the milestone read (the S-curve's only data source) ─────────────────
const milestoneState = {
  data: [] as MilestoneWithProgress[] | undefined,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestoneState,
}));

// ── Stub the tasks read (NFR-SCA-004 — no extra round-trip; reuses same data) ─
const taskState = {
  data: [] as TaskWithRefs[] | undefined,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => taskState,
}));

// Captured props from LineChart mock — set on every render.
let capturedLineChartMargin: { top?: number; right?: number; bottom?: number; left?: number } | undefined;
// YAxis width extracted from LineChart children (recharts wraps YAxis in React.memo so
// el.type is an object with a `displayName` property, not a plain function).
let capturedYAxisWidth: number | undefined;
// Line props captured from LineChart children (AC-SCA-012).
interface CapturedLine { dataKey: string; strokeDasharray: string | undefined }
let capturedLines: CapturedLine[] = [];
// Tooltip's labelFormatter/formatter, captured to verify the recharts-signature
// coercion (Number(label)/Number(value)) still produces the correct display string.
let capturedTooltipLabelFormatter: ((label: unknown) => React.ReactNode) | undefined;
let capturedTooltipFormatter: ((value: unknown) => React.ReactNode) | undefined;

/** Extract a display name from any React element type (function, memo object, or string). */
function getTypeName(type: unknown): string | undefined {
  if (typeof type === 'string') return type;
  if (type && typeof type === 'object') {
    // React.memo / React.forwardRef wrapper — has displayName directly on the object
    return (type as { displayName?: string }).displayName;
  }
  if (typeof type === 'function') {
    return (type as { displayName?: string; name?: string }).displayName ??
      (type as { name?: string }).name;
  }
  return undefined;
}

// recharts' ResponsiveContainer needs a non-zero parent size under jsdom; force it.
// Also intercept LineChart to capture its margin prop (AC-SC-009), YAxis width (AC-SC-010),
// and Line props (AC-SCA-012).
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 600, height: 240 }}>{children}</div>
    ),
    LineChart: ({ children, margin, ...rest }: React.ComponentProps<typeof actual.LineChart>) => {
      capturedLineChartMargin = margin as typeof capturedLineChartMargin;
      capturedLines = [];
      // Recharts treats YAxis/Line as config children — scan children to capture props.
      React.Children.forEach(children as React.ReactNode, (child) => {
        if (React.isValidElement(child)) {
          const name = getTypeName(child.type);
          if (name === 'YAxis') {
            capturedYAxisWidth = (child.props as { width?: number }).width;
          }
          if (name === 'Line') {
            const p = child.props as { dataKey?: string; strokeDasharray?: string };
            capturedLines.push({
              dataKey: p.dataKey ?? '',
              strokeDasharray: p.strokeDasharray,
            });
          }
          if (name === 'Tooltip') {
            const p = child.props as {
              labelFormatter?: (label: unknown) => React.ReactNode;
              formatter?: (value: unknown) => React.ReactNode;
            };
            capturedTooltipLabelFormatter = p.labelFormatter;
            capturedTooltipFormatter = p.formatter;
          }
        }
      });
      const ActualLineChart = actual.LineChart;
      return <ActualLineChart margin={margin} {...rest}>{children}</ActualLineChart>;
    },
  };
});

import ProjectSCurve from '../ProjectSCurve';

const dated: MilestoneWithProgress[] = [
  {
    id: 'a', project_id: 'p1', name: 'Design', sort_order: 0,
    target_date: '2026-01-01', weight: 1, input_pct: 100, task_count: 2,
    calculated_pct: 100, effective_pct: 100,
  },
  {
    id: 'b', project_id: 'p1', name: 'Build', sort_order: 1,
    target_date: '2026-07-01', weight: 1, input_pct: 0, task_count: 2,
    calculated_pct: 0, effective_pct: 0,
  },
];

/**
 * Milestones for the actual-line tests: no input_pct override, task-tracked.
 * milestone 'ms1' has 2 Done tasks at different dates → hybrid task-level path.
 */
const datedTaskTracked: MilestoneWithProgress[] = [
  {
    id: 'ms1', project_id: 'p1', name: 'Phase 1', sort_order: 0,
    target_date: '2026-03-01', weight: 2, input_pct: null, task_count: 2,
    calculated_pct: 100, effective_pct: 100,
  },
];

/** Minimal TaskWithRefs shape — only the SCurveTask fields matter here. */
function makeTask(overrides: {
  id?: string;
  milestone_id?: string | null;
  status?: string;
  completed_at?: string | null;
  end_date?: string | null;
}): TaskWithRefs {
  return {
    id: overrides.id ?? 'task-1',
    org_id: 'org1',
    project_id: 'p1',
    milestone_id: overrides.milestone_id ?? 'ms1',
    name: 'Task',
    status: (overrides.status ?? 'Done') as TaskWithRefs['status'],
    assignee_id: null,
    start_date: null,
    end_date: overrides.end_date ?? null,
    completed_at: overrides.completed_at ?? null,
    created_at: '2026-01-01T00:00:00Z',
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
  };
}

const undated: MilestoneWithProgress[] = dated.map((m) => ({ ...m, target_date: null }));

const render$ = () => render(<ProjectSCurve projectId="p1" />);

describe('ProjectSCurve', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    milestoneState.data = [];
    milestoneState.isPending = false;
    milestoneState.isError = false;
    milestoneState.refetch = vi.fn();
    taskState.data = [];
    taskState.isPending = false;
    taskState.isError = false;
    capturedLineChartMargin = undefined;
    capturedYAxisWidth = undefined;
    capturedLines = [];
    capturedTooltipLabelFormatter = undefined;
    capturedTooltipFormatter = undefined;
  });

  it('AC-SC-005: ready with dated milestones renders the chart figure with a Planned/Actual two-item text legend', () => {
    milestoneState.data = dated;
    render$();

    const figure = screen.getByRole('img');
    expect(figure.tagName.toLowerCase()).toBe('figure');
    // Two legend swatches + their text.
    expect(screen.getAllByTestId('legend-dot')).toHaveLength(2);
    expect(screen.getByText('Planned')).toBeInTheDocument();
    expect(screen.getByText('Actual to date')).toBeInTheDocument();
  });

  it('AC-SC-006 / PD-B: ready with no dated milestones renders nothing — no chart, no empty card', () => {
    milestoneState.data = undated;
    const { container } = render$();

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('No dated phases yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('AC-SC-007 / PD-B: a pending read renders nothing rather than a skeleton that may vanish', () => {
    milestoneState.isPending = true;
    const { container } = render$();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('AC-SC-007: errored read shows an error + Retry that calls refetch', () => {
    milestoneState.isError = true;
    const refetchSpy = vi.fn();
    milestoneState.refetch = refetchSpy;
    render$();

    const retry = screen.getByRole('button', { name: /retry/i });
    fireEvent.click(retry);
    expect(refetchSpy).toHaveBeenCalledTimes(1);
  });

  it('AC-SC-008: ready figure carries an aria-label summary naming actual-to-date %, with on-token legend swatches (no raw hex)', () => {
    milestoneState.data = dated;
    render$();

    const figure = screen.getByRole('img');
    const label = figure.getAttribute('aria-label') ?? '';
    expect(label).toMatch(/actual to date/i);
    // rollup = (1·100 + 1·0)/2 = 50%
    expect(label).toMatch(/50%/);

    // Legend swatches use the One-Blue token, never a raw hex.
    for (const dot of screen.getAllByTestId('legend-dot')) {
      const bg = (dot as HTMLElement).style.background || (dot as HTMLElement).style.borderColor;
      expect(bg).toContain('hsl(var(--primary-text))');
      expect(bg).not.toMatch(/#[0-9a-f]{3,6}/i);
    }
  });

  it('AC-SC-009: the LineChart left margin is ≥ 0 so Y-axis tick labels (0/25/50/75/100%) are not clipped (round-2 drift fix)', () => {
    // A negative `margin.left` in recharts pulls the YAxis outside the container
    // edge — the % tick labels render off-screen. The fix sets margin.left = 0.
    // This regression guard ensures it stays non-negative.
    capturedLineChartMargin = undefined;
    milestoneState.data = dated;
    render$();
    // capturedLineChartMargin is set by the LineChart mock above on every render.
    expect(capturedLineChartMargin).toBeDefined();
    expect(capturedLineChartMargin!.left ?? 0).toBeGreaterThanOrEqual(0);
  });

  it('AC-SC-010: YAxis width is ≥ 44px so the "100%" tick label renders in full without clipping (round-2 drift fix)', () => {
    // recharts renders "100%" as the widest Y-axis label; a width of 32px clips the
    // leading "1" off-canvas, producing "00%". The fix sets width=44 which is wide
    // enough for the full "100%" string at the axis tick font size.
    milestoneState.data = dated;
    render$();
    // capturedYAxisWidth is extracted from LineChart's children by the mock above.
    // recharts wraps YAxis in React.memo; getTypeName() handles memo object displayName.
    expect(capturedYAxisWidth).toBeDefined();
    expect(capturedYAxisWidth!).toBeGreaterThanOrEqual(44);
  });

  it('Tooltip labelFormatter/formatter still produce the correct display string for numeric axis values (recharts wide-signature coercion)', () => {
    milestoneState.data = dated;
    render$();

    expect(capturedTooltipLabelFormatter).toBeDefined();
    expect(capturedTooltipFormatter).toBeDefined();
    // recharts hands these numeric-axis formatters ReactNode-typed values that are
    // actually numbers at runtime; Number(...) recovers the number for formatting.
    const epochMs = Date.UTC(2026, 0, 15);
    expect(capturedTooltipLabelFormatter!(epochMs)).toBe(formatSCurveAxisDate(epochMs));
    expect(capturedTooltipFormatter!(42)).toBe('42%');
  });

  it('AC-SCA-012: with ≥2 Done tasks at different dates, renders two Lines — one dashed (planned) and one solid (actual, dataKey=actual)', () => {
    // AC-SCA-012: Given a project with ≥2 Done tasks at different dates,
    // When ProjectSCurve renders with real milestones + tasks data,
    // Then the LineChart contains two <Line> elements:
    //   one with strokeDasharray set (planned — dashed),
    //   one without strokeDasharray (actual — solid),
    //   and the actual <Line> dataKey is 'actual'.
    milestoneState.data = datedTaskTracked;
    taskState.data = [
      makeTask({ id: 't1', milestone_id: 'ms1', status: 'Done', completed_at: '2026-01-15T10:00:00Z' }),
      makeTask({ id: 't2', milestone_id: 'ms1', status: 'Done', completed_at: '2026-02-20T10:00:00Z' }),
    ];
    render$();

    expect(capturedLines).toHaveLength(2);

    const dashedLine = capturedLines.find((l) => l.strokeDasharray != null && l.strokeDasharray !== '');
    const solidLine = capturedLines.find((l) => !l.strokeDasharray);

    expect(dashedLine).toBeDefined(); // planned — dashed
    expect(solidLine).toBeDefined(); // actual — solid
    expect(solidLine!.dataKey).toBe('actual');
  });

  it('AC-SCA-013 / PD-B: the backfill caveat appears only when a completion date is estimated', () => {
    // Real completion stamps → nothing is estimated, so no caveat.
    milestoneState.data = datedTaskTracked;
    taskState.data = [
      makeTask({ id: 't1', milestone_id: 'ms1', status: 'Done', completed_at: '2026-01-15T10:00:00Z' }),
      makeTask({ id: 't2', milestone_id: 'ms1', status: 'Done', completed_at: '2026-02-20T10:00:00Z' }),
    ];
    const view = render$();
    expect(screen.getByRole('img')).toBeInTheDocument();
    expect(screen.queryByText(/Completion dates before today are estimated/i)).not.toBeInTheDocument();
    view.unmount();

    // A Done task without a stamp is placed at its scheduled end date (a proxy) → caveat.
    taskState.data = [
      makeTask({ id: 't1', milestone_id: 'ms1', status: 'Done', completed_at: '2026-01-15T10:00:00Z' }),
      makeTask({ id: 't2', milestone_id: 'ms1', status: 'Done', completed_at: null, end_date: '2026-02-20' }),
    ];
    render$();
    expect(screen.getByText(/Completion dates before today are estimated/i)).toBeInTheDocument();
  });

  it('PGB-014: a pending tasks read renders nothing rather than fabricating actual history', () => {
    milestoneState.data = datedTaskTracked;
    taskState.data = undefined;
    taskState.isPending = true;
    const { container } = render$();
    expect(container).toBeEmptyDOMElement();
  });

  it('PGB-014: an errored tasks read shows error + Retry that calls both refetch and refetchTasks', () => {
    milestoneState.data = datedTaskTracked;
    milestoneState.refetch = vi.fn();
    taskState.data = undefined;
    taskState.isError = true;
    taskState.refetch = vi.fn();
    render$();

    const retry = screen.getByRole('button', { name: /retry/i });
    fireEvent.click(retry);
    expect(taskState.refetch).toHaveBeenCalledTimes(1);
    expect(milestoneState.refetch).toHaveBeenCalledTimes(1);
  });
});
