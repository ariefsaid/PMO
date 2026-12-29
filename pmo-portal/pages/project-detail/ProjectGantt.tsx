import { ChartFigureLabel } from '@/src/components/blocks/figures';
/**
 * Project task Gantt (#1980): the ReUI gantt (src/components/reui/gantt, owned source) behind the
 * same props the old hand-rolled timeline took, plus drag / edge-resize rescheduling.
 *
 * Writes go through `onReschedule` (TasksTab → the task repository). The bar moves at once from a
 * local override and snaps back if the save fails; the override is dropped as soon as the refetched
 * task carries the saved dates. `canReschedule` is the per-task gate (same answer as editing a
 * task); RLS stays the authority. Pure mapping lives in src/lib/gantt/reuiModel.ts.
 *
 * a11y: the figure is labelled with a screen-reader summary; bars are native buttons (Enter/Space
 * activate); undated tasks are listed in a footer rather than plotted; status is text in the tree.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Gantt } from '@/src/components/reui/gantt/gantt';
import { GanttNav, GanttNavNext, GanttNavPrev, GanttNavToday, GanttScaleSwitcher, GanttTitle } from '@/src/components/reui/gantt/gantt-nav';
import { GanttView } from '@/src/components/reui/gantt/gantt-view';
import type { GanttProposedUpdate, GanttScale } from '@/src/components/reui/gantt/gantt-types';
import type { GanttColumn, GanttColumnContext } from '@/src/components/reui/gantt/gantt';
import type { GanttI18nOverrides } from '@/src/components/reui/gantt/gantt-i18n';
import { RowMenu } from '@/src/components/templates/table/RowMenu';
import { MenuReason } from '@/src/components/templates/table/MenuReason';
import { ContextMenuItem } from '@/src/components/shadcn/context-menu';
import { Badge } from '@/src/components/reui/badge';
import { TooltipProvider } from '@/src/components/shadcn/tooltip';
import { buildReuiGanttModel, taskPatchFromRange, type GanttTaskData } from '@/src/lib/gantt/reuiModel';
import { addedAfterBaseline, leafPercent, worstLateTask, type ProjectBaseline } from '@/src/lib/tasks/taskBaseline';
import { VarianceLabel } from '@/src/components/tasks/VarianceLabel';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { formatDay, formatDayRangeShort } from '@/src/lib/format';
import type { TaskPatch, ProjectTabTask } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';

import { type RowMenuItem } from '@/src/components/templates/table';
// ── Props ─────────────────────────────────────────────────────────────────────

interface ProjectGanttProps {
  tasks: ProjectTabTask[];
  /** #2807: the project's whole task list (parents' roll-ups never follow a filter). Defaults to `tasks`. */
  allTasks?: ProjectTabTask[];
  /** #2807: active task groups; a group linked to a phase nests under it. */
  taskGroups?: { id: string; name: string; milestone_id: string | null }[];
  milestones: MilestoneWithProgress[];
  /** The phase the timeline was opened for (#3592): it opens there, not on today. Read once, at mount. */
  focusPhaseId?: string;
  /** Click / Enter / Space on a bar or a tree row. When omitted, bars and rows stay inert. */
  onActivateTask?: (task: ProjectTabTask) => void;
  /** Optional per-task actions, offered on right-click of a bar or a row. */
  rowMenu?: (task: ProjectTabTask) => RowMenuItem[];
  /** Why a task's menu holds fewer actions (#3845). */
  rowMenuReason?: (task: ProjectTabTask) => string | undefined;
  /**
   * Mobile fallback (defect D1): below the `sm` (640px) breakpoint the timeline is replaced by a
   * notice pointing at List/Board. Required: an inert switch button is a defect, not a mode.
   */
  onSwitchView: (view: 'list' | 'board') => void;
  /** May the viewer move this task's dates? Same gate as editing the task. Omit = read-only. */
  canReschedule?: (task: ProjectTabTask) => boolean;
  /** Saves the new dates. Resolves false when the write failed (the bar then snaps back). */
  onReschedule?: (task: ProjectTabTask, patch: TaskPatch) => Promise<boolean>;
  /** #1574: the project's baseline while it is shown; null draws no band and no comparison. */
  baseline?: ProjectBaseline | null;
  /** Tree columns switched off in Columns (status, dates, complete, variance, baselineStart, baselineEnd). */
  hiddenColumns?: ReadonlySet<string>;
}

/** Off until a person chooses them in Columns, so the tree keeps its width. */
const DEFAULT_HIDDEN: ReadonlySet<string> = new Set(['baselineStart', 'baselineEnd']);

interface Override {
  start: Date;
  end: Date;
}

const UTC = 'UTC';
const DAY_MINUTES = 1440;
// The gantt needs a bounded box to scroll in; the tree panel and the track share it.
const FRAME_CLASS = 'h-[60vh] min-h-[24rem] border-b border-border';
/** Tree pane columns (#2807). Wide screens: the name column holds about 28 characters at the deepest level the
 *  outline usually reaches and a date range reads on one line; below 1280px the timeline keeps its room. */
const PANE = {
  wide: { name: 248, status: 120, dates: 168, complete: 80, variance: 88, baseline: 108 },
  compact: { name: 208, status: 104, dates: 140, complete: 76, variance: 84, baseline: 100 },
};
/** The model's id prefix for a phase's target-date row (reuiModel). */
const TARGET_ROW = 'milestone-target:';

/**
 * A parent's or group's summary bar (#2807): the familiar roll-up silhouette, darker and thicker than a leaf
 * bar, with end caps pointing down, spanning its first child's start to its last child's end. The roll-up %
 * sits on the bar when there is room, beside it when there is not.
 */
const SummaryBar: React.FC<{ pct: number | null; note?: React.ReactNode }> = ({ pct, note }) => (
  <div data-testid="gantt-summary-bar" className="@container relative w-full">
    <div className="relative h-2 overflow-hidden bg-foreground/45">
      {pct !== null && <div className="absolute inset-y-0 start-0 bg-foreground/90" style={{ width: `${pct}%` }} />}
    </div>
    <span aria-hidden className="absolute start-0 top-0 h-3.5 w-1.5 bg-foreground/90 [clip-path:polygon(0_0,100%_0,0_100%)]" />
    <span aria-hidden className="absolute end-0 top-0 h-3.5 w-1.5 bg-foreground/90 [clip-path:polygon(0_0,100%_0,100%_100%)]" />
    {pct !== null && (
      // Wide bar: the % rides on it and sticks to the visible edge while the timeline scrolls. Narrow: beside it.
      <div className="absolute start-full top-1/2 ms-2 flex -translate-y-1/2 items-center @min-[6rem]:inset-x-3 @min-[6rem]:ms-0">
        <ChartFigureLabel>
          {Math.round(pct)}%
        </ChartFigureLabel>
      </div>
    )}
    {note && <span className={`absolute start-full top-1/2 -translate-y-1/2 ${pct === null ? 'ms-2' : 'ms-12 @min-[6rem]:ms-2'}`}>{note}</span>}
  </div>
);

const HATCH = 'rounded-sm border border-muted-foreground/60 bg-[repeating-linear-gradient(135deg,var(--color-muted-foreground)_0_1px,transparent_1.5px_4px)]';
/** #1574: the thin hatched band under a bar: where the plan put it. The plan of a one-date task is a short mark on its day. */
const planBand = ({ milestone }: { milestone: boolean }) =>
  <span data-testid="gantt-plan-band" className={`absolute top-full mt-px block h-1.5 ${milestone ? 'w-2.5' : 'inset-x-px'} ${HATCH}`} />;

const BaselineLegend: React.FC = () => {
  const { t } = useTranslation('project');
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className={`h-1.5 w-6 ${HATCH}`} />{t('projectDetail.baseline.legendPlan', 'Baseline (planned)')}</span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="flex h-2.5 w-6 overflow-hidden rounded-sm bg-primary/20"><span className="w-1/2 bg-primary/60" /></span>
        {t('projectDetail.baseline.legendNow', 'Now, filled part is complete')}
      </span>
    </div>
  );
};

// ── Main component ────────────────────────────────────────────────────────────

const ProjectGantt: React.FC<ProjectGanttProps> = ({
  tasks,
  allTasks,
  taskGroups,
  milestones,
  focusPhaseId,
  onActivateTask,
  rowMenu,
  rowMenuReason,
  onSwitchView,
  canReschedule,
  onReschedule,
  baseline = null,
  hiddenColumns = DEFAULT_HIDDEN,
}) => {
  const { t } = useTranslation('project');
  const isNarrow = useIsNarrow();
  const pane = PANE[useIsDesktop(1280) ? 'wide' : 'compact'];
  const [scale, setScale] = useState<GanttScale>('month');
  const [overrides, setOverrides] = useState<Map<string, Override>>(new Map());

  const writable = !!onReschedule && !!canReschedule;
  const model = useMemo(
    () =>
      buildReuiGanttModel(
        tasks,
        milestones,
        {
          ungrouped: t('projectDetail.gantt.ungrouped', 'Ungrouped'),
          milestoneTarget: t('projectDetail.gantt.milestoneTarget', 'Target date'),
          dependsOn: (names: string[]) =>
            `${t('projectDetail.gantt.dependsOn', 'depends on')} ${names.join(', ')}`,
        },
        writable ? canReschedule : undefined,
        { allTasks, taskGroups, showBaseline: !!baseline },
      ),
    [tasks, milestones, t, writable, canReschedule, allTasks, taskGroups, baseline],
  );
  const taskMap = useMemo(() => new Map((allTasks ?? tasks).map((x) => [x.id, x])), [allTasks, tasks]);

  const worstLate = useMemo(
    () => (baseline ? worstLateTask(tasks.filter((x) => x.archived_at == null && !model.rollups.has(x.id))) : null),
    [baseline, tasks, model.rollups],
  );
  const varianceOf = useCallback((id: string) => {
    const days = model.variance.get(id);
    return days === undefined ? null : <VarianceLabel days={days} worst={id === worstLate} />;
  }, [model.variance, worstLate]);

  // Drop an override once the refetched task already carries those dates (or the task is gone).
  useEffect(() => {
    setOverrides((cur) => {
      if (cur.size === 0) return cur;
      const next = new Map(cur);
      for (const [id, o] of cur) {
        const task = taskMap.get(id);
        if (!task || taskPatchFromRange(task, o.start, o.end) === null) next.delete(id);
      }
      return next.size === cur.size ? cur : next;
    });
  }, [taskMap]);

  // The phase it was opened for, once the phases are read. Opening a task later does not move the timeline.
  const [askedPhaseId] = useState(focusPhaseId);
  const focusRow = askedPhaseId && model.events.some((e) => e.id === `${TARGET_ROW}${askedPhaseId}`) ? `${TARGET_ROW}${askedPhaseId}` : null;
  const figureRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusRow) return;
    // After the shell has put the page at its top on a change of route.
    const timer = window.setTimeout(() => {
      const row = figureRef.current?.querySelector<HTMLElement>(`[data-slot=gantt-timeline-pane] [data-gantt-row-id="${CSS.escape(focusRow)}"]`);
      const pane = row?.closest<HTMLElement>('[data-slot=scroll-area-viewport]');
      if (!row || !pane) return;
      // Down the rows only: the gantt itself centres the date, and mirrors the rows into its task panel.
      pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - (pane.clientHeight - row.clientHeight) / 2;
      // The gantt's frame can end below the fold: the page follows, as far as the row needs.
      const page = row.closest('main');
      const hidden = page ? row.getBoundingClientRect().bottom + row.clientHeight - page.getBoundingClientRect().bottom : 0;
      if (hidden > 0) page?.scrollBy?.({ top: hidden, behavior: 'instant' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusRow]);

  // Open on the phase it was opened for; else on today when the work spans it, else on the first dated item (never an empty month).
  // The gantt reads this once, at mount.
  const defaultDate = useMemo(() => {
    if (model.events.length === 0) return undefined;
    const asked = model.events.find((e) => e.id === focusRow);
    if (asked) return asked.start;
    const now = Date.now();
    const first = Math.min(...model.events.map((e) => e.start.getTime()));
    const last = Math.max(...model.events.map((e) => e.end.getTime()));
    return now >= first && now <= last ? undefined : new Date(first);
  }, [model.events, focusRow]);

  const events = useMemo(
    () => model.events.map((e) => (overrides.has(e.id) ? { ...e, ...overrides.get(e.id) } : e)),
    [model.events, overrides],
  );

  const scaleLabels = useMemo<Record<GanttScale, string>>(
    () => ({
      day: t('projectDetail.gantt.scale.day', 'Day'),
      week: t('projectDetail.gantt.scale.week', 'Week'),
      month: t('projectDetail.gantt.scale.month', 'Month'),
      quarter: t('projectDetail.gantt.scale.quarter', 'Quarter'),
      year: t('projectDetail.gantt.scale.year', 'Year'),
    }),
    [t],
  );

  const i18n = useMemo<GanttI18nOverrides>(
    () => ({
      labels: {
        today: t('projectDetail.gantt.today', 'Today'),
        previous: t('projectDetail.gantt.previous', 'Previous'),
        next: t('projectDetail.gantt.next', 'Next'),
        resources: t('projectDetail.gantt.taskColumn', 'Task'),
        goToDate: t('projectDetail.gantt.goToDate', 'Go to date'),
        selectView: t('projectDetail.gantt.zoomAriaLabel', 'Timeline zoom'),
        zoomIn: t('projectDetail.gantt.zoomIn', 'Zoom in'),
        zoomOut: t('projectDetail.gantt.zoomOut', 'Zoom out'),
        resizePanel: t('projectDetail.gantt.resizePanel', 'Resize task panel'),
        loading: t('projectDetail.gantt.loading', 'Loading'),
        continues: t('projectDetail.gantt.continues', 'continues'),
        milestone: t('projectDetail.gantt.milestoneWord', 'phase'),
        planned: (range: string) => `${t('projectDetail.baseline.planned', 'Planned (baseline)')}: ${range}`,
        jumpToBar: (title: string) => t('projectDetail.gantt.jumpToBar', 'Scroll to "{{title}}"', { title }),
        progress: (percent: number) => t('projectDetail.gantt.progress', '{{percent}}% complete', { percent }),
        durationDays: (days: number) =>
          t('projectDetail.gantt.durationDays', { count: days, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' }),
        scales: scaleLabels,
      },
    }),
    [t, scaleLabels],
  );

  const activateById = useCallback(
    (id: string) => {
      const task = taskMap.get(id);
      if (task && onActivateTask) onActivateTask(task);
    },
    [taskMap, onActivateTask],
  );

  const onEventUpdate = useCallback(
    (update: GanttProposedUpdate<GanttTaskData>) => {
      const task = update.event.data?.task;
      if (!task || !onReschedule || !canReschedule?.(task)) return false;
      const patch = taskPatchFromRange(task, update.start, update.end);
      if (!patch) return false;
      const id = task.id;
      const mine: Override = { start: update.start, end: update.end };
      setOverrides((cur) => new Map(cur).set(id, mine));
      // Roll back only this drag's own override: a newer drag on the same task keeps its bar.
      const rollback = () =>
        setOverrides((cur) => {
          if (cur.get(id) !== mine) return cur;
          const next = new Map(cur);
          next.delete(id);
          return next;
        });
      onReschedule(task, patch).then((ok) => ok || rollback(), rollback);
    },
    [onReschedule, canReschedule],
  );

  const columns = useMemo<GanttColumn[]>(
    () => [
      {
        id: 'status',
        title: t('projectDetail.gantt.statusColumn', 'Status'),
        width: pane.status,
        render: ({ resource }: GanttColumnContext) => {
          const task = taskMap.get(resource.id);
          // A parent shows its subtasks' status (#2807), never its own.
          return task ? <StatusPill record="task" state={model.rollups.get(task.id)?.status ?? task.status} /> : null;
        },
      },
      {
        id: 'dates',
        title: t('projectDetail.gantt.datesColumn', 'Dates'),
        width: pane.dates,
        render: ({ resource }: GanttColumnContext) => {
          // A phase's target row says its date, so it never reads blank while the diamond is off-screen.
          if (resource.id.startsWith(TARGET_ROW)) {
            const target = milestones.find((m) => `${TARGET_ROW}${m.id}` === resource.id)?.target_date;
            return target ? formatDay(target) : null;
          }
          const task = taskMap.get(resource.id);
          if (!task) return null;
          const r = model.rollups.get(task.id);
          const [from, to] = r ? [r.start, r.end] : [task.start_date, task.end_date];
          return from && to ? formatDayRangeShort(from, to) : `${from ? formatDay(from) : '—'} – ${to ? formatDay(to) : '—'}`;
        },
      },
      {
        id: 'complete',
        title: t('projectDetail.baseline.complete', 'Complete'),
        width: pane.complete,
        align: 'end' as const,
        render: ({ resource }: GanttColumnContext) => {
          const task = taskMap.get(resource.id);
          return task ? <span className="tabular-nums">{Math.round(model.rollups.get(task.id)?.pct ?? leafPercent(task))}%</span> : null;
        },
      },
      ...(baseline
        ? [
            {
              id: 'variance',
              title: t('projectDetail.baseline.versus', 'Vs baseline'),
              width: pane.variance,
              render: ({ resource }: GanttColumnContext) => varianceOf(resource.id),
            },
            ...(['start', 'end'] as const).map((edge) => ({
              id: edge === 'start' ? 'baselineStart' : 'baselineEnd',
              title: edge === 'start' ? t('projectDetail.baseline.startColumn', 'Baseline start') : t('projectDetail.baseline.endColumn', 'Baseline end'),
              width: pane.baseline,
              render: ({ resource }: GanttColumnContext) => {
                const task = taskMap.get(resource.id);
                const plan = task && model.rollups.has(task.id) ? model.rollups.get(task.id)!.plan : task && { start: task.baseline_start, end: task.baseline_end };
                return plan?.[edge] ? <span className="tabular-nums">{formatDay(plan[edge]!)}</span> : null;
              },
            })),
          ]
        : []),
      ...(rowMenu
        ? [
            {
              id: 'actions',
              title: '',
              width: 40,
              render: ({ resource }: GanttColumnContext) => {
                const task = taskMap.get(resource.id);
                return task ? (
                  <RowMenu items={rowMenu(task)} reason={rowMenuReason?.(task)} />
                ) : null;
              },
            },
          ]
        : []),
    ].filter((c) => !hiddenColumns.has(c.id)),
    [t, taskMap, rowMenu, rowMenuReason, model.rollups, milestones, pane, baseline, varianceOf, hiddenColumns],
  );

  const menuItems = useCallback(
    (task: ProjectTabTask | undefined) => {
      const reason = task && rowMenuReason?.(task);
      return task && rowMenu
        ? <>{rowMenu(task).map((item) => (
            <ContextMenuItem
              key={item.label}
              variant={item.danger ? 'destructive' : 'default'}
              disabled={item.disabled}
              onClick={item.onClick}
            >
              {item.label}
            </ContextMenuItem>
          ))}{reason && <MenuReason>{reason}</MenuReason>}</>
        : null;
    },
    [rowMenu, rowMenuReason],
  );

  if (model.isEmpty) {
    return (
      <ListState
        variant="empty"
        icon="cal"
        title={t('projectDetail.gantt.emptyTitle', 'No dated work yet')}
        sub={t(
          'projectDetail.gantt.emptySub',
          'Add start/due dates to tasks or target dates to phases to see the timeline.',
        )}
      />
    );
  }

  // D1: below 640px the tree + track split is unusable; point at List/Board instead. (The empty
  // state above still wins: an empty project shows the honest empty state.)
  if (isNarrow) return <GanttMobileNotice onSwitchView={onSwitchView} />;

  // ⚑ SCREEN-READER summary, one independently translatable clause per count (#575): i18next binds
  // one `count` per key, and the ", " joiner lives here, not in the catalogue, because translation
  // tooling trims leading punctuation and would weld clauses together.
  const summary = `${[
    t('projectDetail.gantt.summary.head', 'Task Gantt timeline: {{tasks}} across {{phases}}', {
      tasks: t('projectDetail.gantt.summary.tasks', {
        count: model.barCount,
        defaultValue_one: '{{count}} task',
        defaultValue_other: '{{count}} tasks',
      }),
      phases: t('projectDetail.gantt.summary.milestones', {
        count: milestones.length,
        defaultValue_one: '{{count}} phase',
        defaultValue_other: '{{count}} phases',
      }),
    }),
    t('projectDetail.gantt.summary.connectors', {
      count: model.edgeCount,
      defaultValue_one: '{{count}} dependency connector drawn',
      defaultValue_other: '{{count}} dependency connectors drawn',
    }),
    model.hiddenEdgeCount > 0
      ? t('projectDetail.gantt.summary.hidden', {
          count: model.hiddenEdgeCount,
          defaultValue_one: '{{count}} dependency hidden (no end date)',
          defaultValue_other: '{{count}} dependencies hidden (no end date)',
        })
      : null,
    // The scale's translated LABEL, never the raw enum.
    t('projectDetail.gantt.summary.scale', 'scale: {{scale}}', { scale: scaleLabels[scale] }),
  ]
    .filter(Boolean)
    .join(', ')}.`;

  return (
    <div className="min-w-0">
      {model.clashes.length > 0 && (
        <p role="status" data-testid="gantt-dependency-clash" className="mb-2 text-control text-destructive-text">
          {t('projectDetail.gantt.clash', 'Starts before the task it depends on ends: {{list}}', {
            list: model.clashes.map((c) => `${c.name} (${c.predecessors.join(', ')})`).join('; '),
          })}
        </p>
      )}
      <figure ref={figureRef} aria-label={summary} data-scale={scale} className="m-0">
        {baseline && <BaselineLegend />}
        <TooltipProvider>
          <Gantt<GanttTaskData>
            className={FRAME_CLASS}
            timeZone={UTC}
            locale={getDateFnsLocale()}
            i18n={i18n}
            events={events}
            resources={model.resources}
            defaultDate={defaultDate}
            // The panel measures itself once, so a change of columns starts it again at the width they need. A phase to show starts it again at that row.
            key={[focusRow ?? 'today', ...columns.map((c) => c.id)].join()}
            treePanel={{ width: pane.name + columns.reduce((sum, c) => sum + (c.width ?? 0), 0), nameColumnWidth: pane.name, maxWidth: 960 }}
            scale={scale}
            onScaleChange={setScale}
            interactions={{ drag: writable, resize: writable, selectSlot: false }}
            snapDuration={DAY_MINUTES}
            slotDuration={DAY_MINUTES}
            scheduleMode="single"
            barLabel="auto"
            rowCheckboxes={false}
            columns={columns}
            onEventUpdate={onEventUpdate}
            getSummaryProgress={({ resource }) => model.summaryPct.get(resource.id) ?? null}
            renderSummary={({ progress, resource }) => <SummaryBar pct={progress} note={varianceOf(resource.id)} />}
            renderBaseline={planBand}
            renderRowBaseline={planBand}
            renderBarNote={({ event }) => varianceOf(event.id)}
            renderResourceLabel={({ resource }) => {
              const task = taskMap.get(resource.id);
              return (
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate" title={resource.title}>{resource.title}</span>
                  {task && !model.rollups.has(task.id) && addedAfterBaseline(task, baseline) && (
                    <Badge variant="outline" size="sm" className="shrink-0 font-normal">{t('projectDetail.baseline.addedAfter', 'Added after baseline')}</Badge>
                  )}
                </span>
              );
            }}
            onEventClick={onActivateTask ? (occ) => occ.event.data?.task && activateById(occ.event.id) : undefined}
            onResourceClick={onActivateTask ? ({ resource }) => activateById(resource.id) : undefined}
            renderEventMenu={rowMenu ? ({ occurrence }) => menuItems(occurrence.event.data?.task ?? undefined) : undefined}
            renderResourceMenu={rowMenu ? ({ resource }) => menuItems(taskMap.get(resource.id)) : undefined}
          >
            <GanttNav>
              <GanttNavToday />
              <GanttScaleSwitcher />
              <div className="flex items-center">
                <GanttNavPrev />
                <GanttNavNext />
              </div>
              <GanttTitle />
              <div className="grow" />
              <span className="text-[12px] text-muted-foreground">
                {t('projectDetail.gantt.tasksOnTimeline', {
                  count: model.barCount,
                  defaultValue_one: '{{count}} task on the timeline',
                  defaultValue_other: '{{count}} tasks on the timeline',
                })}
              </span>
            </GanttNav>
            <GanttView />
          </Gantt>
        </TooltipProvider>

        {/* Undated footer (AC-GANTT-005) */}
        {model.undated.length > 0 && (
          <UndatedFooter undated={model.undated} onActivateTask={onActivateTask ? activateById : undefined} />
        )}
      </figure>
    </div>
  );
};

// ── Mobile fallback notice (D1) ───────────────────────────────────────────────
//
// On viewports <640px the MS-Project split is unusable, so the Timeline swaps it
// for this centered notice that points the user at List/Board. Tokens only: it
// mirrors the ListState empty-state treatment (icon chip + centered heading +
// muted sub-line + actions) so the two states read as one family.

interface GanttMobileNoticeProps {
  onSwitchView: (view: 'list' | 'board') => void;
}

const GanttMobileNotice: React.FC<GanttMobileNoticeProps> = ({ onSwitchView }) => {
  const { t } = useTranslation('project');
  return (
  <div
    data-testid="gantt-mobile-notice"
    className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
  >
    <h3 className="text-[15px] font-semibold">
      {t('projectDetail.gantt.mobileTitle', 'Open on a larger screen')}
    </h3>
    <div className="max-w-[44ch] text-[13px] text-muted-foreground">
      {t(
        'projectDetail.gantt.mobileSub',
        'The timeline is best viewed on a wider screen. Switch to a view that fits your device:',
      )}
    </div>
    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
      <Button variant="outline" size="sm" onClick={() => onSwitchView('list')}>
        {t('projectDetail.gantt.listView', 'List view')}
      </Button>
      <Button variant="outline" size="sm" onClick={() => onSwitchView('board')}>
        {t('projectDetail.gantt.boardView', 'Board view')}
      </Button>
    </div>
  </div>
  );
};

// ── Undated footer (AC-GANTT-005) ─────────────────────────────────────────────

interface UndatedFooterProps {
  undated: { id: string; name: string }[];
  onActivateTask?: (id: string) => void;
}

const UndatedFooter: React.FC<UndatedFooterProps> = ({ undated, onActivateTask }) => {
  const { t } = useTranslation('project');
  return (
  <div className="border-t border-border px-4 py-3">
    <div className="mb-1.5 text-[12px] font-semibold text-muted-foreground">
      {`${t('projectDetail.gantt.undated', 'Undated')} (${undated.length})`}
    </div>
    <ul className="flex flex-wrap gap-2">
      {undated.map((u) => (
        <li key={u.id}>
          {onActivateTask ? (
            <button
              type="button"
              aria-label={`${t('projectDetail.gantt.openTask', 'Open')} ${u.name}`}
              onClick={() => onActivateTask(u.id)}
              className="rounded border border-border bg-secondary/40 px-2 py-0.5 text-left text-[12px] text-muted-foreground cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring hover:bg-secondary/60"
            >
              {u.name}
            </button>
          ) : (
            <span className="rounded border border-border bg-secondary/40 px-2 py-0.5 text-[12px] text-muted-foreground">{u.name}</span>
          )}
        </li>
      ))}
    </ul>
  </div>
  );
};

export default ProjectGantt;
