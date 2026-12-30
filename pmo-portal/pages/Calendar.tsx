import React, { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { WorkCalendar } from '@/src/components/calendar/WorkCalendar';
import { useAuth } from '@/src/auth/useAuth';
import { useOfflineFrame } from '@/src/auth/offlineFrame';
import { usePermission } from '@/src/auth/usePermission';
import { useCalendarPhases, useCalendarTasks, useMoveCalendarTask } from '@/src/hooks/useWorkCalendar';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useOwnershipCacheSynced } from '@/src/hooks/useOwnershipCacheSync';
import { routeTaskWrite } from '@/src/lib/adapterSeam/ownershipCache';
import { classifyExternalError } from '@/src/lib/adapterSeam/pendingPush';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { parseLocalDate, toIso } from '@/src/lib/calendar/monthMatrix';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { formatDay } from '@/src/lib/format';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { cancelJobStarted, safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import {
  countLate,
  loadWindowFor,
  daysLate,
  parseWorkDate,
  parseWorkView,
  periodName,
  periodRange,
  localeWeekStart,
  type WorkItem,
  type WorkTask,
  type WorkViewName,
} from '@/src/lib/calendar/workCalendar';
import type { MilestoneDate } from '@/src/lib/db/milestones';
import type { WorkCalendarFilters } from '@/src/components/calendar/WorkCalendar';

/** The job a date move counts toward: the manager saving a change to a task (jtbd PM-9). */
const DATE_MOVE_JOB = 'PM-9' as const;

/** A project id from the address: plain id characters only, anything else is no filter. */
const PROJECT_PARAM = /^[\w-]{1,64}$/;

/** The item opened from this page, kept in its own history entry, so Back can return the focus to it (#3592). */
const OPENED_ITEM_KEY = 'pmoCalendarOpenedItem';
function openedItemFor(locationKey: string): string | undefined {
  const opened = (window.history.state as Record<string, { locationKey?: string; id?: string } | undefined> | null)?.[OPENED_ITEM_KEY];
  return opened?.locationKey === locationKey ? opened.id : undefined;
}
function saveOpenedItem(opened?: { locationKey: string; id: string }): void {
  window.history.replaceState({ ...window.history.state, [OPENED_ITEM_KEY]: opened }, '');
}

/**
 * Calendar (#1982): what is due this week/month across every project the viewer can read. Tasks sit
 * on their due date, milestones on their target date. Dragging a task moves its due date through the
 * task repository, behind the same real-role edit gate as the task form; read-only roles cannot drag.
 * One tasks read and one phases read per visible window; neither waits for the project list (#2995).
 */
const CalendarPage: React.FC = () => {
  const { t } = useTranslation('calendar');
  const navigate = useNavigate();
  const { key: locationKey } = useLocation();
  const [returnTo] = useState(() => openedItemFor(locationKey));
  const onReturned = useCallback(() => saveOpenedItem(), []);
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const noConnection = useOfflineFrame();
  const may = usePermission();
  const synced = useOwnershipCacheSynced();
  // View, date and filters live in the address, so Back and Forward step through them and a link
  // opens the same screen. A malformed value falls back to its default.
  const [searchParams, setSearchParams] = useSearchParams();
  const phone = useIsNarrow();
  const locale = getDateFnsLocale();
  const updateAddress = useCallback((patch: Record<string, string | null>, options?: { replace: boolean }) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      return next;
    }, options);
  }, [setSearchParams]);

  // C13 (DS calendar #4): the org day, so a chip can say a task is past its due date.
  const today = useOrgToday();
  const view = parseWorkView(searchParams.get('view'), phone ? 'agenda' : 'month');
  const date = useMemo(() => parseWorkDate(searchParams.get('date')) ?? parseLocalDate(today), [searchParams, today]);
  // The day chosen on a phone. It replaces the entry: a tap on a day is not a step for Back.
  const dayParam = searchParams.get('day');
  const day = parseWorkDate(dayParam) && dayParam ? dayParam : undefined;
  const onDayChange = useCallback((iso: string) => updateAddress({ day: iso }, { replace: true }), [updateAddress]);
  // The month grid of the shown day, worked out before the first draw: waiting for the grid to report it drew the page twice (#3785).
  const window = useMemo(() => loadWindowFor(date, localeWeekStart(locale)), [date, locale]);
  const scope: 'all' | 'mine' = searchParams.get('scope') === 'mine' ? 'mine' : 'all';
  const lateOnly = searchParams.get('late') === '1';
  const projectParam = searchParams.get('project');

  const tasks = useCalendarTasks(window);
  const projects = useProjectPickerOptions();
  const milestones = useCalendarPhases(window);
  const move = useMoveCalendarTask();
  // C5: a failed phase read empties the grid's phases, and a failed project list empties the project filter; each is named.
  const projectRecovery = lookupRecovery(projects);
  const milestoneRecovery = lookupRecovery(milestones);
  const phasesUnavailable = milestoneRecovery.visible;
  const lookupsRetrying = projects.isFetching || milestones.isFetching;
  const retryLookups = () => {
    if (lookupsRetrying) return;
    if (projectRecovery.visible) projectRecovery.button.onClick();
    if (milestoneRecovery.visible) milestoneRecovery.button.onClick();
  };

  const currentUserId = currentUser?.id;
  const taskList = useMemo(() => tasks.data ?? [], [tasks.data]);
  const milestoneList = useMemo(() => milestones.data ?? [], [milestones.data]);
  // Move 1: the empty-month line waits for both reads to answer — work in flight is not "nothing
  // due", and a failed phase read is unknown, not empty (its own warning already speaks).
  const phasesPending = milestones.isFetching || (!milestones.isError && milestones.data === undefined);
  const emptyMonthPending = tasks.isFetching || !tasks.data || phasesPending;

  // One object until a fact changes: a new one makes the calendar draw every day of the month again (#3785).
  const emptyMonth = useMemo(() => ({
    unavailable: phasesUnavailable,
    pending: emptyMonthPending,
    action: (
      <Link
        to="/my-tasks"
        // B7 (Director, Part 8): a 44px tap area at 390 through the shared pattern. The
        // overlay variant keeps the link's own box (and so the line's height) as it is.
        className="touch-target touch-target-overlay rounded font-medium text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('emptyMonthAction', 'My Tasks')}
      </Link>
    ),
  }), [phasesUnavailable, emptyMonthPending, t]);

  // The project filter's choices. A phase brings its own project name, for when the list is late or failed.
  const projectOptions = useMemo(
    () => (projects.data ?? []).map((p) => ({ value: p.id, label: projectDisplayName(p) })),
    [projects.data],
  );
  const projectNames = useMemo(() => new Map(projectOptions.map((o) => [o.value, o.label])), [projectOptions]);
  const phaseProjectNames = useMemo(() => new Map(milestoneList.map((m) => [m.projectId, m.projectName])), [milestoneList]);
  const projectName = useCallback((id: string) => projectNames.get(id) ?? phaseProjectNames.get(id), [projectNames, phaseProjectNames]);
  // An id that is malformed, or not one of the viewer's projects once the list is known, is no filter.
  const project = projectParam && PROJECT_PARAM.test(projectParam) && (projects.data === undefined || projectNames.has(projectParam)) ? projectParam : '';

  // Filters narrow what is already loaded: no further read. "Mine" is the viewer's own tasks; a phase has no owner.
  const inScope = useMemo(() => {
    const tasksInScope = taskList.filter((t) => (!project || t.project_id === project) && (scope === 'all' || (currentUserId !== undefined && t.assignee_id === currentUserId)));
    const phasesInScope = scope === 'mine' ? [] : milestoneList.filter((m) => !project || m.projectId === project);
    return { tasks: tasksInScope, phases: phasesInScope };
  }, [taskList, milestoneList, project, scope, currentUserId]);
  const isLateTask = useCallback((t: WorkTask) => t.status !== 'Done' && daysLate(t.end_date, today) !== null, [today]);
  const isLatePhase = useCallback((m: MilestoneDate) => m.done === false && daysLate(m.targetDate, today) !== null, [today]);
  const shownTasks = useMemo(() => (lateOnly ? inScope.tasks.filter(isLateTask) : inScope.tasks), [inScope.tasks, lateOnly, isLateTask]);
  const shownPhases = useMemo(() => (lateOnly ? inScope.phases.filter(isLatePhase) : inScope.phases), [inScope.phases, lateOnly, isLatePhase]);

  const period = useMemo(() => periodRange(view, date, localeWeekStart(locale)), [view, date, locale]);
  const periodWord = periodName(view, date, locale, 'short');
  // Only the shown period counts: the loaded grid also holds a few days around it.
  const inWindow = (d: string) => d >= period.from && d < period.to;
  const filtersActive = Boolean(project) || scope === 'mine' || lateOnly;
  const unfilteredInWindow = taskList.filter((t) => inWindow(t.end_date)).length + milestoneList.filter((m) => inWindow(m.targetDate)).length;
  const shownInWindow = shownTasks.filter((t) => inWindow(t.end_date)).length + shownPhases.filter((m) => inWindow(m.targetDate)).length;
  const hiddenInWindow = unfilteredInWindow - shownInWindow;

  const lateCounts = useMemo(
    () => countLate(inScope.tasks, inScope.phases, today, period),
    [inScope.tasks, inScope.phases, today, period],
  );
  const scopeHelp = t('scope', 'Shows tasks and phases that have a date. Meetings are not shown.');
  const findingReady = !tasks.isError && Boolean(tasks.data) && !phone;

  const filters = useMemo<WorkCalendarFilters>(() => ({
    scope,
    onScope: (next) => updateAddress({ scope: next === 'mine' ? 'mine' : null }),
    projects: projectOptions,
    project,
    onProject: (next) => updateAddress({ project: next || null }),
    late: lateOnly,
    onLate: (next) => updateAddress({ late: next ? '1' : null }),
    shownCount: shownInWindow,
    active: filtersActive,
    onClear: () => updateAddress({ scope: null, project: null, late: null }),
  }), [scope, projectOptions, project, lateOnly, shownInWindow, filtersActive, updateAddress]);

  const noMatch = filtersActive && shownInWindow === 0 && hiddenInWindow > 0
    ? {
      title: project && scope === 'mine'
        ? t('noMatch.mineProject', { project: projectNames.get(project) ?? '', period: periodWord })
        : scope === 'mine' ? t('noMatch.mine', { period: periodWord })
          : project ? t('noMatch.project', { project: projectNames.get(project) ?? '', period: periodWord })
            : lateOnly ? t('noMatch.late', { period: periodWord }) : t('noMatch.other', { period: periodWord }),
      sub: scope === 'mine' && !lateOnly ? t('noMatch.hiddenOthers', { count: hiddenInWindow }) : t('noMatch.hidden', { count: hiddenInWindow }),
      onClear: filters.onClear,
    }
    : undefined;

  const finding = findingReady && (lateCounts.tasks > 0 || lateCounts.phases > 0) ? (
    <span data-testid="calendar-finding" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-control">
      <span>
        {lateCounts.tasks > 0 && (
          <span className="font-medium text-destructive-text">
            {lateCounts.phases > 0
              ? t('finding.tasks', { count: lateCounts.tasks })
              : t('finding.tasksIn', { count: lateCounts.tasks, period: periodWord })}
          </span>
        )}
        {lateCounts.tasks > 0 && lateCounts.phases > 0 && <span className="text-muted-foreground">{' · '}</span>}
        {lateCounts.phases > 0 && <span className="text-foreground">{t('finding.phasesIn', { count: lateCounts.phases, period: periodWord })}</span>}
      </span>
      <Link
        to={{ search: (() => {
          const next = new URLSearchParams(searchParams);
          next.set('view', 'agenda');
          next.set('late', '1');
          next.set('date', period.from);
          return `?${next.toString()}`;
        })() }}
        className="font-medium text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('finding.link')}
      </Link>
    </span>
  ) : undefined;

  const canMoveTask = useCallback((task: WorkTask) => synced && may('edit', 'task', {
    currentUserId,
    record: {
      created_by: task.created_by,
      assignee_id: task.assignee_id,
      externallyOwned: routeTaskWrite(task.project_id) === 'external',
    },
  }), [currentUserId, may, synced]);

  const onMoveError = useCallback((err: unknown, task: WorkTask) => {
    const { headline, detail } = routeTaskWrite(task.project_id) === 'external'
      ? classifyExternalError(err)
      : classifyMutationError(err);
    toast(headline, detail, 'warning');
  }, [toast]);

  const onOpenItem = useCallback((item: WorkItem) => {
    if (!item.projectId) return;
    saveOpenedItem({ locationKey, id: item.id });
    const open = `open=${encodeURIComponent(item.id)}`;
    // The timeline needs a wider screen: on a phone a phase is read, and its date changed, on the project's Overview.
    navigate(item.kind === 'task' ? `/projects/${item.projectId}/tasks?${open}`
      : phone ? `/projects/${item.projectId}?${open}` : `/projects/${item.projectId}/tasks?view=timeline&${open}`);
  }, [navigate, locationKey, phone]);

  return (
    <div>
      {/* On a phone the app bar already names the page: the heading stays for screen readers only and the help
          sits beside the period in the calendar's own toolbar. */}
      <PageHeader
        title={phone ? <span className="sr-only">{t('title', 'Calendar')}</span> : t('title', 'Calendar')}
        help={phone ? undefined : scopeHelp}
        subtitleLine={finding}
        className={phone ? 'mb-0' : undefined}
      />
      {/* C5 (DS calendar #1/#3): the month must not read as the whole plan. Phases come from their own read,
          so a failure there silently deletes every phase from a complete-looking grid — name it and offer the
          retry. A failed project list empties the project filter; the same notice names that. */}
      {(phasesUnavailable || projectRecovery.visible) && (
        <StatusNotice tone="warning" density="roomy" className="mb-3 flex-row flex-wrap items-center gap-2 text-foreground">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 flex-1">
            {phasesUnavailable
              ? t('phasesUnavailable', 'Phases could not be loaded, so this calendar is missing them. Tasks are still shown.')
              : t('projectsUnavailable', 'The project list could not be loaded, so you cannot filter by project. Tasks and phases are still shown.')}
          </p>
          {/* aria-disabled, not disabled: a disabled button drops keyboard focus while the retry runs. */}
          <Button
            variant="outline"
            size="sm"
            aria-disabled={lookupsRetrying || undefined}
            aria-busy={lookupsRetrying || undefined}
            onClick={retryLookups}
          >
            {t('retry', 'Retry')}
          </Button>
        </StatusNotice>
      )}
      {tasks.isError ? (
        <ListState
          variant="error"
          title={t('error.title', 'The calendar could not be loaded.')}
          sub={t('error.sub', 'Check your connection and try again.')}
          onRetry={() => void tasks.refetch()}
        />
      ) : noConnection && !tasks.data ? (
        // #3201: an empty grid would read as a month with nothing due.
        <ListState variant="loading" shape="table" columns={7} />
      ) : (
        <WorkCalendar
          tasks={shownTasks}
          milestones={shownPhases}
          loading={tasks.isFetching && !tasks.data}
          withProject
          projectName={projectName}
          view={view}
          onViewChange={(next: WorkViewName) => updateAddress({ view: next, day: null })}
          date={date}
          onDateChange={(next) => updateAddress({ date: toIso(next), day: null })}
          day={day}
          onDayChange={onDayChange}
          returnTo={returnTo}
          onReturned={onReturned}
          today={today}
          filters={filters}
          noMatch={noMatch}
          drawer
          help={phone ? scopeHelp : undefined}
          canMoveTask={canMoveTask}
          onMoveTask={async (task, patch) => {
            await move.mutateAsync({ task, patch });
            toast(
              t('move.savedTitle', 'Task due date updated'),
              t('move.savedBody', '{{task}} is now due {{date}}.', { task: task.name, date: formatDay(patch.end_date) }),
              'success',
            );
          }}
          onMoveError={onMoveError}
          onMoveIntent={() => safeTrack(() => trackJobStarted(DATE_MOVE_JOB))}
          onMoveSettled={(_task, outcome) => safeTrack(() => (outcome === 'saved' ? trackJobDone(DATE_MOVE_JOB) : cancelJobStarted(DATE_MOVE_JOB)))}
          onOpenItem={onOpenItem}
          emptyMonth={emptyMonth}
        />
      )}
    </div>
  );
};

export default CalendarPage;
