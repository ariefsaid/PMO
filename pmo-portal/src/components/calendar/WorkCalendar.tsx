/**
 * Month / week / day / agenda calendar of tasks (by due date) and milestones (by target date),
 * on the vendored ReUI event calendar (#1982, redrawn by #2556 and #3592). Presentational: the host
 * owns the reads, the permission answer (`canMoveTask`), the save (`onMoveTask`), and, on the
 * Calendar page, the filters, view and date in the address. Milestones are never draggable (their
 * date is edited on the milestone, not here); a task is draggable only when `canMoveTask`.
 * With `drawer`, an item opens a detail drawer that also holds the date move for touch and keyboard.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { startOfMonth } from 'date-fns/startOfMonth';
import {
  EventCalendar,
  useEventCalendarNavigation,
  useEventCalendarOccurrences,
  type EventCalendarProps,
} from '@/src/components/reui/event-calendar/event-calendar';
import { EventCalendarContent } from '@/src/components/reui/event-calendar/event-calendar-content';
import type {
  EventCalendarOccurrence,
  EventCalendarProposedUpdate,
} from '@/src/components/reui/event-calendar/event-calendar-types';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { useFirstRows } from '@/src/hooks/useFirstRows';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { cn } from '@/src/components/shadcn/cn';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { formatDay } from '@/src/lib/format';
import { parseLocalDate, toIso } from '@/src/lib/calendar/monthMatrix';
import type { MilestoneDate } from '@/src/lib/db/milestones';
import type { TaskPatch } from '@/src/lib/db/tasks';
import {
  firstOfEachDay,
  loadWindowFor,
  localeWeekStart,
  movedTaskDates,
  nearestOutside,
  periodName,
  periodRange,
  toWorkEvents,
  type WorkItem,
  type WorkTask,
  type WorkViewName,
} from '@/src/lib/calendar/workCalendar';
import { WorkToolbar, type WorkCalendarFilters } from './WorkToolbar';
import { WorkItemDrawer } from './WorkItemDrawer';
import {
  WorkAgendaView,
  WorkChipBody,
  WorkDaysView,
  WorkMonthCell,
  MONTH_CELL_ITEMS,
  WorkMoreContent,
  WorkPhoneMonthView,
} from './workViews';
import { WorkViewProvider, type WorkViewContextValue } from './workViewContext';

export type { WorkCalendarFilters } from './WorkToolbar';

/** More items than this in a month and the calendar draws in two steps. */
const BUSY_MONTH = 300;

type MovePatch = Pick<TaskPatch, 'start_date' | 'end_date'>;

export interface WorkCalendarProps {
  tasks: readonly WorkTask[];
  milestones: readonly MilestoneDate[];
  loading?: boolean;
  /** Month/week to open on (default: today). */
  initialDate?: Date;
  /** Show the project beside each item (the cross-project view). */
  withProject?: boolean;
  /** A phase row holds only its project id: the host names it. */
  projectName?: (projectId: string) => string | undefined;
  /**
   * The org day ('YYYY-MM-DD'). Lateness, today's mark and the Today button follow it, never the
   * device clock. Omitted = no lateness is claimed.
   */
  today?: string;
  /** The real-role edit answer for ONE task (same gate as the edit form). Read-only roles get false. */
  canMoveTask: (task: WorkTask) => boolean;
  /** Persist a moved task; reject to revert the drop. */
  onMoveTask: (task: WorkTask, patch: MovePatch) => Promise<unknown>;
  onOpenItem?: (item: WorkItem) => void;
  /** Surface a failed save (the host classifies the error). */
  onMoveError?: (err: unknown, task: WorkTask) => void;
  /** Called after a drag that the viewer may not make. */
  onMoveBlocked?: () => void;
  /** A date move began (a drag was dropped, or Move was pressed in the drawer). */
  onMoveIntent?: (task: WorkTask) => void;
  /** That move ended: saved, failed, or the viewer cancelled the confirm. */
  onMoveSettled?: (task: WorkTask, outcome: 'saved' | 'failed' | 'cancelled') => void;
  /**
   * Judging calendar #1: the host's ruled empty state for a month with nothing due. Presence opts
   * in (the project Tasks tab renders this calendar too and passes nothing). `pending` holds the
   * line back while the window's read is in flight, an answer in flight is not "nothing due".
   */
  emptyMonth?: { action?: React.ReactNode; pending?: boolean; unavailable?: boolean };
  /** The filters hid every item of a period that has some: say so and offer to clear them. */
  noMatch?: { title: string; sub?: string; onClear: () => void };
  /** Filters, shown in the toolbar (a Filter sheet on a phone). Omitted = no filter controls. */
  filters?: WorkCalendarFilters;
  /** Open an item in a detail drawer (with the date move) instead of calling `onOpenItem` at once. */
  drawer?: boolean;
  /** View and date, when the host keeps them in the address. Omitted = the calendar keeps them. */
  view?: WorkViewName;
  onViewChange?: (view: WorkViewName) => void;
  date?: Date;
  onDateChange?: (date: Date) => void;
  /** The day chosen on a phone ('YYYY-MM-DD'), when the host keeps it. A new period or view forgets it. */
  day?: string;
  onDayChange?: (iso: string) => void;
  /** The item the viewer opened and now comes back from: it takes the focus once it is drawn. */
  returnTo?: string;
  onReturned?: () => void;
  /**
   * B7 (Director, Part 8): the screen's ONE explanatory line in the toolbar — what the grid holds
   * and what it leaves out. The host supplies the words; nothing is read for it.
   */
  scopeNote?: string;
  /** The page's help text, carried beside the period on a phone. */
  help?: React.ReactNode;
}

/** The empty period of a month: say so, point at the nearest loaded item, and give the host's action. */
const EmptyMonthCard: React.FC<{
  action?: React.ReactNode;
  nearest: { name: string; date: string } | null;
}> = ({ action, nearest }) => {
  const { t } = useTranslation('calendar');
  const nav = useEventCalendarNavigation();
  const title = periodName('month', nav.date, getDateFnsLocale(), 'long');
  return (
    <div data-testid="work-calendar-empty-month" className="flex flex-col gap-1 p-6">
      <p className="font-semibold text-foreground">{t('emptyMonth', 'No tasks or phases in {{range}}', { range: title })}</p>
      {nearest && <p className="text-muted-foreground">{t('emptyMonthNearest', { name: nearest.name, date: formatDay(nearest.date) })}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {nearest && <Button variant="outline" onClick={() => nav.goTo(parseLocalDate(nearest.date))}>{t('emptyMonthGoto', { date: formatDay(nearest.date) })}</Button>}
        {action}
      </div>
    </div>
  );
};

const NoMatchCard: React.FC<{ title: string; sub?: string; onClear: () => void }> = ({ title, sub, onClear }) => {
  const { t } = useTranslation('calendar');
  return (
    <div data-testid="work-calendar-no-match" className="flex flex-col gap-1 p-6">
      <p className="font-semibold text-foreground">{title}</p>
      {sub && <p className="text-muted-foreground">{sub}</p>}
      <div className="mt-3"><Button variant="outline" onClick={onClear}>{t('noMatch.clear')}</Button></div>
    </div>
  );
};

/** What a period shows: the library's own view, or, when the period holds nothing, the host's ruled card. */
const Content: React.FC<{
  settled: boolean;
  emptyMonth: WorkCalendarProps['emptyMonth'];
  noMatch: WorkCalendarProps['noMatch'];
  view: WorkViewName;
  nearest: { name: string; date: string } | null;
  className?: string;
  weekStartsOn: 0 | 1;
  components: React.ComponentProps<typeof EventCalendarContent>['components'];
}> = ({ settled, emptyMonth, noMatch, view, nearest, className, components, weekStartsOn }) => {
  const occurrences = useEventCalendarOccurrences<WorkItem>();
  const nav = useEventCalendarNavigation();
  // Only items inside the SHOWN period count: the loaded grid also holds a few days around the month.
  const period = periodRange(view, nav.date, weekStartsOn);
  if (settled && !occurrences.some((occ) => { const iso = toIso(occ.start); return iso >= period.from && iso < period.to; })) {
    if (noMatch) return <NoMatchCard {...noMatch} />;
    if (emptyMonth && view === 'month') return <EmptyMonthCard action={emptyMonth.action} nearest={nearest} />;
  }
  return <EventCalendarContent className={className} components={components} />;
};

const WeekView: React.FC = () => <WorkDaysView view="week" />;
const DayView: React.FC = () => <WorkDaysView view="day" />;

export const WorkCalendar: React.FC<WorkCalendarProps> = ({
  tasks, milestones, loading, initialDate, withProject, projectName, today, canMoveTask, onMoveTask, onOpenItem,
  onMoveError, onMoveBlocked, onMoveIntent, onMoveSettled, emptyMonth, noMatch, filters, drawer, view: viewProp, onViewChange, date: dateProp,
  onDateChange, day: dayProp, onDayChange, returnTo, onReturned, scopeNote, help,
}) => {
  const { t } = useTranslation('calendar');
  const phone = useIsNarrow();
  const locale = getDateFnsLocale();
  const weekStartsOn = localeWeekStart(locale);

  // View and date: the host's when it gives them (its address), else kept here. The agenda is a month.
  const [innerView, setInnerView] = useState<WorkViewName>(phone ? 'agenda' : 'month');
  const [innerDate, setInnerDate] = useState<Date>(() => initialDate ?? (today ? parseLocalDate(today) : new Date()));
  const [innerDay, setInnerDay] = useState<string>();
  const day = onDayChange ? dayProp : innerDay;
  const pickDay = useCallback((iso: string) => { setInnerDay(iso); onDayChange?.(iso); }, [onDayChange]);
  const view = viewProp ?? innerView;
  const date = dateProp ?? innerDate;
  const anchor = useMemo(() => (view === 'agenda' ? startOfMonth(date) : date), [view, date]);
  const changeView = useCallback((next: WorkViewName) => { setInnerView(next); setInnerDay(undefined); onViewChange?.(next); }, [onViewChange]);
  const changeDate = useCallback((next: Date) => {
    const settled = view === 'agenda' ? startOfMonth(next) : next;
    setInnerDate(settled);
    setInnerDay(undefined);
    onDateChange?.(settled);
  }, [onDateChange, view]);

  // The weekend columns are narrower: the real weekend days of the locale's week, not the last two columns.
  const workColumns = useMemo(
    () => Array.from({ length: 7 }, (_, i) => ([0, 6].includes((weekStartsOn + i) % 7) ? 'minmax(0,.72fr)' : 'minmax(0,1fr)')).join(' '),
    [weekStartsOn],
  );

  const allDay = t('lib.allDay', 'All day');
  const taskKindLabel = t('eventKind.task', 'Task');
  const milestoneKindLabel = t('eventKind.milestone', 'Phase');
  const lateText = useCallback((days: number) => t('item.late', { count: days }), [t]);

  // A confirmed move shows on its new day while the host's saved task read catches up.
  const [moved, setMoved] = useState<Record<string, WorkTask>>({});
  const [pendingMove, setPendingMove] = useState<{ task: WorkTask; patch: MovePatch } | null>(null);
  const [savingMove, setSavingMove] = useState(false);
  useEffect(() => setMoved({}), [tasks]);
  const [loaded, setLoaded] = useState<{ from: string; to: string } | null>(null);

  const shown = useMemo(() => tasks.map((task) => moved[task.id] ?? task), [tasks, moved]);
  // A busy month draws the items its cells show first, and takes in the rest in the background (#3785).
  const total = shown.length + milestones.length;
  const busyMonth = useFirstRows(total, BUSY_MONTH, view !== 'month' || phone) < total;
  const partial = useMemo(() => (busyMonth ? firstOfEachDay(shown, milestones, MONTH_CELL_ITEMS) : null), [busyMonth, shown, milestones]);
  const events = useMemo(
    () => toWorkEvents(partial?.tasks ?? shown, partial?.milestones ?? milestones, canMoveTask, {
      withProject, today, late: lateText, projectName, kindLabels: { task: taskKindLabel, milestone: milestoneKindLabel },
    }),
    [partial, shown, milestones, canMoveTask, withProject, today, lateText, projectName, taskKindLabel, milestoneKindLabel],
  );

  const handleUpdate = useCallback((update: EventCalendarProposedUpdate<WorkItem>) => {
    const item = update.event.data;
    if (item?.kind !== 'task' || !item.task) return false;
    const task = (moved[item.id] ?? item.task) as WorkTask;
    if (!canMoveTask(task)) {
      onMoveBlocked?.();
      return false;
    }
    const patch = movedTaskDates(task, update.start);
    if (patch.end_date === task.end_date) return false;
    setPendingMove({ task, patch });
    onMoveIntent?.(task);
    return false; // the host owns the data; our overlay + refetch paints the move
  }, [canMoveTask, moved, onMoveBlocked, onMoveIntent]);

  /** Show the move at once, save it, and put it back when the save fails. Resolves whether it saved. */
  const commitMove = useCallback(async (task: WorkTask, patch: MovePatch): Promise<boolean> => {
    setSavingMove(true);
    setMoved((current) => ({
      ...current,
      [task.id]: { ...task, ...patch, end_date: patch.end_date ?? task.end_date } as WorkTask,
    }));
    try {
      await onMoveTask(task, patch);
      onMoveSettled?.(task, 'saved');
      return true;
    } catch (err) {
      setMoved((current) => {
        const { [task.id]: _drop, ...rest } = current;
        return rest;
      });
      onMoveSettled?.(task, 'failed');
      onMoveError?.(err, task);
      return false;
    } finally {
      setSavingMove(false);
    }
  }, [onMoveError, onMoveSettled, onMoveTask]);

  const confirmMove = useCallback(async () => {
    if (!pendingMove) return;
    const { task, patch } = pendingMove;
    await commitMove(task, patch);
    setPendingMove(null);
  }, [commitMove, pendingMove]);

  const cancelMove = useCallback(() => {
    if (savingMove) return;
    if (pendingMove) onMoveSettled?.(pendingMove.task, 'cancelled');
    setPendingMove(null);
  }, [onMoveSettled, pendingMove, savingMove]);

  // The detail drawer. Focus goes back to the item that opened it.
  const [opened, setOpened] = useState<WorkItem | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const openedRef = useRef<WorkItem | null>(null);
  openedRef.current = opened;
  const openItem = useCallback((item: WorkItem, opener: HTMLElement | null) => {
    if (!drawer) { onOpenItem?.(item); return; }
    openerRef.current = opener;
    setOpened(item);
  }, [drawer, onOpenItem]);
  const closeDrawer = useCallback(() => {
    setOpened(null);
    const opener = openerRef.current;
    const name = openedRef.current?.name;
    openerRef.current = null;
    if (!opener) return;
    window.setTimeout(() => {
      // A moved item is drawn again on its new day: the opener is gone, so find the item by its name.
      const target = opener.isConnected ? opener : [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-slot=event-calendar-event], [data-slot=work-agenda-row]') ?? [])]
        .find((el) => name !== undefined && el.textContent?.includes(name));
      target?.focus({ preventScroll: true });
    }, 0);
  }, []);
  // Back from an opened item: the focus goes to it, or to its day's "+N more" when the month cell folds it.
  const returned = useRef(false);
  useEffect(() => {
    if (!returnTo || returned.current) return;
    const iso = shown.find((task) => task.id === returnTo)?.end_date ?? milestones.find((phase) => phase.id === returnTo)?.targetDate;
    if (!iso) return;
    // After the shell has moved the focus to the page on a change of route.
    const timer = window.setTimeout(() => {
      const root = rootRef.current;
      const target = root?.querySelector(`[data-work-item="${CSS.escape(returnTo)}"]`)?.closest('button')
        ?? root?.querySelector<HTMLElement>(`[data-ec-day="${parseLocalDate(iso).getTime()}"] [data-slot=event-calendar-more]`);
      if (!target) return;
      returned.current = true;
      // A viewer who has already moved on keeps their place.
      if (!document.activeElement || document.activeElement.matches('body, main')) target.focus();
      onReturned?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [returnTo, onReturned, shown, milestones, events, loading]);
  const openedTask = opened?.kind === 'task' ? shown.find((task) => task.id === opened.id) : undefined;

  // Every view loads the month grid of the shown day, so only a change of month asks for more.
  const loadWindow = useMemo(() => loadWindowFor(anchor, weekStartsOn), [anchor, weekStartsOn]);
  useEffect(() => {
    setLoaded((current) => (current && current.from === loadWindow.from && current.to === loadWindow.to ? current : loadWindow));
  }, [loadWindow]);
  const handleClick = useCallback(
    (occ: EventCalendarOccurrence<WorkItem>, event: React.MouseEvent) => {
      if (occ.event.data) openItem(occ.event.data, event.currentTarget as HTMLElement);
    },
    [openItem],
  );

  const settled = !loading && !emptyMonth?.pending && !emptyMonth?.unavailable && (emptyMonth !== undefined || noMatch !== undefined);
  const shownPeriod = useMemo(() => periodRange(view, anchor, weekStartsOn), [view, anchor, weekStartsOn]);
  const nearest = useMemo(
    () => nearestOutside(shown, milestones, shownPeriod),
    [shown, milestones, shownPeriod],
  );
  const emptyNode = emptyMonth?.unavailable
    ? null
    : emptyMonth?.pending || loading
      ? <p role="status">{t('lib.loading', 'Loading events')}</p>
      : <div className="space-y-2"><p>{t('empty', 'Nothing due in this period')}</p>{emptyMonth?.action}</div>;
  const viewContext = useMemo<WorkViewContextValue>(() => ({
    today, loading: Boolean(loading), phone, open: openItem, totals: partial?.totals ?? null, day, pickDay, returnTo, empty: emptyNode,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- emptyNode is rebuilt from the inputs listed here
  }), [today, loading, phone, openItem, partial, day, pickDay, returnTo, emptyMonth?.pending, emptyMonth?.unavailable, emptyMonth?.action, t]);

  const components = useMemo<NonNullable<EventCalendarProps<WorkItem>['components']>>(() => ({
    week: WeekView,
    day: DayView,
    agenda: WorkAgendaView,
    ...(phone ? { month: WorkPhoneMonthView } : {}),
  }), [phone]);

  return (
    <div ref={rootRef} className="flex min-h-0 flex-col" data-testid="work-calendar">
      <WorkViewProvider value={viewContext}>
        <EventCalendar<WorkItem>
          events={events}
          view={view}
          date={anchor}
          views={['month', 'week', 'day', 'agenda']}
          agendaDayCount={31}
          locale={locale}
          loading={loading}
          interactions={{ drag: true, resize: false, selectSlot: false }}
          maxEventsPerCell={0}
          onEventUpdate={handleUpdate}
          onEventClick={handleClick}
          onDateChange={changeDate}
          onViewChange={(next) => changeView(next as WorkViewName)}
          i18n={{
            labels: {
              noEvents: t('empty', 'Nothing due in this period'),
              allDay,
              more: (count: number) => t('lib.more', '+{{count}} more', { count }),
              loading: t('lib.loading', 'Loading events'),
              event: t('lib.event', 'event'),
              events: (count: number) => t('lib.events', { defaultValue_one: '{{count}} event', defaultValue_other: '{{count}} events', count }),
              selectView: t('lib.selectView', 'Select view'),
              dropNotAllowed: t('lib.dropNotAllowed', "Can't place here"),
              continues: t('lib.continues', 'continues'),
            },
          }}
          fixedWeeks={false}
          style={{ '--ec-work-cols': workColumns } as React.CSSProperties}
          className={cn(
            'text-control! [&_*]:border-border [&_[data-weekend=true]]:bg-muted/50',
            view === 'month' && !phone && 'min-h-[34rem] flex-1 has-[[data-testid=work-calendar-empty-month]]:min-h-0 has-[[data-testid=work-calendar-no-match]]:min-h-0',
          )}
          classNames={{
            monthView: 'border-t-0',
            monthRow: 'min-h-28 grid-cols-(--ec-work-cols)!',
            monthHeader: 'grid-cols-(--ec-work-cols)! bg-muted/40 text-muted-foreground',
            moreIndicator: 'text-primary-text hover:text-primary-text hover:underline',
            morePopover: 'w-72!',
          }}
          renderEvent={({ occurrence, view: shownIn }) => (occurrence.event.data
            ? <WorkChipBody item={occurrence.event.data} showWho={shownIn === 'week' || shownIn === 'day'} />
            : null)}
          renderMonthCell={({ day, segments, isToday, isOutside }) => (
            <WorkMonthCell day={day} segments={segments as never} isToday={isToday} isOutside={isOutside} />
          )}
          renderMoreContent={({ day, segments }) => <WorkMoreContent day={day} segments={segments as never} />}
        >
          <div className={cn('flex min-h-0 flex-1 flex-col', !phone && 'overflow-hidden rounded-card border border-border bg-card')}>
            <WorkToolbar view={view} onView={changeView} today={today} phone={phone} filters={filters} scopeNote={scopeNote} help={help} />
            <Content
              settled={settled}
              emptyMonth={emptyMonth}
              noMatch={noMatch}
              view={view}
              nearest={nearest}
              components={components}
              weekStartsOn={weekStartsOn}
              className={cn(!phone && view !== 'month' && 'min-h-0')}
            />
          </div>
        </EventCalendar>
      </WorkViewProvider>
      <ConfirmDialog
        open={pendingMove !== null}
        tone="default"
        title={t('move.confirmTitle', 'Move task due date?')}
        description={pendingMove
          ? pendingMove.task.start_date && pendingMove.patch.start_date
            ? t('move.confirmRangeBody', '{{task}} will move its dates: start {{startFrom}} to {{startTo}}, due {{dueFrom}} to {{dueTo}}. The current dates will be replaced.', {
              task: pendingMove.task.name,
              startFrom: formatDay(pendingMove.task.start_date),
              startTo: formatDay(pendingMove.patch.start_date),
              dueFrom: formatDay(pendingMove.task.end_date),
              dueTo: formatDay(pendingMove.patch.end_date),
            })
            : t('move.confirmBody', '{{task}} will move from {{from}} to {{to}}. The current due date will be replaced.', {
              task: pendingMove.task.name,
              from: formatDay(pendingMove.task.end_date),
              to: formatDay(pendingMove.patch.end_date),
            })
          : ''}
        confirmLabel={t('move.confirm', 'Move task')}
        loading={savingMove}
        onConfirm={() => { void confirmMove(); }}
        onCancel={cancelMove}
      />
      {drawer && (
        <WorkItemDrawer
          item={opened}
          task={openedTask}
          canMove={openedTask ? canMoveTask(openedTask) : false}
          tasks={shown}
          loaded={loaded}
          weekStartsOn={weekStartsOn}
          saving={savingMove}
          onClose={closeDrawer}
          onOpen={(item) => { closeDrawer(); onOpenItem?.(item); }}
          onMove={(task, patch) => {
            onMoveIntent?.(task);
            void commitMove(task, patch).then((saved) => { if (saved) closeDrawer(); });
          }}
        />
      )}
    </div>
  );
};
