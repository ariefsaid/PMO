import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { ReasonLine } from '@/src/components/blocks/ReasonLine';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ExportAllButton } from '@/src/components/export';
import { firstContentState } from '@/src/components/shell/firstContentState';
import type { DrawerTotalRow } from '@/src/components/templates/Drawer';
import { ListPage, type ListSummaryFigure } from '@/src/components/templates/ListPage';
import { DataTable } from '@/src/components/templates/table';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { dailyProfitKeys, useDailyProfitPage, useDailyProfitProjects } from '@/src/hooks/useDailyProfit';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useOrgId } from '@/src/hooks/useOrgId';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import { useProjectIdentityById } from '@/src/hooks/useProjectIdentities';
import { COST_GROUP_KEYS, type CostGroupSetting, type DailyProfitPage, type DailyProfitProjects, type ProfitDay, type ProjectLine } from '@/src/lib/dailyProfit/contract';
import { formatShortMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { parseRefusal } from '@/src/lib/refusals';
import { dailyProfitRepository } from '@/src/lib/repositories/dailyProfit';
import { shiftMonth } from '@/src/lib/reports/months';
import { ListFilterChips } from '../../lists/ListFilterChips';
import { dailySalesFilterDefs } from '../dailySalesFilters';
import { dayLabel } from '../dailySalesSummary';
import { PeriodControl } from '../PeriodControl';
import { monthEnd } from '../periodMath';
import { DAY_VIEWS, PROJECT_VIEWS, daysOfView, isLoss, isSilentDayOff, projectsOfView, readAddress, type DayView, type ProjectView } from './dailyProfitAddress';
import { ProfitCell, ProjectProfit, dayColumns, exportColumns, exportDaysOf, projectColumns, type ExportDay } from './dailyProfitColumns';
import { DayBadge, NotShownText, TrendBadge, money, percent, periodName } from './dailyProfitWords';
import { DayDrawer } from './DayDrawer';
import { LeftOutDrawer } from './LeftOutDrawer';
import { PhoneProfitFilter, PhoneProfitTotal } from './PhoneProfit';
import { BesideProfit, LINK, ProfitSummaryPanel, besideLines, billLines } from './ProfitSummaryPanel';

const DAY_VIEW_WORD: Record<DayView, string> = {
  complete: 'state.complete', loss: 'summary.lossDays', not_complete: 'state.notComplete', no_report: 'state.noReport',
  cost_incomplete: 'state.costIncomplete', failed: 'state.failed', non_working: 'state.nonWorking',
};
const PROJECT_VIEW_WORD: Record<ProjectView, string> = {
  negative: 'summary.trendNegative', positive: 'summary.trendPositive', not_enough: 'summary.trendNotEnough', with_loss: 'list.withLoss', not_complete: 'state.notComplete',
};
/** Projects read at the same time for one file. */
const READS_AT_ONCE = 4;
/** Every cost group, for a file whose first answer names none. */
const PLAIN_GROUPS: CostGroupSetting[] = COST_GROUP_KEYS.map((key) => ({ key, name: null, mark: 'variable' }));

interface Finding { count: number; words: string; view: string }

/** The four figures of one project (REQ-30, REQ-32). A total the server could not add reads "Not shown" and says why. */
function projectFigures(t: TFunction, page: DailyProfitPage): ListSummaryFigure[] {
  const { summary: s, currency } = page;
  const figure = (key: string, label: string, amount: number | null, sub: React.ReactNode, icon: Pick<ListSummaryFigure, 'iconName' | 'iconTone'>, red = false): ListSummaryFigure => ({
    key, label, testId: `daily-profit-figure-${key}`, tone: red ? 'destructive' : 'default', ...icon,
    value: amount === null ? <NotShownText t={t} /> : money(amount, currency),
    sub: amount === null && s.failedDays > 0 ? t('summary.unknownBecauseFailed', { count: s.failedDays }) : sub,
  });
  return [
    figure('profit', t('cols.profit'), s.profit, s.margin === null ? undefined : t('summary.marginOf', { share: percent(s.margin) }), { iconName: 'circle-check', iconTone: (s.profit ?? 0) < 0 ? 'danger' : 'positive' }, (s.profit ?? 0) < 0),
    figure('revenue', t('cols.revenue'), s.revenue, t('summary.validated'), { iconName: 'chart-column', iconTone: 'info' }),
    figure('fixed', t('cols.fixed'), s.fixed, s.unused && s.fixed ? t('summary.capacityPart', { amount: money(s.unused, currency), share: percent(s.unused / s.fixed) }) : undefined, { iconName: 'lock', iconTone: 'neutral' }),
    figure('variable', t('cols.variable'), s.variable, s.estimate > 0 ? t('summary.estimatePart', { amount: money(s.estimate, currency) }) : undefined, { iconName: 'dollar', iconTone: 'warning' }),
  ];
}

/** The band of the project list: the total of the server, then how many days and projects need a look (REQ-28, REQ-41). */
function listFigures(t: TFunction, list: DailyProfitProjects, view: string, setView: (view: string) => void): ListSummaryFigure[] {
  const { total, rows, currency } = list;
  const lossDays = rows.reduce((sum, p) => sum + p.lossDays, 0);
  const negative = projectsOfView(rows, 'negative').length;
  const amount = (value: number | null) => (value === null ? <NotShownText t={t} /> : money(value, currency));
  const toggle = (next: string) => () => setView(view === next ? '' : next);
  return [
    { key: 'profit', testId: 'daily-profit-figure-profit', label: t(list.managedOnly ? 'summary.profitMine' : 'summary.profitAll'), value: amount(total.profit), sub: total.profit !== null && total.revenue ? t('summary.marginOf', { share: percent(total.profit / total.revenue) }) : undefined, tone: (total.profit ?? 0) < 0 ? 'destructive' : 'default', iconName: 'circle-check', iconTone: (total.profit ?? 0) < 0 ? 'danger' : 'positive' },
    { key: 'revenue', testId: 'daily-profit-figure-revenue', label: t('cols.revenue'), value: amount(total.revenue), sub: t('list.projects', { count: rows.length }), iconName: 'chart-column', iconTone: 'info' },
    { key: 'loss', testId: 'daily-profit-figure-loss', label: t('summary.lossDays'), value: t('summary.days', { count: lossDays }), sub: t('summary.completeOnly'), iconName: 'down', iconTone: lossDays > 0 ? 'danger' : 'neutral', active: view === 'with_loss', onClick: lossDays > 0 ? toggle('with_loss') : undefined },
    { key: 'trend', testId: 'daily-profit-figure-trend', label: t('summary.trendNegativeTitle'), value: t('summary.negativeOf', { count: negative, total: rows.length }), sub: t('summary.trendCaption'), iconName: 'alert', iconTone: negative > 0 ? 'warning' : 'neutral', active: view === 'negative', onClick: negative > 0 ? toggle('negative') : undefined },
  ];
}

/**
 * Daily profit, `/daily-profit`: the days of one project with their profit, or the projects side by side (REQ-28 to REQ-45). The
 * server adds every total and decides what a reader sees; this screen draws the answer. It sits in the file of the daily sales
 * page, because one more lazy page is one more script file (chunkCount.test.ts).
 */
export const DailyProfitScreen: React.FC = () => {
  const { t } = useTranslation('dailyProfit');
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const orgId = useOrgId();
  const userId = useAuth().currentUser?.id;
  const phone = !useIsDesktop(640);
  const online = useSyncExternalStore((notify) => onlineManager.subscribe(notify), () => onlineManager.isOnline());
  const [params, setParams] = useSearchParams();
  const [failure, setFailure] = useState<{ message: string; retry: () => void } | null>(null);
  const today = orgDayNow();
  const { from, to, projectId, view, day: openedDay, leftOut: leftOutOpen } = useMemo(() => readAddress(params, today), [params, today]);

  // The left-out list has more readers than daily profit, such as the HR Officer. Such a person gets the list, and the page behind
  // reads no profit and says so. The server asks for the right again in each read.
  const mayRead = usePermission()('view', 'salesInvoice');
  const pageRead = useDailyProfitPage({ projectId, from, to }, mayRead);
  const listRead = useDailyProfitProjects({ from, to }, mayRead && !projectId);
  const read = projectId ? pageRead : listRead;
  const refusal = read.isError ? parseRefusal(read.error)?.code : undefined;
  const cannotRead = !mayRead || refusal === 'DP_ROLE';
  // The rows of the last answer stay while the device is offline or while a new read fails.
  const page = projectId && !cannotRead ? pageRead.data : undefined;
  const list = !projectId && !cannotRead ? listRead.data : undefined;
  const fresh = Boolean(page ?? list) && !read.isPlaceholderData;
  const identity = useProjectIdentityById(projectId || undefined, Boolean(projectId) && !cannotRead).data;
  const projectName = identity ? projectDisplayName(identity) : '';

  const change = (updates: Record<string, string>, options?: { replace?: boolean; state?: unknown }) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) { if (value) next.set(key, value); else next.delete(key); }
    setParams(next, options);
  };
  const setView = (next: string) => change({ view: next });
  const setProject = (id: string) => change({ project: id, view: '', day: '' });
  const setPeriod = (nextFrom: string, nextTo: string) => change({ from: nextFrom, to: nextTo, day: '' });
  // A panel that this page opened closes with Back, so the person is at the same place. A panel of a link closes in place.
  const openPanel = (updates: Record<string, string>) => change(updates, { state: { panel: true } });
  const closePanel = () => {
    if ((location.state as { panel?: boolean } | null)?.panel) navigate(-1);
    else change({ day: '', panel: '' }, { replace: true });
  };
  const dayHref = (date: string) => { const next = new URLSearchParams(params); next.set('day', date); return `/daily-profit?${next}`; };
  const projectHref = (id: string) => { const next = new URLSearchParams(params); next.delete('view'); next.set('project', id); return `/daily-profit?${next}`; };
  const retry = () => void read.refetch();

  const currency = page?.currency ?? list?.currency ?? 'IDR';
  const groups = useMemo(() => page?.groups ?? [], [page]);
  const refetchPage = pageRead.refetch;
  const dayCols = useMemo(() => dayColumns(t, { currency, groups, onRetry: () => void refetchPage() }), [t, currency, groups, refetchPage]);
  const projectCols = useMemo(() => projectColumns(t, currency), [t, currency]);
  const dayVisibility = useColumnVisibility('dailyProfit', dayCols, userId);
  const projectVisibility = useColumnVisibility('dailyProfit.projects', projectCols, userId);
  const visibility = projectId ? dayVisibility : projectVisibility;

  const days = useMemo(() => page?.days ?? [], [page]);
  const newestFirst = useMemo(() => [...daysOfView(days, view)].sort((a, b) => b.date.localeCompare(a.date)), [days, view]);
  const projects = useMemo(() => list?.rows ?? [], [list]);
  const shownProjects = useMemo(() => projectsOfView(projects, view), [projects, view]);
  const total = page ? days.length : projects.length;
  const shown = page ? newestFirst.length : shownProjects.length;

  const viewOptions = page
    ? [{ value: '', label: t('state.allDays'), count: days.length }, ...DAY_VIEWS.map((key) => ({ value: key as string, label: t(DAY_VIEW_WORD[key]), count: daysOfView(days, key).length })).filter((o) => o.value !== 'failed' || o.count > 0 || view === 'failed')]
    : [{ value: '', label: t('state.allProjects'), count: projects.length }, ...PROJECT_VIEWS.map((key) => ({ value: key as string, label: t(PROJECT_VIEW_WORD[key]), count: projectsOfView(projects, key).length }))];

  const s = page?.summary;
  const findings: Finding[] = (s ? [
    { count: s.notCompleteDays, words: 'list.notComplete', view: 'not_complete' },
    { count: s.noReportDays, words: 'list.noReport', view: 'no_report' },
    { count: s.costIncompleteDays, words: 'list.costIncomplete', view: 'cost_incomplete' },
  ] : [
    { count: projectsOfView(projects, 'negative').length, words: 'list.negative', view: 'negative' },
    { count: projects.reduce((sum, p) => sum + p.notCompleteDays, 0), words: 'list.notComplete', view: 'not_complete' },
  ]).filter((f) => f.count > 0);
  const findingLine = findings.length === 0 ? undefined : (
    <span data-testid="daily-profit-findings" className={phone ? 'flex flex-col items-start' : 'flex flex-wrap items-center gap-x-2'}>
      {findings.map((finding, index) => (
        <React.Fragment key={finding.view}>
          {index > 0 && !phone && <span aria-hidden="true" className="text-muted-foreground">·</span>}
          <button type="button" className={`${LINK} text-control${phone ? ' min-h-11' : ''}`} onClick={() => setView(finding.view)}>{t(finding.words, { count: finding.count })}</button>
        </React.Fragment>
      ))}
    </span>
  );

  // The file holds every day of the period for each project it covers, whatever the view and the columns on screen (REQ-42). The days
  // of one project are on screen. Side by side they are read at the click, a few projects at a time; one failed read means no file.
  const periodDays = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const exportCount = page ? days.length : projects.length * periodDays;
  const readExport = async (): Promise<ExportDay[]> => {
    if (page) return exportDaysOf(projectName, page);
    const out: ExportDay[][] = [];
    for (let start = 0; start < projects.length; start += READS_AT_ONCE) {
      const answers = await Promise.all(projects.slice(start, start + READS_AT_ONCE).map(async (line) => {
        const filter = { projectId: line.projectId, from, to };
        const answer = await queryClient.fetchQuery({ queryKey: dailyProfitKeys.page(orgId, filter), queryFn: () => dailyProfitRepository.page(filter) });
        return exportDaysOf(line.projectName, answer);
      }));
      out.push(...answers);
    }
    return out.flat();
  };
  const fileColumns = useMemo(() => exportColumns(t, groups.length > 0 ? groups : PLAIN_GROUPS), [t, groups]);
  const empty = Boolean(page ?? list) && total === 0;
  const exportButton = cannotRead || empty || phone ? undefined : (
    <ExportAllButton<ExportDay>
      variant="primary"
      fetchRows={readExport}
      columns={fileColumns}
      hasRows={fresh && exportCount > 0}
      disabled={!online || read.isError || (Boolean(page) && !projectName)}
      entity={t('page.title')}
      label={!fresh || read.isError ? t('page.exportPlain') : t(page ? 'page.export' : 'page.exportRows', { count: exportCount })}
      busyLabel={t('page.exportBusy')}
      onFailure={setFailure}
      describeError={() => t('page.exportFailed')}
      doneMessage={t('page.exportDone')}
    />
  );

  const filterDefs = useMemo(() => dailySalesFilterDefs(t, '').filter((def) => def.key === 'project').map((def) => ({ ...def, label: t('page.addFilterProject') })), [t]);
  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      <PeriodControl from={from} to={to} onChange={setPeriod} />
      {!cannotRead && <ListFilterChips defs={filterDefs} values={{ project: projectId }} onChange={(next) => setProject(next.project ?? '')} testId="daily-profit-filter-chips" />}
    </div>
  );
  const phoneControls = (
    <div className="flex w-full items-center gap-2">
      <div className="min-w-0 flex-1 [&>*]:w-full [&_button]:min-h-11"><PeriodControl from={from} to={to} onChange={setPeriod} /></div>
      {!cannotRead && <PhoneProfitFilter t={t} projectId={projectId} view={view} viewOptions={viewOptions.map(({ value, label, count }) => ({ value, label: `${label} ${count}` }))} onProject={setProject} onView={setView} onClear={() => change({ project: '', view: '', day: '' })} />}
    </div>
  );

  const figures = page ? projectFigures(t, page) : list ? listFigures(t, list, view, setView) : [];
  const beside = page ? besideLines(t, page, () => openPanel({ panel: 'leftOut' })) : [];
  const bills = page ? billLines(t, page) : [];
  const showFigures = !empty && !read.isError && figures.length > 0;
  const phoneTotal = () => {
    const profit = page ? page.summary.profit : list?.total.profit ?? null;
    const short = profit === null ? <NotShownText t={t} /> : <span className={profit < 0 ? 'text-destructive-text' : undefined}>{formatShortMoney(profit, currency)}</span>;
    const rows: DrawerTotalRow[] = figures.map((f) => ({ label: <>{f.label}{f.sub && <span className="block">{f.sub}</span>}</>, value: f.value }));
    if (s) {
      rows.push({ label: t('summary.average'), value: s.averageProfit === null ? '—' : money(s.averageProfit, currency) });
      if (s.worst) rows.push({ label: `${t('summary.worst')}, ${dayLabel(s.worst.date)}`, value: money(s.worst.profit, currency) });
      rows.push({ label: t('summary.lossDays'), value: t('summary.days', { count: s.lossDays }) }, { label: t('summary.trend'), value: <TrendBadge t={t} state={s.trend.state} /> });
    }
    return <PhoneProfitTotal t={t} label={figures[0].label} amount={short} rows={rows} findings={findingLine} lines={beside} bills={bills} />;
  };
  const summary = !showFigures ? undefined : phone ? phoneTotal() : { exceptions: figures, oneLineCaptions: true, summaryLabel: t('page.total') };

  const body = (() => {
    if (cannotRead) return <ListState variant="empty" icon="lock" title={t('page.cannotRead')} />;
    if (read.isError && !(page ?? list)) {
      const words = refusal?.startsWith('DP_') ? t(`error.${refusal}`) : t('state.readFailed');
      return <ListState variant="error" title={words} sub={t('state.readFailedKept')} retryLabel={t('state.retry')} onRetry={retry} retrying={read.isFetching} />;
    }
    if (!(page ?? list)) return <ListState variant="loading" rows={6} />;
    if (page && empty) {
      const next = shiftMonth(from, 1);
      return <ListState variant="empty" icon="chart-column" title={t('state.emptyPeriod', { project: projectName || t('state.thisProject') })} action={{ label: t('state.goTo', { period: periodName(next, monthEnd(next)) }), onClick: () => setPeriod(next, monthEnd(next)) }} actionVariant="outline" />;
    }
    if (empty) return <ListState variant="empty" icon="chart-column" title={t('list.empty')} />;
    if (shown === 0) return <ListState variant="empty" icon="chart-column" title={t(page ? 'state.emptyView' : 'state.emptyViewProjects')} action={{ label: t('page.clearFilters'), onClick: () => setView('') }} actionVariant="outline" />;
    return page ? (
      <div data-testid="daily-profit-days" className="[&_li:has([data-day-tone=loss])]:bg-destructive/5 [&_tr:has([data-day-tone=loss])]:bg-destructive/5 [&_tr:has([data-day-tone=off])]:bg-muted/40 [&_tr:has([data-day-tone=off])]:text-muted-foreground">
        <DataTable<ProfitDay>
          tableId="daily-profit"
          embedded
          sortable={false}
          cardBelow={640}
          rows={newestFirst}
          rowKey={(d) => d.date}
          rowTestId={(d) => `daily-profit-day-${d.date}`}
          rowHref={(d) => dayHref(d.date)}
          onActivate={(d) => openPanel({ day: d.date })}
          rowLabel={(d) => dayLabel(d.date)}
          columns={dayCols}
          hiddenColumns={dayVisibility.hiddenColumns}
          accessibleName={t('list.days')}
          cardLines={(d) => dayCard(t, d, currency)}
        />
      </div>
    ) : (
      <div data-testid="daily-profit-projects">
        <DataTable<ProjectLine>
          tableId="daily-profit-projects"
          embedded
          sortable={false}
          cardBelow={640}
          rows={shownProjects}
          rowKey={(p) => p.projectId}
          rowTestId={(p) => `daily-profit-project-${p.projectId}`}
          rowHref={(p) => projectHref(p.projectId)}
          onActivate={(p) => navigate(projectHref(p.projectId))}
          rowLabel={(p) => p.projectName}
          columns={projectCols}
          hiddenColumns={projectVisibility.hiddenColumns}
          accessibleName={t('list.title')}
          cardLines={(p) => projectCard(t, p, currency)}
        />
      </div>
    );
  })();

  return (
    <ListPage
      title={t('page.title')}
      help={t('page.help')}
      headerSubtitle={phone || read.isError ? undefined : findingLine}
      primaryAction={exportButton}
      summary={summary}
      summaryFlush={phone}
      phoneControls={phoneControls}
      phoneSummaryAfterList={false}
      phoneSummaryBelowControls
      viewsConfig={cannotRead || empty || !(page ?? list) ? undefined : { options: viewOptions, value: view, onChange: setView, ariaLabel: t('page.view'), semantics: 'menu' }}
      filterBuilder={filters}
      activeFilterCount={[projectId, view].filter(Boolean).length}
      columnsConfig={cannotRead || empty ? undefined : { ...visibility.columnsConfig, note: t('page.columnsNote'), pending: !fresh }}
      resultsPending={read.isPlaceholderData}
      firstContent={cannotRead ? 'ready' : firstContentState(read)}
      desktopToolbarTestId="daily-profit-toolbar"
      mobileToolbarTestId="daily-profit-mobile-toolbar"
    >
      <section aria-label={t(projectId ? 'list.days' : 'list.title')}>
        {!online && !cannotRead && <div className="border-b px-4 py-2"><ReasonLine>{t('page.offline')}</ReasonLine></div>}
        {failure && (
          <StatusNotice tone="error" density="inset" layout="row" role="alert" className="items-center justify-between">
            <div className="min-w-0"><p className="font-semibold">{t('page.exportFailedTitle')}</p><p className="text-control">{failure.message}</p></div>
            <Button type="button" variant="outline" size="sm" onClick={failure.retry}>{t('page.exportAgain')}</Button>
          </StatusNotice>
        )}
        {page?.projectCurrencyMismatch && <div className="border-b px-4 py-2"><ReasonLine>{t('notice.mismatch')}</ReasonLine></div>}
        {page && !empty && !phone && !read.isError && (
          <>
            <ProfitSummaryPanel t={t} page={page} onView={setView} />
            <BesideProfit t={t} lines={beside} bills={bills} />
          </>
        )}
        {body}
        {!cannotRead && total > 0 && (
          <PaginationFooter
            total={total}
            shown={shown}
            note={list ? t('list.order') : undefined}
            pagination={{ page: 1, pageSize: total, onPageChange: () => {}, fixedSize: true, rangeLabel: () => t(page ? 'page.showingDays' : 'page.showingProjects', { shown, count: total }) }}
          />
        )}
      </section>
      {page && openedDay && !leftOutOpen && <DayDrawer t={t} projectId={projectId} projectName={projectName} date={openedDay} groups={groups} currency={currency} onClose={closePanel} />}
      {leftOutOpen && <LeftOutDrawer t={t} from={from} to={to} onClose={closePanel} />}
    </ListPage>
  );
};

/** A day on a phone: its profit beside the date, then revenue and cost. A day without a profit says what it has. */
function dayCard(t: TFunction, d: ProfitDay, currency: string) {
  const silent = isSilentDayOff(d);
  const cost = d.fixed === null || d.variable === null ? t('state.notShown') : money(d.fixed + d.variable, currency);
  return {
    name: <span data-day-tone={isLoss(d) ? 'loss' : undefined}>{dayLabel(d.date)}</span>,
    status: silent ? <span className="text-muted-foreground">{t('state.nonWorking')}</span> : <DayBadge t={t} day={d} />,
    valueFirst: true,
    value: silent ? undefined : { label: t('cols.profit'), content: <ProfitCell t={t} day={d} currency={currency} /> },
    note: silent ? undefined : (
      <span className="flex flex-wrap gap-x-3 tabular-nums">
        {d.revenueValidated !== null && <span>{t('cols.revenue')} {money(d.revenueValidated, currency)}</span>}
        <span>{t('cols.cost')} {cost}</span>
      </span>
    ),
  };
}

function projectCard(t: TFunction, p: ProjectLine, currency: string) {
  return {
    name: p.projectName,
    status: <TrendBadge t={t} state={p.trend} />,
    valueFirst: true,
    value: { label: t('cols.profit'), content: <ProjectProfit t={t} line={p} currency={currency} /> },
    customer: { label: t('cols.margin'), content: p.margin === null ? '—' : percent(p.margin) },
    progress: { label: t('cols.lossDays'), content: t('summary.days', { count: p.lossDays }) },
  };
}
