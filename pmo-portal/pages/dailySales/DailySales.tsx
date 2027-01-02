import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ExportAllButton } from '@/src/components/export';
import { ListPage } from '@/src/components/templates/ListPage';
import { DataTable } from '@/src/components/templates/table';
import { WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { useAuth } from '@/src/auth/useAuth';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { ProjectSearchField } from '@/src/components/projects/ProjectSearchField';
import { useDailySalesPage, useDailySalesTotals } from '@/src/hooks/useDailySales';
import { usePageSize } from '@/src/hooks/usePageSize';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import { repositories } from '@/src/lib/repositories';
import { DAILY_SALES_STATUSES, type DailySalesRow } from '@/src/lib/dailySales/contract';
import { DailySalesExportError, readEveryDailySalesRow } from '@/src/lib/dailySales/readEveryRow';
import { ListFilterChips } from '../lists/ListFilterChips';
import { FILTER_KEYS, hasOtherFilters, readAddress } from './dailySalesAddress';
import { columnGroupOrder, dailySalesColumns, exportColumnsOf } from './dailySalesColumns';
import { RevenueCell, StatusCell } from './dailySalesCells';
import { STATUS_KEY, unitLabel } from './dailySalesWords';
import { dailySalesFilterDefs } from './dailySalesFilters';
import { DayAmounts } from './DailySalesAmounts';
import { dailySalesPhoneRows, dailySalesSummary, dayLabel } from './dailySalesSummary';
import { PhoneFilters } from './PhoneFilters';
import { PhoneTotal } from './PhoneTotal';
import { PeriodControl } from './PeriodControl';
import { wholeMonthOf } from './periodMath';
import { formatMonthYear, formatNumberExact } from '@/src/lib/format';

/** Rows on one screen page. The export reads 1,000 a page. */
export const DAILY_SALES_PAGE_SIZE = 50;

const rowKey = (r: DailySalesRow) => `${r.report_id}:${r.position}:${r.line_id ?? 'none'}`;
const localDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/**
 * `/daily-sales` (#3953): one row for each progress line of a period, with its money and its state, and the same
 * rows as one spreadsheet. The server decides per project who sees money (INV-4); this screen draws only what a row
 * carries, and a hidden cell is a lock, never an empty cell, "No rate" or 0.
 */
const DailySales: React.FC = () => {
  const { t } = useTranslation('dailySales');
  const navigate = useNavigate();
  const userId = useAuth().currentUser?.id;
  const [params, setParams] = useSearchParams();
  const phone = !useIsDesktop(640);
  const today = orgDayNow();
  const { filter, page } = useMemo(() => readAddress(params, today), [params, today]);
  const [pageSize, setPageSize] = usePageSize(DAILY_SALES_PAGE_SIZE);
  const [groupMode, setGroupMode] = useState<'date' | 'none'>('date');
  const [failure, setFailure] = useState<{ message: string; retry: () => void } | null>(null);

  const totalsQuery = useDailySalesTotals(filter);
  const pageQuery = useDailySalesPage(filter, pageSize, page);
  const totals = totalsQuery.data;
  const answer = pageQuery.data;
  const rows = useMemo(() => answer?.rows ?? [], [answer]);
  // Money access, the project column and the organisation columns all come from the page answer, so the rows, the screen
  // columns and the file columns agree. Before the first page arrives nothing is drawn, and no guess is made.
  const moneyAccess = answer?.money_access ?? 'some';
  const projectCount = answer?.project_count ?? 0;
  const definitions = useMemo(() => answer?.columns ?? [], [answer]);
  // The rows of the previous filter stay on screen while the next page is read. They are not the rows of this filter.
  const fresh = answer !== undefined && !pageQuery.isPlaceholderData && !pageQuery.isError;
  const days = useMemo(() => new Map((answer?.days ?? []).map((d) => [d.work_date, d])), [answer]);
  const filtered = hasOtherFilters(filter);
  const exportCount = fresh ? answer.lines_all : 0;

  const setParams2 = (updates: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) { if (value === null || value === '') next.delete(key); else next.set(key, value); }
    if (!keepPage) next.delete('page');
    setParams(next);
  };
  const clearFilters = () => setParams2(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])));

  const columns = useMemo(() => dailySalesColumns(t, {
    moneyAccess, showProject: projectCount > 1, showDate: groupMode === 'none', definitions,
  }), [t, moneyAccess, projectCount, groupMode, definitions]);
  // A person who sees no money has other free space to fill, so the choice is kept apart from the one of a money reader.
  // The organisation columns arrive with the totals. The list id then changes once, so the choice is read again with those
  // columns present and hidden by default, as the default column list says.
  const hasOrgColumns = definitions.length > 0;
  const visibility = useColumnVisibility(`dailySales${moneyAccess === 'none' ? '.quantityOnly' : ''}${hasOrgColumns ? '.org' : ''}`, columns, userId);
  const columnsConfig = useMemo(() => {
    const order = columnGroupOrder(t);
    const rank = (group: string | undefined) => (group === undefined ? -1 : order.indexOf(group));
    return { ...visibility.columnsConfig, note: t('columns.exportNote'), pending: !fresh, columns: [...visibility.columnsConfig.columns].sort((a, b) => rank(a.group) - rank(b.group)) };
  }, [visibility.columnsConfig, t, fresh]);
  const exportColumns = useMemo(() => exportColumnsOf(columns, visibility.hiddenColumns, t), [columns, visibility.hiddenColumns, t]);

  const describeExportError = (error: unknown): string => {
    if (!(error instanceof DailySalesExportError) || error.expected === null) return t('export.failedFirst');
    const key = error.failure === 'connection' ? 'export.failedConnection' : error.failure === 'count' ? 'export.failedCount' : 'export.failedRead';
    return t(key, { read: error.rowsRead, total: error.expected });
  };

  const projectId = filter.project_ids?.[0] ?? '';
  const workOrderId = filter.work_order_id ?? '';
  const filterDefs = useMemo(() => dailySalesFilterDefs(t, projectId, false, workOrderId), [t, projectId, workOrderId]);

  const status = filter.status ?? '';
  const counts = totals?.status_counts;
  const viewOptions = [
    { value: '', label: t('views.all'), ...(totals ? { count: totals.lines_all } : {}) },
    ...DAILY_SALES_STATUSES.map((s) => ({ value: s, label: t(STATUS_KEY[s]), ...(counts ? { count: counts[s] } : {}) })),
    ...(status === 'in_process' ? [{ value: 'in_process', label: t('views.inProcess') }] : []),
  ];

  const whole = wholeMonthOf(filter.from, filter.to);
  const periodName = whole ? formatMonthYear(localDate(filter.from)) : `${filter.from} – ${filter.to}`;
  const activeFilterCount = [filter.project_ids?.length, filter.work_order_id, filter.foreman_person_id, filter.crew_id, filter.status, filter.no_rate, filter.money_only].filter(Boolean).length;

  const showNotChecked = Boolean(totals && totals.not_checked_lines > 0);
  const showNoRate = Boolean(totals && (totals.no_rate_lines ?? 0) > 0);
  const findingButtons = [
    showNotChecked && <button key="nc" type="button" className="text-control text-primary-text hover:underline" onClick={() => setParams2({ status: 'waiting_check', no_rate: null })}>{t('findings.notChecked', { count: totals?.not_checked_lines })}</button>,
    showNoRate && <button key="nr" type="button" className="text-control text-primary-text hover:underline" onClick={() => setParams2({ no_rate: '1', status: null })}>{t('findings.noRate', { count: totals?.no_rate_lines })}</button>,
  ].filter(Boolean) as React.ReactElement[];
  // Wide: under the title, side by side. Phone: inside the opened total, one to a line (picture ds-phone).
  const findings = findingButtons.length === 0 ? undefined : phone ? (
    <span className="flex flex-col items-start gap-2 pt-2" data-testid="daily-sales-findings">{findingButtons}</span>
  ) : (
    <span className="flex flex-wrap items-center gap-x-2" data-testid="daily-sales-findings">
      {findingButtons[0]}
      {findingButtons.length > 1 && <span aria-hidden="true" className="text-muted-foreground">·</span>}
      {findingButtons[1]}
    </span>
  );

  const summaryActions = {
    active: filter.status === 'validated' || filter.status === 'in_process' ? filter.status : undefined,
    onValidated: () => setParams2({ status: filter.status === 'validated' ? null : 'validated' }),
    onInProcess: () => setParams2({ status: filter.status === 'in_process' ? null : 'in_process' }),
  };
  const hidden = totals?.lines_hidden ?? 0;
  const notice = moneyAccess === 'none' && totals ? (
    <p className="flex items-center gap-2 px-3 py-2 text-control text-muted-foreground" data-testid="daily-sales-no-money"><Icon name="info" className="size-4 shrink-0" aria-hidden="true" />{t('noMoney')}</p>
  ) : hidden > 0 && (totals?.lines_readable ?? 0) > 0 ? (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-control text-muted-foreground" data-testid="daily-sales-hidden-caption">
      <span className="flex items-center gap-2"><Icon name="info" className="size-4 shrink-0" aria-hidden="true" />{t('caption.hidden', { count: hidden })}</span>
      <button type="button" className="text-primary-text hover:underline" onClick={() => setParams2({ money_only: '1' })}>{t('caption.showMine')}</button>
    </div>
  ) : undefined;

  const phoneRows = phone ? dailySalesPhoneRows(t, totals, summaryActions) : [];
  // The totals read failed while the page loaded: one line stands where the figures stand, and its retry reads the totals only.
  const totalsFailed = totalsQuery.isError && !totals ? (
    <div role="alert" data-testid="daily-sales-totals-failed" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-control text-muted-foreground">
      <span className="flex items-center gap-2"><Icon name="alert" className="size-4 shrink-0" aria-hidden="true" />{t('totals.failed')}</span>
      <Button type="button" variant="outline" size="sm" onClick={() => void totalsQuery.refetch()}>{t('totals.retry')}</Button>
    </div>
  ) : undefined;
  const summary = totalsFailed ?? (phone
    ? (phoneRows.length > 0 ? <PhoneTotal t={t} rows={phoneRows} findings={findings} notice={notice} /> : findings || notice ? <div className="px-3 py-2">{notice}{findings}</div> : undefined)
    : dailySalesSummary(t, totals, summaryActions));

  const exportButton = (
    <ExportAllButton<DailySalesRow>
      variant={phone ? 'outline' : 'primary'}
      iconOnly={phone}
      fetchRows={() => readEveryDailySalesRow(filter, (p) => repositories.dailySiteReport.salesPage(p), fresh ? exportCount : null)}
      columns={exportColumns}
      hasRows={fresh && exportCount > 0}
      entity={t('title')}
      // The count is the count of THIS filter. While another filter's rows are on screen, or the read has not answered or failed, the plain word stands.
      label={fresh ? t('export.label', { count: exportCount }) : t('export.labelPlain')}
      busyLabel={t('export.preparing', { count: exportCount })}
      onFailure={setFailure}
      describeError={describeExportError}
      doneMessage={t('export.done', { count: exportCount })}
    />
  );

  const pending = pageQuery.isPending;
  // An empty answer draws a reduced toolbar (picture ds-states): the period, and the chips of the filters on. No views, group, columns, figures or export.
  const emptyList = !pending && !pageQuery.isError && rows.length === 0;
  const periodOnly = emptyList && !filtered;

  const filterControls = (
    <div className="flex flex-wrap items-center gap-2">
      <PeriodControl from={filter.from} to={filter.to} onChange={(from, to) => setParams2({ from, to })} />
      {!periodOnly && (
        <>
          <div className="min-w-0 max-w-72 [&_[data-slot=field]]:min-w-0">
          <ProjectSearchField
            label={t('filters.project')}
            value={projectId}
            noneLabel={t('filters.projectAll')}
            selectedLabel={(name) => t('filters.projectValue', { name })}
            anyStage
            hideLabel
            compact
            onChange={(id) => setParams2({ project: id, wo: '' })}
          />
          </div>
          <ListFilterChips
            defs={filterDefs}
            values={{ wo: workOrderId, foreman: filter.foreman_person_id ?? '', crew: filter.crew_id ?? '' }}
            onChange={(next) => setParams2({ wo: next.wo ?? '', foreman: next.foreman ?? '', crew: next.crew ?? '' })}
            testId="daily-sales-filter-chips"
          />
        </>
      )}
      {filter.money_only && <Button type="button" variant="outline" size="sm" onClick={() => setParams2({ money_only: null })}>{t('filters.mineOnly')}<Icon name="x" className="size-3" /></Button>}
      {filter.status && <Button type="button" variant="outline" size="sm" onClick={() => setParams2({ status: null })}>{filter.status === 'in_process' ? t('views.inProcess') : t(STATUS_KEY[filter.status])}<Icon name="x" className="size-3" /></Button>}
      {filter.no_rate && <Button type="button" variant="outline" size="sm" onClick={() => setParams2({ no_rate: null })}>{t('findings.noRate', { count: totals?.no_rate_lines ?? 0 })}<Icon name="x" className="size-3" /></Button>}
    </div>
  );

  const phoneControls = (
    <div className="flex w-full items-center gap-2">
      <div className="min-w-0 flex-1 [&>*]:w-full [&_button]:min-h-11"><PeriodControl from={filter.from} to={filter.to} onChange={(from, to) => setParams2({ from, to })} /></div>
      <PhoneFilters
        t={t}
        values={{ project: projectId, wo: workOrderId, foreman: filter.foreman_person_id ?? '', crew: filter.crew_id ?? '', status: filter.status ?? '', no_rate: filter.no_rate ? '1' : '', money_only: filter.money_only ? '1' : '' }}
        noRateCount={totals?.no_rate_lines ?? 0}
        activeCount={activeFilterCount}
        shownCount={fresh ? answer.lines_all : undefined}
        onChange={(updates) => setParams2(updates)}
        onClear={clearFilters}
      />
    </div>
  );

  // Under a status view the day shows the amount of that state only.
  const dayState = filter.status === 'validated' ? 'validated' as const : filter.status ? 'in_process' as const : undefined;
  const exactTotal = answer?.lines_all;

  const body = pending ? (
    <ListState variant="loading" rows={4} />
  ) : pageQuery.isError ? (
    <ListState variant="error" title={t('states.error')} sub={t('states.errorKept')} retryLabel={t('states.retry')} onRetry={() => { void pageQuery.refetch(); void totalsQuery.refetch(); }} />
  ) : rows.length === 0 ? (
    filtered
      ? <ListState variant="empty" icon="chart-column" title={t('states.emptyFilter')} action={{ label: t('states.clearFilters'), onClick: clearFilters }} actionVariant="outline" />
      : <ListState variant="empty" icon="chart-column" title={t('states.emptyPeriod', { period: periodName })} action={{ label: t('states.openReports'), onClick: () => navigate('/site-reports') }} actionVariant="outline" />
  ) : (
    <div data-testid="daily-sales-list">
      <DataTable
        tableId="daily-sales"
        rows={rows}
        rowKey={rowKey}
        rowHref={(r) => `/site-reports/${r.report_id}`}
        onActivate={(r) => navigate(`/site-reports/${r.report_id}`)}
        rowLabel={(r) => r.work_order_label}
        columns={columns}
        hiddenColumns={visibility.hiddenColumns}
        accessibleName={t('states.list')}
        groupBy={groupMode === 'date' ? (r) => r.work_date : undefined}
        groupLabel={groupMode === 'date' ? (key) => {
          const day = days.get(key);
          return (
            <span data-testid={`daily-sales-day-${key}`} className="whitespace-nowrap"><span className="font-medium">{dayLabel(key)}</span><span className="ml-2 font-normal text-muted-foreground max-sm:hidden">{t('day.lines', { count: day?.lines_all ?? rows.filter((r) => r.work_date === key).length })}</span></span>
          );
        } : undefined}
        groupHeader={groupMode === 'date' && moneyAccess !== 'none' ? (key) => <DayAmounts t={t} day={days.get(key)} only={dayState} phone={phone} /> : undefined}
        cardLines={(r) => ({
          name: r.line_id === null ? t('row.noLines') : r.contract_item_name ?? r.description ?? '—',
          status: <StatusCell row={r} t={t} />,
          valueFirst: true,
          customer: { label: t('columns.foreman'), content: [r.foreman_name, r.work_order_label].filter(Boolean).join(' · ') },
          // A lock stands where the amount stands. A person who sees no money gets no money line at all.
          value: moneyAccess === 'none' ? undefined : { label: t('columns.revenue'), content: <RevenueCell row={r} t={t} /> },
          progress: { label: t('columns.quantity'), content: r.quantity == null ? '—' : `${formatNumberExact(r.quantity)}${r.unit ? ` ${unitLabel(r.unit)}` : ''}` },
          note: projectCount > 1 ? r.project_name : undefined,
        })}
      />
    </div>
  );

  return (
    <ListPage
      title={t('title')}
      help={t('help')}
      headerSubtitle={phone || emptyList ? undefined : findings}
      primaryAction={emptyList ? undefined : exportButton}
      summary={emptyList ? undefined : summary}
      summaryFlush={phone || Boolean(totalsFailed)}
      phoneControls={phoneControls}
      phoneSummaryAfterList={false}
      phoneSummaryBelowControls
      summaryNotice={emptyList || phone ? undefined : notice}
      summaryNoticeBelowSummary
      viewsConfig={emptyList ? undefined : { options: viewOptions, value: status, onChange: (next) => setParams2({ status: next || null }), ariaLabel: t('views.label'), semantics: 'menu' }}
      filterBuilder={filterControls}
      activeFilterCount={activeFilterCount}
      groupConfig={emptyList ? undefined : { label: t('group.label'), value: groupMode, onChange: (next) => setGroupMode(next === 'none' ? 'none' : 'date'), options: [{ value: 'date', label: t('group.date') }, { value: 'none', label: t('group.none') }] }}
      columnsConfig={emptyList ? undefined : columnsConfig}
      resultsPending={pageQuery.isPlaceholderData}
      desktopToolbarTestId="daily-sales-toolbar"
      mobileToolbarTestId="daily-sales-mobile-toolbar"
    >
      <section aria-label={t('states.list')} className="space-y-3">
        {failure && (
          <StatusNotice tone="error" density="inset" layout="row" role="alert" data-testid="daily-sales-export-failure" className="items-center justify-between">
            <div className="min-w-0">
              <p className="font-semibold">{t('export.failedTitle')}</p>
              <p className="text-control">{failure.message}</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={failure.retry}>{t('export.again')}</Button>
          </StatusNotice>
        )}
        {body}
        {!pending && !pageQuery.isError && answer && rows.length > 0 && (
          <WindowPaginationFooter
            sequential
            page={page + 1}
            pageSize={pageSize}
            shown={rows.length}
            total={exactTotal}
            hasMore={answer.next_cursor !== null}
            onPageChange={(next) => setParams2({ page: next - 1 === 0 ? null : String(next - 1) }, true)}
            onPageSizeChange={setPageSize}
          />
        )}
      </section>
    </ListPage>
  );
};

export default DailySales;
export { DailyProfitScreen } from './dailyProfit/DailyProfitScreen';
