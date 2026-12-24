/**
 * The calendar's toolbar: Today, previous, next, the period, the filters (when the host gives them)
 * and the view switch. Wide screens draw one row inside the calendar card; a phone draws the period
 * large, then Today, the view picker and one Filter button that opens a sheet.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addMonths } from 'date-fns/addMonths';
import { useEventCalendarNavigation } from '@/src/components/reui/event-calendar/event-calendar';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { SelectField } from '@/src/components/blocks/fields/SelectField';
import { Drawer } from '@/src/components/templates/Drawer';
import { HelpPopover } from '@/src/components/blocks/HelpPopover';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { cn } from '@/src/components/shadcn/cn';
import { parseLocalDate } from '@/src/lib/calendar/monthMatrix';
import { periodName, WORK_VIEWS, type WorkViewName } from '@/src/lib/calendar/workCalendar';

/** The filters the host owns. Its address carries them, so the toolbar only shows and changes them. */
export interface WorkCalendarFilters {
  scope: 'all' | 'mine';
  onScope: (scope: 'all' | 'mine') => void;
  /** Choosable projects. The empty value means every project. */
  projects: { value: string; label: string }[];
  project: string;
  onProject: (project: string) => void;
  late: boolean;
  onLate: (late: boolean) => void;
  /** Items the calendar shows with these filters, for the sheet's apply button. */
  shownCount: number;
  /** Any filter on. */
  active: boolean;
  onClear: () => void;
}

export interface WorkToolbarProps {
  view: WorkViewName;
  onView: (view: WorkViewName) => void;
  /** The org day, so "Today" goes to the organisation's today. */
  today?: string;
  phone: boolean;
  filters?: WorkCalendarFilters;
  scopeNote?: string;
  /** The page's one help text; on a phone it sits beside the period, where the hidden page title would have carried it. */
  help?: React.ReactNode;
}

const ProjectPick: React.FC<{ filters: WorkCalendarFilters; className?: string; phone?: boolean }> = ({ filters, className }) => {
  const { t } = useTranslation('calendar');
  const options = useMemo<ComboboxOption[]>(
    () => [{ value: '', label: t('filters.allProjects') }, ...filters.projects],
    [filters.projects, t],
  );
  const loadOptions = useCallback(() => Promise.resolve(options), [options]);
  const selected = options.find((option) => option.value === filters.project) ?? options[0];
  return (
    <Combobox
      label={t('filters.projectLabel')}
      hideLabel
      compact={false}
      value={filters.project || null}
      selectedOption={selected}
      placeholder={t('filters.allProjects')}
      loadOptions={loadOptions}
      onChange={(next) => filters.onProject(next)}
      noun={t('filters.projectLabel').toLocaleLowerCase()}
      nounPlural={t('filters.projectLabel').toLocaleLowerCase()}
      className={className}
    />
  );
};

const ScopeToggle: React.FC<{ filters: WorkCalendarFilters; className?: string }> = ({ filters, className }) => {
  const { t } = useTranslation('calendar');
  return (
    <ViewToggle<'all' | 'mine'>
      ariaLabel={t('filters.scopeAria')}
      variant="segmented"
      semantics="toggle"
      className={className}
      value={filters.scope}
      onChange={filters.onScope}
      options={[{ value: 'all', label: t('filters.all') }, { value: 'mine', label: t('filters.mine') }]}
    />
  );
};

const FilterSheet: React.FC<{ filters: WorkCalendarFilters; open: boolean; onClose: () => void }> = ({ filters, open, onClose }) => {
  const { t } = useTranslation('calendar');
  return (
    <Drawer
      open={open}
      onClose={onClose}
      sheetOnPhone
      title={t('filters.title')}
      footer={(
        <div className="grid w-full grid-cols-2 gap-2">
          <Button variant="outline" className="min-h-11" onClick={filters.onClear} disabled={!filters.active}>{t('filters.clear')}</Button>
          <Button className="min-h-11" onClick={onClose}>{t('filters.apply', { count: filters.shownCount })}</Button>
        </div>
      )}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="font-medium">{t('filters.whose')}</span>
          <ScopeToggle filters={filters} className="grid h-11 w-full grid-cols-2 items-stretch [&>button]:h-full [&>button]:min-h-0 [&>button]:justify-center" />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="font-medium">{t('filters.projectLabel')}</span>
          <ProjectPick filters={filters} phone />
        </div>
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span className="font-medium">{t('filters.lateOnly')}</span>
          <input
            type="checkbox"
            className="size-5 rounded border border-input accent-primary"
            checked={filters.late}
            onChange={(event) => filters.onLate(event.target.checked)}
          />
        </label>
      </div>
    </Drawer>
  );
};

export const WorkToolbar: React.FC<WorkToolbarProps> = ({ view, onView, today, phone, filters, scopeNote, help }) => {
  const { t } = useTranslation('calendar');
  const nav = useEventCalendarNavigation();
  const [sheet, setSheet] = useState(false);
  const locale = getDateFnsLocale();
  const title = periodName(view, nav.date, locale, 'long');
  // The agenda is a month: the library's own step for it is a fixed number of days.
  const step = (direction: 1 | -1) => {
    if (view === 'agenda') nav.goTo(addMonths(nav.date, direction));
    else if (direction === 1) nav.next();
    else nav.prev();
  };
  const goToday = () => (today ? nav.goTo(parseLocalDate(today)) : nav.today());
  const viewLabels: Record<WorkViewName, string> = {
    month: t('view.month', 'Month'), week: t('view.week', 'Week'), day: t('view.day', 'Day'), agenda: t('view.agenda', 'Agenda'),
  };
  const viewOptions = WORK_VIEWS.map((value) => ({ value, label: viewLabels[value] }));

  const tight = 'max-sm:min-h-11 max-sm:min-w-11';
  const nextPrev = (
    <div className="flex items-center gap-1">
      <Button variant="outline" iconOnly className={tight} aria-label={t('previous', 'Previous')} onClick={() => step(-1)}>
        <Icon name="chev" className="rotate-180" />
      </Button>
      <Button variant="outline" iconOnly className={tight} aria-label={t('next', 'Next')} onClick={() => step(1)}>
        <Icon name="chev" />
      </Button>
    </div>
  );

  if (phone) {
    return (
      <div data-testid="work-calendar-toolbar" data-phone className="pt-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 text-page font-semibold" aria-live="polite">{title}</h2>
            {help && <HelpPopover subject={t('title', 'Calendar')}>{help}</HelpPopover>}
          </div>
          {nextPrev}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button variant="outline" className="min-h-11" onClick={goToday}>{t('today', 'Today')}</Button>
          <SelectField
            label={t('viewAria', 'Calendar view')}
            hideLabel
            compact
            inline
            value={view}
            onChange={(next) => onView(next as WorkViewName)}
            options={viewOptions}
          />
          {filters && (
            <Button variant="outline" className="min-h-11 min-w-0 flex-1" onClick={() => setSheet(true)}>
              {t('filters.button')}{filters.active ? ' •' : ''}
            </Button>
          )}
        </div>
        {scopeNote && <p className="mt-2 text-control text-muted-foreground">{scopeNote}</p>}
        {filters && <FilterSheet filters={filters} open={sheet} onClose={() => setSheet(false)} />}
      </div>
    );
  }

  return (
    <div data-testid="work-calendar-toolbar" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
      <div className="flex items-center gap-1">
        <Button variant="outline" className="h-8" onClick={goToday}>{t('today', 'Today')}</Button>
        {nextPrev}
      </div>
      <h2 className="min-w-0 flex-1 truncate px-2 text-base font-semibold text-foreground" aria-live="polite">{title}</h2>
      {filters?.late && (
        <button
          type="button"
          aria-label={t('filters.lateRemove')}
          onClick={() => filters.onLate(false)}
          className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg bg-muted pl-3 pr-2 font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50')}
        >
          {t('filters.late')}
          <Icon name="x" className="size-4" />
        </button>
      )}
      {filters && <ProjectPick filters={filters} className="w-auto min-w-44 max-w-60" />}
      {filters && <ScopeToggle filters={filters} />}
      <ViewToggle<WorkViewName>
        ariaLabel={t('viewAria', 'Calendar view')}
        variant="segmented"
        value={view}
        onChange={onView}
        options={viewOptions}
      />
      {scopeNote && <p className="basis-full text-control text-muted-foreground">{scopeNote}</p>}
    </div>
  );
};
