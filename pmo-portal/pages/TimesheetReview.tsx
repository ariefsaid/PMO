import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { usePageSize } from '@/src/hooks/usePageSize';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { Drawer } from '@/src/components/templates/Drawer';
import { ListPage } from '@/src/components/templates/ListPage';
import { Card } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { ExportButton } from '@/src/components/export';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useTimesheetsForReview } from '@/src/hooks/useTimesheets';
import { useOpenParam } from '@/src/hooks/useOpenParam';
import type { TimesheetForReview } from '@/src/lib/db/timesheets';
import { formatDay, formatNumberMax2 } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { datesInWeek, entriesToGridRows, gridDaysForWeek } from './timesheets/timesheetWeekModel';
import { WeekHoursTable } from './timesheets/WeekHoursTable';
import { timesheetReviewSearchMatches, TIMESHEET_REVIEW_LIST_ID } from './my-work/timesheetReviewList';
import type { TFunction } from 'i18next';
import { ListFilterChips } from './lists/ListFilterChips';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
const REVIEW_PAGE_SIZE = 25;

function shiftIsoDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function localDayFromIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/**
 * `/timesheets/review` (1124d-rolescreens, FR-HTR-001..005): read-only organisation timesheet review list
 * for the HR Officer job role (and Admin). Filters by period (`from`/`to`), project, and person.
 * Deliberately renders NO approve, return, reject, or reopen controls (`transition_timesheet` refuses HR Officer).
 */
const TimesheetReviewPage: React.FC = () => {
  const { t } = useTranslation(['common', 'timesheets']);
  const navigate = useNavigate();
  const may = usePermission();
  const canReview = may('review', 'timesheet');

  const { values, setFilters, clear: clearFilters } = useUrlFilters(['from', 'to', 'project', 'person', 'page', 'q']);
  const from = values.from;
  const to = values.to;
  const projectId = values.project;
  const personId = values.person;
  const search = values.q ?? '';
  const setSearch = (next: string) => setFilters({ q: next, page: '' });
  const hasActiveFilters = Boolean(from || to || projectId || personId || search.trim());

  const [pageSize, setPageSize] = usePageSize(REVIEW_PAGE_SIZE);
  const page = parsePageParam(values.page);
  const setPage = useCallback(
    (next: number, options?: { replace?: boolean }) =>
      setFilters({ page: next > 1 ? String(next) : '' }, options),
    [setFilters],
  );

  const query = useTimesheetsForReview(undefined, canReview);
  const projectsQuery = useProjectPickerOptions();
  // One week's entries are a side panel over the same record (map #3277 rule 8): `?open=<sheet id>` is
  // the panel, so a shared link or a reload opens the same week and Back closes it. The id is looked up
  // across EVERY sheet, not just the filtered page, so a filter never breaks an older link.
  const [openId, setOpenId] = useOpenParam();

  const allSheets = useMemo(() => query.data ?? [], [query.data]);
  const openSheet = openId ? allSheets.find((s) => s.id === openId) ?? null : null;

  const personOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const s of allSheets) {
      const label = s.owner?.full_name?.trim() || t('timesheets:review.unnamedPerson', 'Unnamed person');
      if (!byId.has(s.user_id)) byId.set(s.user_id, label);
    }
    const sorted = [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    return [
      { value: '', label: t('timesheets:review.allPeople', 'All people') },
      ...sorted.map(([value, label]) => ({ value, label })),
    ];
  }, [allSheets, t]);

  const projectOptions = useMemo(() => {
    const projects = projectsQuery.data ?? [];
    return [
      { value: '', label: t('timesheets:review.allProjects', 'All projects') },
      ...projects.map((p) => ({ value: p.id, label: projectDisplayName(p) })),
    ];
  }, [projectsQuery.data, t]);

  const filtered = useMemo(() => {
    return allSheets.filter((sheet) => {
      if (personId && sheet.user_id !== personId) return false;
      const weekEnd = shiftIsoDays(sheet.week_start_date, 6);
      if (from && weekEnd < from) return false;
      if (to && sheet.week_start_date > to) return false;
      if (projectId && !sheet.entries.some((e) => e.project_id === projectId)) return false;
      return timesheetReviewSearchMatches(sheet, search);
    });
  }, [allSheets, personId, from, to, projectId, search]);

  useClampPage(page, filtered.length, pageSize, setPage);

  const startIndex = (page - 1) * pageSize;
  const pagedRows = useMemo(
    () => filtered.slice(startIndex, startIndex + pageSize),
    [filtered, startIndex, pageSize],
  );
  const columns = useMemo(() => reviewColumns(t, projectId), [t, projectId]);
  const columnVisibility = useColumnVisibility(TIMESHEET_REVIEW_LIST_ID, columns);
  const [groupBy, setGroupBy] = useState<'none' | 'person' | 'project' | 'status'>('none');
  const groupOptions = [
    { value: 'none', label: t('ui:listPage.noGrouping', 'No grouping') },
    { value: 'person', label: t('timesheets:review.person', 'Person') },
    { value: 'project', label: t('timesheets:review.project', 'Project') },
    { value: 'status', label: t('timesheets:review.status', 'Status') },
  ];

  if (!canReview) {
    return (
      <AccessDenied
        title={t('timesheets:review.deniedTitle', "You don't have access to timesheet review")}
        sub={t('timesheets:review.deniedSub', 'Timesheet review is available to the HR Officer and Admin.')}
        onBack={() => navigate('/timesheets')}
      />
    );
  }

  return (
    <ListPage
      title={t('timesheets:review.title', 'Timesheet review')}
      count={query.isPending ? undefined : filtered.length}
      total={hasActiveFilters && !query.isPending ? allSheets.length : undefined}
      headerSecondaryActions={
        <Link to="/timesheets" className={buttonClasses('outline')}>
          <Icon name="clock" />
          {t('uxs28.nav.myTime', 'My time')}
        </Link>
      }
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('timesheets:review.searchPlaceholder', 'Search timesheets…'),
        ariaLabel: t('timesheets:review.search', 'Search timesheets'),
        searchSurface: 'timesheet-review-list',
        module: 'timesheets',
        resultCount: filtered.length,
      }}
      filterBuilder={
        <>
          <ListFilterChips
            defs={[
              { key: 'from', label: t('timesheets:review.from', 'From'), kind: 'date', max: to || undefined },
              { key: 'to', label: t('timesheets:review.to', 'To'), kind: 'date', min: from || undefined },
              { key: 'project', label: t('timesheets:review.project', 'Project'), kind: 'select', options: projectOptions.filter((option) => option.value).map((option) => ({ ...option, disabled: projectsQuery.isPending || projectsQuery.isError })) },
              { key: 'person', label: t('timesheets:review.person', 'Person'), kind: 'select', options: personOptions.filter((option) => option.value) },
            ]}
            values={{ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(projectId ? { project: projectId } : {}), ...(personId ? { person: personId } : {}) }}
            onChange={(next) => setFilters({ from: next.from ?? '', to: next.to ?? '', project: next.project ?? '', person: next.person ?? '', page: '' })}
          />
          {projectsQuery.isError && <ListState quiet variant="error" title={t('timesheets:review.projectsError')} onRetry={() => void projectsQuery.refetch()} />}
          {hasActiveFilters && <Button variant="ghost" size="sm" onClick={clearFilters}>{t('timesheets:review.clearFilters', 'Clear all filters')}</Button>}
        </>
      }
      groupConfig={{ label: t('ui:listPage.groupBy', 'Group by'), value: groupBy,
        onChange: (value) => setGroupBy(value as typeof groupBy), options: groupOptions }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={!query.isPending && !query.isError ? { shown: pagedRows.length, total: filtered.length } : undefined}
      exportImport={{ label: t('ui:table.export', 'Export'), content: <ExportButton rows={filtered} columns={columns} entity={t('timesheets:review.title', 'Timesheet review')} /> }}
    >
      {query.isPending ? (
        <ListState variant="loading" shape="table" columns={5} rows={5} />
      ) : query.isError ? (
        <ListState
          variant="error"
          title={t('timesheets:review.errorTitle', "Couldn't load timesheets")}
          sub={t('timesheets:review.errorSub', 'Check your connection and try again.')}
          onRetry={() => void query.refetch()}
        />
      ) : filtered.length === 0 ? (
        <Card clip>
          <ListState
            variant="empty"
            icon="clock"
            title={
              hasActiveFilters
                ? t('timesheets:review.filteredEmpty', 'No timesheets match these filters.')
                : t('timesheets:review.empty', 'No timesheets recorded yet')
            }
            sub={
              hasActiveFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-primary-text underline underline-offset-2"
                  onClick={clearFilters}
                >
                  {t('timesheets:review.clearFilters', 'Clear all filters')}
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="space-y-3">
          <Card clip data-testid="timesheet-review-list">
            <ReviewTable rows={pagedRows} columns={columns} hiddenColumns={columnVisibility.hiddenColumns} groupBy={groupBy}
              projectFilterId={projectId} total={filtered.length} pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
              openSheet={openSheet} onOpen={setOpenId} />
          </Card>
        </div>
      )}
    </ListPage>
  );
};

/** One sheet's figures for the current project filter: the hours and project names it shows. */
function sheetView(sheet: TimesheetForReview, projectFilterId: string) {
  const entries = projectFilterId ? sheet.entries.filter((e) => e.project_id === projectFilterId) : sheet.entries;
  const names = new Set<string>();
  for (const e of entries) if (e.project) names.add(projectDisplayName(e.project));
  return { entries, hours: entries.reduce((sum, e) => sum + e.hours, 0), projects: [...names] };
}

/**
 * The review list as one table: a row scans person, week, projects, hours and status; the row opens the week's
 * entries in the side drawer (the list stays behind).
 */
const reviewColumns = (t: TFunction, projectFilterId: string): Column<TimesheetForReview>[] => {
  const personName = (sheet: TimesheetForReview) => sheet.owner?.full_name ?? t('timesheets:review.unknownPerson', 'Team member');
  const week = (sheet: TimesheetForReview) => `${formatDay(sheet.week_start_date)} – ${formatDay(shiftIsoDays(sheet.week_start_date, 6))}`;
  return [
    { key: 'person', header: t('timesheets:review.person', 'Person'), kind: 'primary', rowHeader: true, cell: personName,
      sortValue: (sheet) => personName(sheet), exportValue: (sheet) => personName(sheet) },
    { key: 'week', header: t('timesheets:review.week', 'Week'), kind: 'date', size: 168, cell: week,
      sortValue: (sheet) => sheet.week_start_date, exportValue: (sheet) => sheet.week_start_date, exportType: 'date' },
    { key: 'projects', header: t('timesheets:review.projects', 'Projects'), kind: 'meta', cell: (sheet) => sheetView(sheet, projectFilterId).projects.join(', '),
      sortValue: (sheet) => sheetView(sheet, projectFilterId).projects.join(', '), exportValue: (sheet) => sheetView(sheet, projectFilterId).projects.join(', ') },
    { key: 'hours', header: t('timesheets:review.hours', 'Hours'), kind: 'number', size: 104, cell: (sheet) => formatNumberMax2(sheetView(sheet, projectFilterId).hours),
      sortValue: (sheet) => sheetView(sheet, projectFilterId).hours, exportValue: (sheet) => sheetView(sheet, projectFilterId).hours },
    { key: 'status', header: t('timesheets:review.status', 'Status'), kind: 'status', size: 128, cell: (sheet) => <StatusPill record="timesheet" state={sheet.status} />,
      sortValue: (sheet) => sheet.status, exportValue: (sheet) => sheet.status },
  ];
};

const ReviewTable: React.FC<{
  rows: TimesheetForReview[];
  columns: Column<TimesheetForReview>[];
  hiddenColumns: ReadonlySet<string>;
  groupBy: 'none' | 'person' | 'project' | 'status';
  projectFilterId: string;
  total: number;
  pagination: { page: number; pageSize: number; onPageChange: (page: number) => void; onPageSizeChange?: (pageSize: number) => void };
  /** The week the address names, looked up across every sheet, so a filtered or paged-out row still opens. */
  openSheet: TimesheetForReview | null;
  onOpen: (id: string | null) => void;
}> = ({ rows, columns, hiddenColumns, groupBy, projectFilterId, total, pagination, openSheet, onOpen }) => {
  const { t } = useTranslation(['common', 'timesheets']);
  const personName = (sheet: TimesheetForReview) => sheet.owner?.full_name ?? t('timesheets:review.unknownPerson', 'Team member');
  const week = (sheet: TimesheetForReview) => `${formatDay(sheet.week_start_date)} – ${formatDay(shiftIsoDays(sheet.week_start_date, 6))}`;
  return (
    <>
      <DataTable<TimesheetForReview> embedded rows={rows} columns={columns} rowKey={(s) => s.id} tableId="timesheet-review-table"
        hiddenColumns={hiddenColumns}
        defaultSort={{ key: 'week', dir: 'desc' }}
        groupBy={groupBy === 'none' ? undefined : (sheet) => groupBy === 'person'
          ? personName(sheet)
          : groupBy === 'status'
            ? sheet.status
            : sheetView(sheet, projectFilterId).projects.join(', ') || t('timesheets:review.noProject', 'No project')}
        total={total} pagination={pagination}
        onActivate={(s) => onOpen(s.id)} selectedKey={openSheet?.id}
        rowLabel={(s) => t('timesheets:review.showEntriesFor', 'Show entries for {{name}}', { name: personName(s) })} />
      {openSheet && <ReviewDrawer sheet={openSheet} projectFilterId={projectFilterId} title={`${personName(openSheet)} ·\u00a0${week(openSheet)}`} onClose={() => onOpen(null)} />}
    </>
  );
};

const ReviewDrawer: React.FC<{ sheet: TimesheetForReview; projectFilterId: string; title: string; onClose: () => void }> = ({
  sheet, projectFilterId, title, onClose,
}) => {
  const { t } = useTranslation(['common', 'timesheets']);
  const view = useMemo(() => sheetView(sheet, projectFilterId), [sheet, projectFilterId]);
  const weekDates = useMemo(() => datesInWeek(localDayFromIso(sheet.week_start_date)), [sheet.week_start_date]);
  const gridDays = useMemo(() => gridDaysForWeek(weekDates), [weekDates]);
  const gridRows = useMemo(
    () => entriesToGridRows(view.entries, weekDates, t('timesheets:approvalQueue.unknownProject', 'Unknown Project'), { groupByAttribution: true }),
    [view.entries, weekDates, t],
  );
  return (
    <Drawer open onClose={onClose} width="lg" title={title} status={<StatusPill record="timesheet" state={sheet.status} />}
      subtitle={t('timesheets:review.hoursTotal', '{{hours}} h', { hours: formatNumberMax2(view.hours) })}>
      {gridRows.length === 0
        ? <p className="text-control text-muted-foreground">{t('timesheets:approvalQueue.noHours', 'No hours recorded for this week.')}</p>
        : <WeekHoursTable days={gridDays} rows={gridRows} />}
    </Drawer>
  );
};

export default TimesheetReviewPage;
