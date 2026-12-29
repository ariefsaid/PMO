import { Badge } from '@/src/components/reui/badge';
import { Cascader, CascaderContent, CascaderEmpty, CascaderList, CascaderTrigger } from '@/src/components/reui/cascader/cascader';
import { CascaderItems } from '@/src/components/reui/cascader/cascader-item';
import { CascaderInput, CascaderNav, CascaderValue } from '@/src/components/reui/cascader/cascader-nav';
import { EventCalendar } from '@/src/components/reui/event-calendar/event-calendar';
import { EventCalendarContent } from '@/src/components/reui/event-calendar/event-calendar-content';
import { Filters } from '@/src/components/reui/filters/filters';
import { createFilterQuery, createFilterRule } from '@/src/components/reui/filters/filters-query';
import { Gantt } from '@/src/components/reui/gantt/gantt';
import { GanttNav, GanttNavNext, GanttNavPrev, GanttNavToday, GanttScaleSwitcher, GanttTitle } from '@/src/components/reui/gantt/gantt-nav';
import { GanttView } from '@/src/components/reui/gantt/gantt-view';
import { TooltipProvider } from '@/src/components/shadcn/tooltip';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import type { GalleryPart, Sample } from '../galleryTypes';
import { GridSample, Narrow, Row, Stack } from '../helpers';

const day = (date: number) => new Date(Date.UTC(2026, 5, date));

const cascader = (s: Sample, value: string, disabled = false) => (
  <Cascader defaultValue={value} disabled={disabled} items={[
    { value: 'group', label: s.w.group, children: [{ value: 'a', label: s.w.itemA }, { value: 'b', label: s.w.itemB, disabled: true }] },
    { value: 'long', label: s.long },
  ]}>
    <CascaderTrigger aria-label={s.w.item}><CascaderValue placeholder={s.w.select} /></CascaderTrigger>
    <CascaderContent><CascaderNav><CascaderInput placeholder={s.w.search} /></CascaderNav><CascaderEmpty>{s.w.emptyTitle}</CascaderEmpty><CascaderList><CascaderItems /></CascaderList></CascaderContent>
  </Cascader>
);

const filters = (s: Sample, flags: { disabled?: boolean; readOnly?: boolean; empty?: boolean }) => (
  <Filters<string> size="sm" disabled={flags.disabled} readOnly={flags.readOnly}
    fields={[{ id: 'item', label: s.w.item, type: 'select', options: [{ value: 'a', label: s.w.itemA }, { value: 'c', label: s.long }], operators: [{ value: 'is', label: s.w.is, arity: 'one' }] }]}
    defaultQuery={createFilterQuery<string>(flags.empty ? [] : [createFilterRule<string>({ id: 'rule', path: ['item'], operator: 'is', value: 'c' })])} />
);

const calendar = (s: Sample, view: 'month' | 'week' | 'agenda', loading = false) => (
  <EventCalendar defaultView={view} defaultDate={day(10)} locale={getDateFnsLocale()} loading={loading} interactions={{ drag: false, resize: false, selectSlot: false }}
    events={loading ? [] : [{ id: 'a', title: s.w.itemA, start: day(9), end: day(10), allDay: true }, { id: 'b', title: s.long, start: day(10), end: day(13), allDay: true }]}>
    <div className="overflow-auto" style={{ height: 384 }}><EventCalendarContent /></div>
  </EventCalendar>
);

export const reuiParts: GalleryPart[] = [
  { id: 'reui/badge', states: [
    { state: 'variants', draw: (s) => <Row>{(['default', 'secondary', 'outline', 'info', 'success', 'warning', 'destructive'] as const).map((variant) => <Badge key={variant} variant={variant}>{s.w.waiting}</Badge>)}</Row> },
    { state: 'sizes', draw: (s) => <Row>{(['xs', 'sm', 'default', 'lg', 'xl'] as const).map((size) => <Badge key={size} size={size}>{s.w.waiting}</Badge>)}<Badge radius="full">{s.w.waiting}</Badge></Row> },
    { state: 'long', draw: (s) => <Narrow><Badge>{s.long}</Badge><Badge>{s.money}</Badge></Narrow> },
  ] },
  { id: 'reui/cascader', states: [
    { state: 'opens', draw: (s) => cascader(s, 'a') },
    { state: 'disabled', draw: (s) => cascader(s, 'a', true) },
    { state: 'long', draw: (s) => <Narrow>{cascader(s, 'long')}</Narrow> },
  ] },
  { id: 'reui/data-grid', states: [
    { state: 'long', draw: (s) => <GridSample s={s} /> },
    { state: 'loading', draw: (s) => <GridSample s={s} state="loading" /> },
    { state: 'empty', draw: (s) => <GridSample s={s} state="empty" /> },
  ] },
  { id: 'reui/event-calendar', states: [
    { state: 'long', draw: (s) => <Stack>{calendar(s, 'month')}{calendar(s, 'week')}{calendar(s, 'agenda')}</Stack> },
    { state: 'loading', draw: (s) => calendar(s, 'month', true) },
  ] },
  { id: 'reui/filters', states: [
    { state: 'long', draw: (s) => filters(s, {}) },
    { state: 'empty', draw: (s) => filters(s, { empty: true }) },
    { state: 'disabled', draw: (s) => filters(s, { disabled: true }) },
    { state: 'readOnly', draw: (s) => filters(s, { readOnly: true }) },
  ] },
  { id: 'reui/gantt', states: [
    { state: 'long', draw: (s) => (
      <TooltipProvider>
        <Gantt defaultDate={day(10)} defaultScale="month" timeZone="UTC" locale={getDateFnsLocale()} scheduleMode="single" interactions={{ drag: false, resize: false, selectSlot: false }}
          resources={[{ id: 'a', title: s.w.itemA }, { id: 'b', title: s.long }]}
          events={[{ id: 'a1', title: s.w.itemA, start: day(2), end: day(9), allDay: true, resourceId: 'a', progress: 100 }, { id: 'b1', title: s.long, start: day(8), end: day(20), allDay: true, resourceId: 'b', progress: 40 }]}>
          <GanttNav><GanttNavToday /><GanttScaleSwitcher /><GanttNavPrev /><GanttNavNext /><GanttTitle /></GanttNav>
          <div style={{ height: 240 }}><GanttView /></div>
        </Gantt>
      </TooltipProvider>
    ) },
  ] },
];
