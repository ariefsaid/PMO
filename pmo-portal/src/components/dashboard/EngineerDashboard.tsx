import { HomeSection } from './HomeSection';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useHomeLayout } from '@/src/hooks/useHomeLayout';
import { useExpenseClaims } from '@/src/hooks/useExpenseClaims';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { useMyTasks } from '@/src/hooks/useMyTasks';
import { useTimesheets } from '@/src/hooks/useTimesheets';
import { useHomeNeedsSnapshot } from '@/src/hooks/useHomeNeedsSnapshot';
import { ApprovalItems } from './hub/company/ApprovalItems';
import { Card, CardHead, CardPad } from '@/src/components/ui';
import { recentEntries } from '@/src/lib/timesheet-derive';
import { Button } from '@/src/components/ui/Button';
import { Icon } from '@/src/components/ui/icons';
import { DashboardGrid, GridCell, Stack } from '@/src/components/ui/Layout';
import { useNearViewport } from '@/src/hooks/useNearViewport';
import { PageHeader } from '@/src/components/ui/PageHeader';
import { FigureHiddenLine, FigureScope } from '@/src/components/ui/FigureScope';
import { ChartCard, StackedBar } from './charts';
import { WorkOrdersTile } from './WorkOrdersTile';
import {
  EngineerRecentEntriesPanel,
  EngineerReturnedCard,
  EngineerTasksCard,
  EngineerTimesheetCard,
} from './hub/engineer/EngineerAreaPanels';

const RECENT_ENTRIES_LIMIT = 5;

function isoDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(day: string, amount: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const result = new Date(year, month - 1, date);
  result.setDate(result.getDate() + amount);
  return isoDay(result);
}

function mondayOf(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const result = new Date(year, month - 1, date);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return isoDay(result);
}

const RECENT_WEEKS = 4;

function activeTask(status: string): boolean {
  return !['Done', 'Complete', 'Completed', 'Cancelled'].includes(status);
}

/** fix-waiting item 1: an Engineer can be asked to decide too (a material-request step, a delivery to confirm); it shows here, from the one shared list. */
const EngineerWaitingCard: React.FC = () => {
  const { t } = useTranslation('dashboard');
  const { waiting } = useHomeNeedsSnapshot('Engineer', true);
  if (waiting.entries.length === 0) return null;
  return (
    <Card role="region" aria-labelledby="eng-waiting-heading" data-testid="eng-waiting-for-you">
      <CardHead id="eng-waiting-heading">{t('home.eng.waitingForYou', 'Waiting for your decision')} ({waiting.entries.length})</CardHead>
      <CardPad>
        <ul className="divide-y divide-border"><ApprovalItems entries={waiting.entries} limit={5} /></ul>
      </CardPad>
    </Card>
  );
};

export const EngineerDashboard: React.FC = () => {
  const { t } = useTranslation('dashboard');
  const { currentUser } = useAuth();
  const overview = useHomeLayout().homeLayout === 'overview';
  const [workOrdersRef, workOrdersNear] = useNearViewport('0px');
  // The landing shows this week and the latest entries: a few weeks of sheets, not the whole history.
  const timesheets = useTimesheets(true, undefined, RECENT_WEEKS);
  const tasks = useMyTasks();
  const claims = useExpenseClaims({ kind: 'claim', status: 'Rejected' });
  const organizationDay = useFxOrgDay(true);

  const weekStart = organizationDay.day ? mondayOf(organizationDay.day) : null;
  const weekEnd = weekStart ? addDays(weekStart, 6) : null;
  const weekDates = useMemo(
    () => (weekStart ? Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)) : []),
    [weekStart],
  );
  const currentSheet = useMemo(
    () => (weekStart ? (timesheets.data ?? []).find((sheet) => sheet.week_start_date === weekStart) ?? null : null),
    [timesheets.data, weekStart],
  );
  const currentEntries = useMemo(
    () => (currentSheet?.entries ?? []).filter((entry) => weekStart != null && weekEnd != null && entry.entry_date >= weekStart && entry.entry_date <= weekEnd),
    [currentSheet, weekEnd, weekStart],
  );
  const hoursThisWeek = useMemo(
    () => currentEntries.reduce((sum, entry) => sum + (entry.hours || 0), 0),
    [currentEntries],
  );

  const dayLabels = useMemo(() => [
    t('hub.engineer.days.mon', 'Mon'), t('hub.engineer.days.tue', 'Tue'),
    t('hub.engineer.days.wed', 'Wed'), t('hub.engineer.days.thu', 'Thu'),
    t('hub.engineer.days.fri', 'Fri'), t('hub.engineer.days.sat', 'Sat'),
    t('hub.engineer.days.sun', 'Sun'),
  ], [t]);
  const hoursByDay = useMemo(() => weekDates.map((date, index) => ({
    date,
    label: dayLabels[index],
    hours: currentEntries.reduce((sum, entry) => sum + (entry.entry_date === date ? entry.hours || 0 : 0), 0),
  })), [currentEntries, dayLabels, weekDates]);

  const dueTasks = useMemo(() => (tasks.data ?? []).filter((task) => (
    activeTask(task.status) && task.end_date != null && organizationDay.day != null && weekEnd != null
    && task.end_date >= organizationDay.day && task.end_date <= weekEnd
  )), [organizationDay.day, tasks.data, weekEnd]);
  const overdueTasks = useMemo(() => (tasks.data ?? []).filter((task) => (
    activeTask(task.status) && task.end_date != null && organizationDay.day != null
    && task.end_date < organizationDay.day
  )), [organizationDay.day, tasks.data]);

  // While the organisation's day is unknown nothing can be called late or due, but the person's work is still
  // theirs to see: the same active tasks, listed without date words.
  const undatedTasks = useMemo(() => (tasks.data ?? [])
    .filter((task) => activeTask(task.status))
    .sort((a, b) => String(a.end_date ?? '~').localeCompare(String(b.end_date ?? '~'))), [tasks.data]);

  const returnedClaims = useMemo(() => (claims.data?.rows ?? []).filter((claim) => (
    claim.kind === 'claim' && claim.claimant_id === currentUser?.id && claim.status === 'Rejected'
  )), [claims.data?.rows, currentUser?.id]);
  const recent = useMemo(
    () => organizationDay.day
      ? recentEntries(
        (timesheets.data ?? []).map((sheet) => ({
          ...sheet,
          entries: sheet.entries.filter((entry) => entry.entry_date <= organizationDay.day!),
        })),
        RECENT_ENTRIES_LIMIT,
      )
      : [],
    [organizationDay.day, timesheets.data],
  );
  const statusBySheet = useMemo(
    () => new Map((timesheets.data ?? []).map((sheet) => [sheet.id, sheet.status])),
    [timesheets.data],
  );

  const refresh = () => {
    void timesheets.refetch();
    void tasks.refetch();
    void claims.refetch();
    organizationDay.retry();
  };
  const timeLoading = timesheets.isPending || organizationDay.isPending;
  const timeError = timesheets.isError || organizationDay.isError
    || (timesheets.data === undefined && !timesheets.isPending);
  const taskLoading = tasks.isPending;
  const taskError = tasks.isError || (tasks.data === undefined && !tasks.isPending);
  const claimsError = claims.isError || !currentUser?.id
    || (claims.data === undefined && !claims.isPending);
  // The organisation's day is the source of every "late" and "due" word on this page.
  const dayError = !organizationDay.day && !organizationDay.isPending;
  const recentError = timeError || dayError;
  const currentStatus = currentSheet?.status ?? null;
  const noOpenTasks = !taskLoading && !taskError && !dayError && undatedTasks.length === 0;

  // Hours by project this week: the four biggest, the rest together, as parts of one bar.
  const projectParts = useMemo(() => {
    const byProject = new Map<string, number>();
    for (const entry of currentEntries) {
      const name = entry.project?.name ?? t('hub.engineer.projectUnavailable', 'project unavailable');
      byProject.set(name, (byProject.get(name) ?? 0) + (entry.hours || 0));
    }
    const sorted = [...byProject].filter(([, hours]) => hours > 0).sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 4).map(([name, hours]) => ({ key: name, label: name, value: hours }));
    const rest = sorted.slice(4).reduce((sum, [, hours]) => sum + hours, 0);
    return rest > 0 ? [...top, { key: '__other', label: t('home.eng.otherProjects', 'Other'), value: rest }] : top;
  }, [currentEntries, t]);

  const header = (
    <PageHeader
      flush
      title={t('hub.engineer.title', 'My dashboard')}
      action={<Button variant="outline" size="sm" onClick={refresh} aria-label={t('hub.engineer.refresh', 'Refresh')}><Icon name="refresh" /><span className="hidden sm:inline">{t('hub.engineer.refresh', 'Refresh')}</span></Button>}
    />
  );
  const recentEl = (
    <EngineerRecentEntriesPanel
      entries={recent}
      statusBySheet={statusBySheet}
      loading={timeLoading}
      error={recentError}
      onRetry={refresh}
    />
  );

  if (overview) {
    const hoursTitle = t('home.eng.hoursByProject', 'Hours by project this week');
    const returned = !claimsError && returnedClaims.length > 0;
    // With no hours this week the chart is left out (and counted in the hidden line); work orders take the row.
    const hoursHidden = !timeLoading && !timeError && projectParts.length === 0;
    return (
      <FigureScope>
        <Stack data-home-layout="overview">
          <Stack gap="tight">{header}<FigureHiddenLine compact /></Stack>
          <EngineerWaitingCard />
          {returned && <EngineerReturnedCard claims={returnedClaims} />}
          {/* With no open task at all, the week leads the page and the all-clear sits under it as one line, not a tall empty card. */}
          <DashboardGrid>
            {noOpenTasks
              ? <><GridCell><EngineerTimesheetCard loading={timeLoading} error={timeError} onRetry={refresh} status={currentStatus} days={hoursByDay} hours={hoursThisWeek} chart /></GridCell><GridCell><EngineerTasksCard overdue={overdueTasks} dueThisWeek={dueTasks} undated={undatedTasks} today={organizationDay.day} dayError={dayError} loading={taskLoading} error={taskError} onRetry={refresh} /></GridCell></>
              : <><GridCell span="half" fill><EngineerTasksCard overdue={overdueTasks} dueThisWeek={dueTasks} undated={undatedTasks} today={organizationDay.day} dayError={dayError} loading={taskLoading} error={taskError} onRetry={refresh} /></GridCell><GridCell span="half" fill><EngineerTimesheetCard loading={timeLoading} error={timeError} onRetry={refresh} status={currentStatus} days={hoursByDay} hours={hoursThisWeek} chart /></GridCell></>}
          </DashboardGrid>
          {/* The week's split by project and the open work orders share one row and end together. */}
          <DashboardGrid>
            <GridCell span="half" fill className={hoursHidden ? 'hidden' : undefined}>
            <ChartCard title={hoursTitle} known={projectParts.length > 0} hiddenReason={t('home.eng.reasonNoHours', 'no time is logged this week')} pending={timeLoading} error={timeError ? { title: t('hub.engineer.timesheetsError', "Couldn't load your timesheets"), retry: refresh } : undefined} testId="chart-hours-by-project">
              <StackedBar ariaLabel={hoursTitle} parts={projectParts} />
            </ChartCard>
            </GridCell>
            <GridCell ref={workOrdersRef} span={hoursHidden ? 'full' : 'half'} fill><WorkOrdersTile enabled={workOrdersNear} /></GridCell>
          </DashboardGrid>
          {recentEl}
        </Stack>
      </FigureScope>
    );
  }

  return (
    <Stack data-home-layout="focused">
      {header}
      <EngineerWaitingCard />
      {!claimsError && <EngineerReturnedCard claims={returnedClaims} />}
      <DashboardGrid>
        <GridCell span="half" fill><EngineerTasksCard overdue={overdueTasks} dueThisWeek={dueTasks} undated={undatedTasks} today={organizationDay.day} dayError={dayError} loading={taskLoading} error={taskError} onRetry={refresh} /></GridCell>
        <GridCell span="half" fill><EngineerTimesheetCard loading={timeLoading} error={timeError} onRetry={refresh} status={currentStatus} days={hoursByDay} hours={hoursThisWeek} /></GridCell>
      </DashboardGrid>
      <HomeSection>{(enabled) => <WorkOrdersTile enabled={enabled} />}</HomeSection>
      {recentEl}
    </Stack>
  );
};
