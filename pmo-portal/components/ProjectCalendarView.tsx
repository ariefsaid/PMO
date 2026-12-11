import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { cn } from '@/src/components/ui';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { useIsDesktop } from '@/src/components/ui/useIsDesktop';
import {
  buildMonthMatrix,
  monthLabel,
  addMonths,
  todayCursor,
  parseLocalDate,
  type MonthCursor,
} from '@/src/lib/calendar/monthMatrix';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { MilestoneDate } from '@/src/lib/db/milestones';
import { formatWeekdayMonthDay, formatWeekdayShort } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { getDateFnsLocale } from '@/src/lib/locale/activeLocale';
import { useOrgToday } from '@/src/hooks/useOrgToday';

type CalEventKind = 'start' | 'end' | 'milestone';

interface CalEvent {
  kind: CalEventKind;
  /** YYYY-MM-DD (local — no TZ shift). */
  iso: string;
  projectId: string;
  /** Visible chip text: project name (start/end) or project + phase name (phase event). */
  label: string;
  /** Accessible button name. */
  ariaLabel: string;
  /** Contractual project identity, with phase context for milestones. */
  contractualTitle: string;
}

interface ProjectCalendarViewPropsBase {
  /** Already RLS-scoped + filtered by Projects.tsx. */
  projects: ProjectWithRefs[];
  /** From useProjectsMilestoneDates (undefined while loading). */
  milestoneDates: MilestoneDate[] | undefined;
  isPending?: boolean;
  onOpenProject: (id: string) => void;
  /** Test seam: force the initial displayed month (defaults to todayCursor()). */
  initialCursor?: MonthCursor;
  /**
   * Controlled month (#716): when `onCursorChange` is supplied the caller owns the displayed month
   * (Projects keeps it in the URL working set so a return from a record lands on the same month).
   */
  cursor?: MonthCursor;
  onCursorChange?: (next: MonthCursor) => void;
}

export type ProjectCalendarViewProps = ProjectCalendarViewPropsBase & (
  | { isError?: boolean; onRetry: () => void }
  | { isError?: false; onRetry?: () => void }
);

/** Short weekday names in the UI language, starting on the language's first weekday (Sunday en, Monday id). */
function weekdayHeaders(weekStartsOn: 0 | 1): string[] {
  // 2026-11-01 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => formatWeekdayShort(new Date(2026, 10, 1 + ((i + weekStartsOn) % 7))));
}

/** Chip token classes — one consistent, high-legibility event treatment in both themes. */
function chipClass(_kind: CalEventKind): string {
  return 'border border-border border-l-2 border-primary/40 bg-secondary text-foreground';
}

/** Derive the flat event list from projects (start/end) + dated milestones. */
function deriveEvents(
  projects: ProjectWithRefs[],
  milestoneDates: MilestoneDate[] | undefined,
  t: TFunction,
): CalEvent[] {
  const events: CalEvent[] = [];
  const nameById = new Map(projects.map((p) => [p.id, projectDisplayName(p)]));
  const contractualNameById = new Map(projects.map((p) => [p.id, p.name]));
  for (const p of projects) {
    if (p.start_date) {
      events.push({
        kind: 'start',
        iso: p.start_date,
        projectId: p.id,
        label: projectDisplayName(p),
        ariaLabel: t('projects:calendar.startAria', '{{project}} — start', { project: projectDisplayName(p) }),
        contractualTitle: p.name,
      });
    }
    if (p.end_date) {
      events.push({
        kind: 'end',
        iso: p.end_date,
        projectId: p.id,
        label: projectDisplayName(p),
        ariaLabel: t('projects:calendar.endAria', '{{project}} — end', { project: projectDisplayName(p) }),
        contractualTitle: p.name,
      });
    }
  }
  for (const m of milestoneDates ?? []) {
    const projectName = nameById.get(m.projectId);
    const contractualName = contractualNameById.get(m.projectId);
    // A milestone for a project not in the visible set is skipped (defensive).
    if (!projectName || !contractualName) continue;
    events.push({
      kind: 'milestone',
      iso: m.targetDate,
      projectId: m.projectId,
      label: t('projects.calendar.phaseEventLabel', '{{project}} · {{phase}}', {
        project: projectName,
        phase: m.name,
      }),
      ariaLabel: t('projects.calendar.phaseEventAriaLabel', '{{project}} (Phase: {{phase}})', {
        project: projectName,
        phase: m.name,
      }),
      contractualTitle: `${contractualName} · ${m.name}`,
    });
  }
  return events;
}

/** A clickable project event chip (start/end). */
const ProjectEventChip: React.FC<{ event: CalEvent; onOpen: (id: string) => void }> = ({
  event,
  onOpen,
}) => (
  <button
    type="button"
    onClick={() => onOpen(event.projectId)}
    aria-label={event.ariaLabel}
    title={event.contractualTitle}
    className={cn(
      'block w-full truncate rounded px-1.5 py-0.5 text-left text-sm font-medium',
      'hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
      chipClass(event.kind),
    )}
  >
    {event.label}
  </button>
);

/** A clickable milestone chip — opens the milestone's project (AC-IFW-CAL-01). */
const MilestoneEventChip: React.FC<{ event: CalEvent; onOpen: (id: string) => void }> = ({
  event,
  onOpen,
}) => (
  <button
    type="button"
    onClick={() => onOpen(event.projectId)}
    aria-label={event.ariaLabel}
    title={event.contractualTitle}
    className={cn(
      'block w-full truncate rounded px-1.5 py-0.5 text-left text-sm font-medium',
      'hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
      chipClass('milestone'),
    )}
  >
    {event.label}
  </button>
);

const EventChip: React.FC<{ event: CalEvent; onOpen: (id: string) => void }> = ({
  event,
  onOpen,
}) =>
  event.kind === 'milestone' ? (
    <MilestoneEventChip event={event} onOpen={onOpen} />
  ) : (
    <ProjectEventChip event={event} onOpen={onOpen} />
  );

/**
 * Read-only Project Calendar (FR-CAL-001..007). Desktop = a hand-rolled month grid;
 * below the md breakpoint = a day-grouped agenda list (single-render via useIsDesktop).
 * Events: project start_date / end_date (navigate on click) + milestone target_date
 * (display-only in v1). No heavy calendar dependency — native Date + Intl only.
 */
const ProjectCalendarView: React.FC<ProjectCalendarViewProps> = ({
  projects,
  milestoneDates,
  isPending,
  isError,
  onRetry,
  onOpenProject,
  initialCursor,
  cursor: controlledCursor,
  onCursorChange,
}) => {
  const { t } = useTranslation();
  // The organisation's day (#1126): the grid's today ring marks it, so it is right whatever the device's clock says.
  const today = useOrgToday();
  const [localCursor, setLocalCursor] = useState<MonthCursor>(initialCursor ?? todayCursor());
  const controlled = onCursorChange !== undefined;
  const cursor = controlled ? (controlledCursor ?? todayCursor()) : localCursor;
  const moveTo = (next: MonthCursor) => (controlled ? onCursorChange(next) : setLocalCursor(next));
  const isDesktop = useIsDesktop();

  const events = useMemo(
    () => deriveEvents(projects, milestoneDates, t),
    [projects, milestoneDates, t],
  );

  // Events keyed by day, only for the displayed month (the grid renders adjacent-month
  // cells but events live only on in-month days — agenda + empty-state derive from this).
  const monthIso = `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}`;
  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const ev of events) {
      if (!ev.iso.startsWith(`${monthIso}-`)) continue;
      const list = map.get(ev.iso);
      if (list) list.push(ev);
      else map.set(ev.iso, [ev]);
    }
    return map;
  }, [events, monthIso]);

  const monthEventCount = useMemo(
    () => Array.from(eventsByDay.values()).reduce((n, l) => n + l.length, 0),
    [eventsByDay],
  );

  const goPrev = () => moveTo(addMonths(cursor, -1));
  const goNext = () => moveTo(addMonths(cursor, 1));
  const goToday = () => moveTo(todayCursor());

  const nav = (
    <div className="mb-3 flex items-center gap-2">
      <Button variant="outline" size="icon" onClick={goPrev} aria-label={t('projects.calendar.previousMonth', 'Previous month')}>
        <Icon name="back" />
      </Button>
      <Button variant="outline" size="icon" onClick={goNext} aria-label={t('projects.calendar.nextMonth', 'Next month')}>
        <Icon name="chev" />
      </Button>
      <Button variant="outline" size="sm" onClick={goToday} aria-label={t('projects.calendar.goToday', 'Go to today')}>
        {t('projects.calendar.today', 'Today')}
      </Button>
      <h2 className="ml-1 text-[15px] font-semibold">{monthLabel(cursor.year, cursor.month)}</h2>
    </div>
  );

  const emptyOverlay =
    monthEventCount === 0 ? (
      <div className="mt-3">
        <ListState variant="empty" icon="cal" title={t('projects.calendar.noEventsTitle', 'No events this month')}
          sub={t('projects.calendar.noEventsSub', 'No project or phase target dates fall in this month.')}
        />
      </div>
    ) : null;

  if (isPending) return <ListState variant="loading" rows={3} />;
  if (isError) return <ListState variant="error" title={t('projectDetail.milestones.errorTitle', "Couldn't load phases")} onRetry={onRetry} />;

  if (isDesktop) {
    const weekStartsOn = getDateFnsLocale().options?.weekStartsOn === 1 ? 1 : 0;
    const weeks = buildMonthMatrix(cursor.year, cursor.month, weekStartsOn, today);
    return (
      <div>
        {nav}
        <div
          data-testid="calendar-month-grid"
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <div className="grid grid-cols-7 border-b border-border">
            {weekdayHeaders(weekStartsOn).map((d) => (
              <div
                key={d}
                className="px-2 py-1.5 text-sm font-semibold text-muted-foreground"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {weeks.flat().map((cell) => {
              const dayEvents = cell.inMonth ? eventsByDay.get(cell.iso) ?? [] : [];
              return (
                <div
                  key={cell.iso}
                  data-testid={`calendar-cell-${cell.iso}`}
                  className={cn(
                    'min-h-[88px] border-b border-r border-border p-1',
                    // Adjacent-month cells de-emphasise through the surface tint alone;
                    // the day number keeps the full muted token so it stays ≥4.5:1 (axe
                    // color-contrast on the 11px figure).
                    !cell.inMonth && 'bg-secondary/30 text-muted-foreground',
                    cell.isToday && cell.inMonth && 'ring-1 ring-inset ring-primary',
                  )}
                >
                  <div
                    className={cn(
                      'mb-1 px-1 text-sm font-semibold',
                      cell.isToday && cell.inMonth && 'text-primary',
                    )}
                  >
                    {cell.day}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {dayEvents.map((ev, i) => (
                      <EventChip key={`${ev.kind}-${ev.projectId}-${i}`} event={ev} onOpen={onOpenProject} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {emptyOverlay}
      </div>
    );
  }

  // Mobile: day-grouped agenda of the displayed month, chronological.
  const days = Array.from(eventsByDay.keys()).sort();
  return (
    <div>
      {nav}
      <div
        data-testid="calendar-agenda"
        className="overflow-hidden rounded-lg border border-border bg-card"
      >
        {days.map((iso) => {
          const date = parseLocalDate(iso);
          const heading = formatWeekdayMonthDay(date);
          return (
            <div key={iso} className="border-b border-border p-3 last:border-b-0">
              <div className="mb-1.5 text-sm font-semibold">{heading}</div>
              <div className="flex flex-col gap-1">
                {(eventsByDay.get(iso) ?? []).map((ev, i) => (
                  <EventChip key={`${ev.kind}-${ev.projectId}-${i}`} event={ev} onOpen={onOpenProject} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {emptyOverlay}
    </div>
  );
};

export default ProjectCalendarView;
