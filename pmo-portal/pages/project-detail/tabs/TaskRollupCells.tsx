/** #2807: what a parent row shows in the Due and Status columns: the roll-up of its subtasks. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Progress } from '@/src/components/shadcn/progress';
import { formatDay, formatDayRange, formatDayRangeCompact } from '@/src/lib/format';
import { leafPercent, planOfRow } from '@/src/lib/tasks/taskBaseline';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import type { TaskRollup } from '@/src/lib/tasks/taskTree';

/** A parent's dates: the span of its leaves. */
export function RollupDates({ rollup }: { rollup: TaskRollup }) {
  const { t } = useTranslation('project');
  if (!rollup.start && !rollup.end) return <span className="text-muted-foreground">—</span>;
  return <span title={t('projectDetail.tasks.tree.datesTip', 'From the earliest start to the latest due date of its subtasks.')} className="tabular-nums text-muted-foreground">
    {rollup.start && rollup.end ? formatDayRange(rollup.start, rollup.end) : formatDay((rollup.start ?? rollup.end)!)}
  </span>;
}

/** A compact bar and its percentage, the one progress mark the list draws (subtasks, phases, groups). */
export function ProgressMark({ value, label, title }: { value: number; label: string; title?: string }) {
  return <span title={title} className="inline-flex min-w-0 items-center gap-2">
    <Progress value={value} aria-label={label} className={`w-16 gap-0 ${value >= 100 ? '[&_[data-slot=progress-indicator]]:bg-success' : ''}`} />
    <span className="text-xs tabular-nums text-muted-foreground">{value}%</span>
  </span>;
}

/** A parent's progress: the average of its subtasks' percents (#1574), never its own status. */
export function RollupProgress({ rollup }: { rollup: TaskRollup }) {
  const { t } = useTranslation('project');
  return <ProgressMark
    value={Math.round(rollup.pct)}
    label={t('projectDetail.tasks.tree.progress', 'Subtask progress')}
    title={t('projectDetail.tasks.tree.progressTip', '{{done}} of {{total}} subtasks done. A task with subtasks takes its status from them.', { done: rollup.doneCount, total: rollup.leafCount })}
  />;
}

/** #1574, phone rows: the percent as a bar (a parent already shows its own), and under it the plan against now. */
export function PhoneSchedule({ task, rollup }: { task: ProjectTabTask; rollup?: TaskRollup }) {
  const { t } = useTranslation('project');
  const plan = planOfRow(task, rollup);
  const start = rollup ? rollup.start : task.start_date ?? task.end_date;
  const end = rollup ? rollup.end : task.end_date ?? task.start_date;
  return <>
    {!rollup && <ProgressMark value={leafPercent(task)} label={t('projectDetail.baseline.complete', 'Complete')} />}
    {plan && <span className="w-full text-muted-foreground tabular-nums">
      {[
        t('projectDetail.baseline.phonePlan', 'Plan {{range}}', { range: formatDayRangeCompact(plan.start, plan.end) }),
        start && end && t('projectDetail.baseline.phoneNow', 'Now {{range}}', { range: formatDayRangeCompact(start, end) }),
      ].filter(Boolean).join(' · ')}
    </span>}
  </>;
}
