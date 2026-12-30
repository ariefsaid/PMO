/**
 * The views of the work calendar that the event calendar's own views do not draw: the month cell, the
 * week and day columns (whole-day items, no hours), the agenda, and the phone's month. Every one is
 * plugged in through the library's own hooks (`renderMonthCell`, `renderMoreContent`, `components`),
 * and every item stays the library's own event button, so dragging, keyboard and naming come with it.
 */
import React, { useMemo, useState } from 'react';
import { useWork } from './workViewContext';
import { useTranslation } from 'react-i18next';
import { addDays } from 'date-fns/addDays';
import {
  EventCalendarViewContext,
  useEventCalendarDay,
  useEventCalendarNavigation,
  useEventCalendarOccurrences,
  useEventCalendarSettings,
} from '@/src/components/reui/event-calendar/event-calendar';
import { EventCalendarEvent } from '@/src/components/reui/event-calendar/event-calendar-event';
import { EventCalendarMoreIndicator } from '@/src/components/reui/event-calendar/event-calendar-month-view';
import { zonedStartOfDay } from '@/src/components/reui/event-calendar/event-calendar-lib';
import type { EventCalendarOccurrence, EventCalendarSegment } from '@/src/components/reui/event-calendar/event-calendar-types';
import { Icon } from '@/src/components/blocks/Icon';
import { LateText } from '@/src/components/blocks/LateText';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { cn } from '@/src/components/shadcn/cn';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { toIso } from '@/src/lib/calendar/monthMatrix';
import { columnHeading, dayFullName, dayMonthShort, dayNumber, weekdayLongDayMonth, weekdayLongDayMonthLong, weekdayShort } from '@/src/lib/calendar/dayLabels';
import type { WorkItem } from '@/src/lib/calendar/workCalendar';

/**
 * Chip surfaces. The library tints a chip with the event colour: a quiet grey surface says "an item"
 * and red is left for late alone. A phase is outlined, a finished item is greyed text on the same grey.
 */
const CHIP = 'h-auto items-start gap-0 rounded-md bg-muted px-2 py-1 inset-ring-0 hover:bg-muted/70 dark:bg-muted dark:hover:bg-muted/70 data-selected:bg-muted data-selected:ring-2 data-selected:ring-ring';
const PHASE_CHIP = 'bg-card inset-ring inset-ring-input-subtle hover:bg-card dark:bg-card dark:hover:bg-card data-selected:bg-card';
const chipClass = (item: WorkItem | undefined) => cn(CHIP, item?.kind === 'milestone' && PHASE_CHIP);

/** The words of one item: name first, then how late, then the phase mark and project, then (wide views) who. */
export const WorkChipBody: React.FC<{ item: WorkItem; showWho?: boolean }> = ({ item, showWho }) => {
  const { t } = useTranslation('calendar');
  const late = item.lateDays !== null ? t('item.late', { count: item.lateDays }) : null;
  const where = [item.kind === 'milestone' ? t('item.phase') : null, item.projectName].filter(Boolean).join(' · ');
  return (
    <span data-work-item={item.id} className="flex min-w-0 flex-1 flex-col items-start text-left leading-snug">
      <span className={cn('block max-w-full font-medium wrap-anywhere group-data-[multi=true]/work-cell:truncate', item.done ? 'text-muted-foreground' : 'text-foreground')}>
        {item.done && <><span aria-hidden>✓ </span><span className="sr-only">{t('item.done')}</span></>}
        {item.name}
      </span>
      {late && <LateText tone="destructive" className="block max-w-full text-xs! font-medium">{late}</LateText>}
      {where && <span className="block max-w-full text-xs text-muted-foreground wrap-anywhere group-data-[multi=true]/work-cell:truncate">{where}</span>}
      {showWho && item.assigneeName && <span className="block max-w-full text-xs text-muted-foreground wrap-anywhere">{item.assigneeName}</span>}
    </span>
  );
};

const itemOf = (segment: EventCalendarSegment<WorkItem>) => segment.occurrence.event.data;

const Chip: React.FC<{ segment: EventCalendarSegment<WorkItem>; className?: string }> = ({ segment, className }) => (
  <EventCalendarEvent segment={segment} className={cn(chipClass(itemOf(segment)), className)} />
);

/** Items a month cell shows before "+N more". */
export const MONTH_CELL_ITEMS = 2;

/** `renderMonthCell`: the day number, "+N more" beside it, and two items; one lone item may wrap. */
export const WorkMonthCell: React.FC<{
  day: Date;
  segments: { allDay: EventCalendarSegment<WorkItem>[]; timed: EventCalendarSegment<WorkItem>[] };
  isToday: boolean;
  isOutside: boolean;
}> = ({ day, segments, isToday: libToday, isOutside }) => {
  const { today, loading, totals } = useWork();
  const isToday = today ? toIso(day) === today : libToday;
  const all = [...segments.allDay, ...segments.timed];
  const shown = all.slice(0, MONTH_CELL_ITEMS);
  const hidden = Math.max(all.length, totals?.get(toIso(day)) ?? 0) - shown.length;
  return (
    <div data-multi={all.length > 1} className="group/work-cell flex min-h-0 min-w-0 flex-1 flex-col gap-1 p-1">
      <div className="flex items-center justify-between gap-1">
        <span
          data-slot="event-calendar-month-day-number"
          aria-current={isToday ? 'date' : undefined}
          className={cn(
          'flex h-6 min-w-6 items-center rounded-full px-1.5',
          isToday ? 'justify-center bg-primary px-0 font-semibold text-primary-foreground' : isOutside && 'text-muted-foreground',
        )}
        >
          {day.getDate()}
        </span>
        {hidden > 0 && <EventCalendarMoreIndicator day={day} count={hidden} segments={all} />}
      </div>
      {shown.map((segment) => <Chip key={segment.occurrence.key} segment={segment} />)}
      {loading && all.length === 0 && !isOutside && day.getDate() % 3 === 1 && <Skeleton data-testid="work-calendar-skeleton" className="h-9" />}
    </div>
  );
};

/** `renderMoreContent`: the whole day, named, in the library's popover. */
export const WorkMoreContent: React.FC<{ day: Date; segments: EventCalendarSegment<WorkItem>[] }> = ({ day, segments }) => {
  const { t } = useTranslation('calendar');
  const { totals } = useWork();
  const mixed = segments.some((segment) => itemOf(segment)?.kind === 'milestone');
  const date = weekdayLongDayMonth(day);
  return (
    <div className="flex flex-col gap-2 p-1">
      <p className="font-semibold text-foreground">{t(mixed ? 'more.mixed' : 'more.tasks', { count: Math.max(segments.length, totals?.get(toIso(day)) ?? 0), date })}</p>
      <div className="flex flex-col gap-1">
        {segments.map((segment) => <Chip key={segment.occurrence.key} segment={segment} />)}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Week and day: columns of whole-day items, no hours.
// ---------------------------------------------------------------------------

// The weekend columns are narrower; WorkCalendar sets --ec-work-cols from the real weekend days of the locale.
const WEEK_COLUMNS = 'grid-cols-(--ec-work-cols)';

const DayColumn: React.FC<{ day: Date }> = ({ day }) => {
  const settings = useEventCalendarSettings();
  const { segments } = useEventCalendarDay<WorkItem>(day);
  const all = [...segments.allDay, ...segments.timed];
  const weekend = settings.weekendDays.includes(day.getDay());
  return (
    <div
      role="group"
      aria-label={dayFullName(day)}
      data-ec-day={zonedStartOfDay(day, settings.timeZone).getTime()}
      data-weekend={weekend || undefined}
      className={cn('flex min-h-72 min-w-0 flex-col gap-1.5 border-e border-border p-2 last:border-e-0', weekend && 'bg-muted/50')}
    >
      {all.map((segment) => <Chip key={segment.occurrence.key} segment={segment} />)}
    </div>
  );
};

export const WorkDaysView: React.FC<{ view: 'week' | 'day' }> = ({ view }) => {
  const { visibleRange } = useEventCalendarNavigation();
  const { today } = useWork();
  const days = useMemo(() => {
    const out: Date[] = [];
    for (let day = visibleRange.start; day < visibleRange.end; day = addDays(day, 1)) out.push(day);
    return out;
  }, [visibleRange]);
  const grid = view === 'week' ? WEEK_COLUMNS : 'grid-cols-1';
  return (
    <EventCalendarViewContext.Provider value={{ view }}>
      <div data-slot="work-days-view" data-view={view} className="flex min-h-0 flex-1 flex-col">
        <div className={cn('grid border-b border-border bg-muted/40 text-muted-foreground', grid)}>
          {days.map((day) => (
            <div
              key={day.getTime()}
              className={cn('min-w-0 truncate px-2 py-2', today && toIso(day) === today && 'font-semibold text-primary-text')}
            >
              {columnHeading(day, view === 'day')}
            </div>
          ))}
        </div>
        <div className={cn('grid min-h-0 flex-1', grid)}>
          {days.map((day) => <DayColumn key={day.getTime()} day={day} />)}
        </div>
      </div>
    </EventCalendarViewContext.Provider>
  );
};

// ---------------------------------------------------------------------------
// Agenda (desktop rows, phone groups) and the phone's month.
// ---------------------------------------------------------------------------

interface Row { item: WorkItem; occurrence: EventCalendarOccurrence<WorkItem>; iso: string }

/** The occurrences of the period, one row each, in date order. The agenda's range is a month. */
function useRows(): Row[] {
  const occurrences = useEventCalendarOccurrences<WorkItem>();
  return useMemo(() => occurrences.flatMap((occurrence): Row[] => {
    const item = occurrence.event.data;
    return item ? [{ item, occurrence, iso: toIso(occurrence.start) }] : [];
  }).sort((a, b) => a.iso.localeCompare(b.iso)), [occurrences]);
}

const rowSub = (row: Row, t: (key: string) => string, withWho: boolean) => [
  row.item.kind === 'milestone' ? t('item.phase') : null,
  row.item.projectName,
  withWho ? row.item.assigneeName : null,
].filter(Boolean).join(' · ');

/** One agenda row: the item's name and where it sits, how late, and a chevron. A real button, 44px high. */
const AgendaRow: React.FC<{ row: Row; phone?: boolean; lateInSub?: boolean }> = ({ row, phone, lateInSub }) => {
  const { t } = useTranslation('calendar');
  const { open } = useWork();
  const late = row.item.lateDays !== null ? t('item.late', { count: row.item.lateDays }) : null;
  const sub = rowSub(row, t as never, !phone);
  const kind = row.item.kind === 'milestone' ? t('eventKind.milestone') : t('eventKind.task');
  return (
    <button
      type="button"
      data-slot="work-agenda-row"
      data-work-item={row.item.id}
      aria-label={[kind, row.occurrence.event.title].join(', ')}
      onClick={(event) => open(row.item, event.currentTarget)}
      className="flex min-h-14 w-full min-w-0 items-center gap-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 max-sm:min-h-11"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('font-medium wrap-anywhere', row.item.done && 'text-muted-foreground')}>{row.item.name}</span>
        <span className="text-muted-foreground wrap-anywhere">
          {late && lateInSub && <LateText tone="destructive" className="font-medium">{late}{sub && ' · '}</LateText>}
          {sub}
        </span>
      </span>
      {late && !lateInSub && <LateText tone="destructive" className="shrink-0 font-medium">{late}</LateText>}
      <Icon name="chev" aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
};

const Empty: React.FC = () => {
  const { empty } = useWork();
  return <div data-testid="work-calendar-agenda-empty" className="py-8 text-center text-control text-muted-foreground">{empty}</div>;
};

const DesktopAgenda: React.FC<{ rows: Row[] }> = ({ rows }) => {
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    rows.forEach((row) => map.set(row.iso, [...(map.get(row.iso) ?? []), row]));
    return [...map.entries()];
  }, [rows]);
  if (groups.length === 0) return <Empty />;
  return (
    <div data-slot="work-agenda" className="px-4">
      {groups.map(([iso, list]) => {
        const day = new Date(`${iso}T00:00:00`);
        return (
          <section key={iso} className="grid grid-cols-[8.25rem_minmax(0,1fr)] border-t border-border first:border-t-0">
            <h3 className="py-2 font-semibold">
              {dayMonthShort(day)}
              <span className="block font-normal text-muted-foreground">{weekdayShort(day)}</span>
            </h3>
            <div className="divide-y divide-border/70">
              {list.map((row) => <AgendaRow key={row.occurrence.key} row={row} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
};

/** A phone list card: rows divided by a line, one per item. */
const PhoneList: React.FC<{ rows: Row[]; lateInSub?: boolean }> = ({ rows, lateInSub }) => (
  <div className="divide-y divide-border/70 rounded-card border border-border bg-card px-4">
    {rows.map((row) => <AgendaRow key={row.occurrence.key} row={row} phone lateInSub={lateInSub} />)}
  </div>
);

const GroupHead: React.FC<{ label: string; count: number }> = ({ label, count }) => (
  <h3 className="mb-2 flex items-baseline justify-between font-semibold">
    {label}
    <span className="font-normal text-muted-foreground">{count}</span>
  </h3>
);

/** The phone's day strip: the week of the chosen day, a dot under each day that holds something. */
const WeekStrip: React.FC<{ days: Date[]; marks: Set<string>; selected: string; onSelect: (iso: string) => void }> = ({ days, marks, selected, onSelect }) => {
  const { t } = useTranslation('calendar');
  return (
    <div role="group" aria-label={t('phone.weekAria')} className="grid grid-cols-7 rounded-card border border-border bg-card p-1">
      {days.map((day) => {
        const iso = toIso(day);
        const on = iso === selected;
        return (
          <button
            key={iso}
            type="button"
            aria-pressed={on}
            aria-label={`${weekdayLongDayMonthLong(day)}${marks.has(iso) ? `, ${t('phone.dayHasItems')}` : ''}`}
            onClick={() => onSelect(iso)}
            className={cn('flex min-h-14 flex-col items-center gap-0.5 rounded-lg py-1.5 text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50', on && 'bg-primary text-primary-foreground')}
          >
            {weekdayShort(day)}
            <b className={cn('text-base font-medium', on ? 'font-semibold text-primary-foreground' : 'text-foreground')}>{dayNumber(day)}</b>
            <i aria-hidden className={cn('size-1.5 rounded-full', marks.has(iso) ? (on ? 'bg-primary-foreground' : 'bg-mark-neutral') : 'bg-transparent')} />
          </button>
        );
      })}
    </div>
  );
};

const PhoneAgenda: React.FC<{ rows: Row[] }> = ({ rows }) => {
  const { t } = useTranslation('calendar');
  const { today, day: picked, pickDay, returnTo } = useWork();
  const { date } = useEventCalendarNavigation();
  const locale = getDateFnsLocale();
  const first = rows[0]?.iso;
  const defaultDay = today && today.slice(0, 7) === toIso(date).slice(0, 7) ? today : first ?? toIso(date);
  const selected = picked ?? defaultDay;
  const [showAllLate, setShowAllLate] = useState(false);
  const selectedDate = new Date(`${selected}T00:00:00`);
  const stripStart = addDays(selectedDate, -((selectedDate.getDay() - (locale.options?.weekStartsOn ?? 0) + 7) % 7));
  const stripDays = Array.from({ length: 7 }, (_, i) => addDays(stripStart, i));
  const marks = new Set(rows.map((row) => row.iso));
  const late = rows.filter((row) => row.item.lateDays !== null).sort((a, b) => (b.item.lateDays ?? 0) - (a.item.lateDays ?? 0));
  const lateKeys = new Set(late.map((row) => row.occurrence.key));
  const groups = new Map<string, Row[]>();
  rows.filter((row) => !lateKeys.has(row.occurrence.key) && row.iso >= selected).forEach((row) => groups.set(row.iso, [...(groups.get(row.iso) ?? []), row]));
  const lateShown = showAllLate || late.slice(2).some((row) => row.item.id === returnTo) ? late : late.slice(0, 2);
  if (rows.length === 0) return <Empty />;
  return (
    <div data-slot="work-agenda-phone" className="pb-4 pt-4">
      <WeekStrip days={stripDays} marks={marks} selected={selected} onSelect={(iso) => pickDay?.(iso)} />
      {late.length > 0 && (
        <section aria-label={t('phone.late')} className="mt-6">
          <GroupHead label={t('phone.late')} count={late.length} />
          <div className="divide-y divide-border/70 rounded-card border border-border bg-card px-4">
            {lateShown.map((row) => <AgendaRow key={row.occurrence.key} row={row} phone lateInSub />)}
            {late.length > lateShown.length && (
              <button type="button" onClick={() => setShowAllLate(true)} className="flex min-h-11 w-full items-center text-left text-primary-text">
                {t('phone.moreLate', { count: late.length - lateShown.length })}
              </button>
            )}
          </div>
        </section>
      )}
      {[...groups.entries()].map(([iso, list]) => {
        const day = new Date(`${iso}T00:00:00`);
        const label = iso === today ? t('phone.today', { date: dayMonthShort(day) }) : weekdayLongDayMonth(day);
        return (
          <section key={iso} aria-label={label} className="mt-6">
            <GroupHead label={label} count={list.length} />
            <PhoneList rows={list} />
          </section>
        );
      })}
    </div>
  );
};

export const WorkAgendaView: React.FC = () => {
  const { phone } = useWork();
  const nav = useEventCalendarNavigation();
  const all = useRows();
  // The agenda is a month: the range reaches into the next one only to keep a fixed length.
  const rows = useMemo(() => all.filter((row) => row.iso >= toIso(nav.date) && row.iso < toIso(new Date(nav.date.getFullYear(), nav.date.getMonth() + 1, 1))), [all, nav.date]);
  return (
    <EventCalendarViewContext.Provider value={{ view: 'agenda' }}>
      <div data-slot="event-calendar-agenda" data-view="agenda">
        {phone ? <PhoneAgenda rows={rows} /> : <DesktopAgenda rows={rows} />}
      </div>
    </EventCalendarViewContext.Provider>
  );
};

/** The phone's month: marks on the days that hold something, the chosen day's items listed under it. */
export const WorkPhoneMonthView: React.FC = () => {
  const { t } = useTranslation('calendar');
  const { today, day: picked, pickDay } = useWork();
  const { visibleRange, activeRange } = useEventCalendarNavigation();
  const rows = useRows();
  const days = useMemo(() => {
    const out: Date[] = [];
    for (let day = visibleRange.start; day < visibleRange.end; day = addDays(day, 1)) out.push(day);
    return out;
  }, [visibleRange]);
  const monthKey = toIso(activeRange.start).slice(0, 7);
  const defaultDay = today && today.slice(0, 7) === monthKey ? today : toIso(activeRange.start);
  const selected = picked && picked.slice(0, 7) === monthKey ? picked : defaultDay;
  const marks = new Set(rows.map((row) => row.iso));
  const list = rows.filter((row) => row.iso === selected);
  const heads = days.slice(0, 7).map((day) => weekdayShort(day));
  const selectedDate = new Date(`${selected}T00:00:00`);
  return (
    <div data-slot="work-phone-month" className="pb-4 pt-4">
      <div role="group" aria-label={t('phone.monthAria')} className="mb-4 rounded-card border border-border bg-card p-2">
        <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
          {heads.map((head) => <span key={head} className="flex h-7 items-center justify-center">{head}</span>)}
        </div>
        <div className="grid grid-cols-7 text-center">
          {days.map((day) => {
            const iso = toIso(day);
            const outside = iso.slice(0, 7) !== monthKey;
            const on = iso === selected;
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={on}
                aria-label={`${dayFullName(day)}${marks.has(iso) ? `, ${t('phone.dayHasItems')}` : ''}`}
                onClick={() => pickDay?.(iso)}
                className={cn('flex h-11 flex-col items-center justify-center rounded-lg text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50', outside && 'text-muted-foreground', on && 'bg-primary text-primary-foreground')}
              >
                {day.getDate()}
                {marks.has(iso) && !outside && <i aria-hidden className={cn('size-1.5 rounded-full', on ? 'bg-primary-foreground' : 'bg-mark-neutral')} />}
              </button>
            );
          })}
        </div>
      </div>
      <h3 className="mb-2 flex items-baseline justify-between font-semibold">
        {weekdayLongDayMonth(selectedDate)}
        <span className="font-normal text-muted-foreground">{list.length}</span>
      </h3>
      {list.length > 0 ? <PhoneList rows={list} /> : <p className="text-control text-muted-foreground">{t('phone.noneThisDay')}</p>}
    </div>
  );
};
