import { useDsrStockFlags, useDsrStockSettings } from '@/src/hooks/useDsrStockIssue';
import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { DSR_PAGE_SIZE } from '@/src/lib/db/dailySiteReports';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { ListState } from '@/src/components/blocks/ListState';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { ExportAllButton } from '@/src/components/export';
import { readEveryWindow } from '@/src/lib/export';
import { repositories } from '@/src/lib/repositories';
import { ScheduleThisReport } from '@/src/components/emailNotifications/ScheduleThisReport';
import { ListFilterChips } from '../lists/ListFilterChips';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useDailySiteReports, useDailySiteReportStatusCounts, useDsrValidationQueue } from '@/src/hooks/useDailySiteReports';
import { useDailyReportValidateRoles } from '@/src/hooks/useDailySiteReports';
import { useDailyReportSteps } from '@/src/hooks/useDailySiteReports';
import { useCrews } from '@/src/hooks/useCrews';
import { NewSiteReportDialog } from './NewSiteReportDialog';
import { CrewsLink } from './CrewsLink';
import {
  SITE_REPORT_STATUSES, siteReportColumns, siteReportFilterDefs, siteReportGroupOf, siteReportGroupOptions, siteReportViewOptions,
} from './list/siteReportListConfig';
import type { DsrListFilter, DsrStatus } from '@/src/lib/db/dailySiteReports';

import { DataTable } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
/**
 * `/site-reports` (#1522) on the assembled list block (#3278, #3284 phase B): the block draws the header, the
 * view pills, the chips, the Group control, the Columns chooser, the Export & import menu and "Showing n of
 * N". The status tabs carry the counts (the "Waiting to validate" tab is the validation queue, FR-DSR-017) and
 * a Waiting column ages each report in it. Reads are RLS-scoped; the list itself is filtered by status and paged (FR-DSR-021).
 */
const SiteReports: React.FC = () => {
  const { t } = useTranslation('siteReport');
  const navigate = useNavigate();
  const currentUser = useAuth().currentUser;
  const userId = currentUser?.id ?? null;
  const builtInRoleKey = currentUser?.built_in_role ?? null;
  const dailyReportValidateRoles = useDailyReportValidateRoles().data;
  const { realRole } = useEffectiveRole();
  const [params, setParams] = useSearchParams();
  const crewId = params.get('crew') ?? '';
  const crews = useCrews();
  const page = Math.max(0, Number(params.get('page') ?? '0') || 0);
  const [pageSize, setPageSize] = usePageSize(DSR_PAGE_SIZE);
  const [newOpen, setNewOpen] = useState(false);
  const [groupMode, setGroupMode] = useState('workOrder');
  // The check step settings. Until they answer, no word of the step shows, and the status choices and the total wait: either would be wrong with the step on.
  const stepsRead = useDailyReportSteps();
  const steps = stepsRead.data;
  const checkStep = steps?.checkStep === true;
  const asked = params.get('status') ?? '';
  // "Waiting for check" is a view only while the step is on. Once the settings are read and the step is off, or the read failed, an old address shows every report.
  const status = (SITE_REPORT_STATUSES as string[]).includes(asked) && (asked !== 'waiting_check' || checkStep || (steps === undefined && !stepsRead.isError))
    ? (asked as DsrStatus)
    : undefined;

  // A PM's own-project check happens per record; at list level the role decides whether the doorway shows.
  const asOwnPm = { realRole, builtInRoleKey, dailyReportValidateRoles, currentUserId: userId, record: { project_manager_id: userId } };
  const enterRoles = steps?.builtInRolesEnabled ? steps.enterRoles : undefined;
  const mayEnter = can('create', 'dailySiteReport', { ...asOwnPm, dailyReportEnterRoles: enterRoles });
  const filter = useMemo<DsrListFilter>(() => ({ ...(status ? { status } : {}), ...(crewId ? { crewId } : {}), ...(pageSize === DSR_PAGE_SIZE ? {} : { pageSize }) }), [status, crewId, pageSize]);
  const mayValidate = can('approve', 'dailySiteReport', { ...asOwnPm, record: { ...asOwnPm.record, author_id: null } });
  const list = useDailySiteReports(filter, page);
  const queueData = useDsrValidationQueue(mayValidate).data;
  const queue = useMemo(() => new Map((queueData ?? []).map((q) => [q.report_id, q])), [queueData]);
  const reports = list.isError ? undefined : list.data;
  const totals = useDailySiteReportStatusCounts(crewId, page, status, reports);
  const counts = reports ? totals.data : undefined;
  const stockOn = useDsrStockSettings().data?.enabled === true;
  const stockFlags = useDsrStockFlags((list.data?.rows ?? []).filter((r) => r.status === 'validated').map((r) => r.id), stockOn).data;

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null || value === '') next.delete(key); else next.set(key, value);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  const showAll = () => {
    const next = new URLSearchParams(params);
    for (const key of ['crew', 'status', 'page']) next.delete(key);
    setParams(next);
  };

  // The list's one description (columns, view pills, chip fields, group options) lives in one module so the
  // block's toolbar and this table read the same definition (#3284).
  const crewOptions = useMemo(
    () => (crews.data ?? []).map((c) => ({ value: c.id, label: `${c.name} · ${c.code}` })),
    [crews.data],
  );
  const columns = useMemo(() => siteReportColumns(t, stockFlags, { groupedByWorkOrder: groupMode === 'workOrder', queue }), [t, stockFlags, groupMode, queue]);
  // The export always carries the work order column, grouped or not.
  const exportColumns = useMemo(() => siteReportColumns(t, stockFlags), [t, stockFlags]);
  const columnVisibility = useColumnVisibility('siteReports', columns, userId ?? undefined);
  const totalInView = counts ? (status ? counts[status] : stepsRead.isPending ? undefined : SITE_REPORT_STATUSES.filter((k) => checkStep || k !== 'waiting_check').reduce((n, k) => n + counts[k], 0)) : undefined;
  const exactTotal = reports?.hasMore && totalInView !== undefined && totalInView <= (page + 1) * pageSize
    ? undefined : totalInView ?? (reports && !reports.hasMore ? page * pageSize + reports.rows.length : undefined);

  return (
    <ListPage
      title={t('title', 'Site reports')}
      count={exactTotal}
      countLine={exactTotal === undefined && reports && !stepsRead.isPending ? t('list.loadedCount', { count: reports.rows.length, defaultValue: '{{count}} reports loaded, more available' }) : undefined}
      primaryAction={mayEnter ? <Button variant="primary" onClick={() => setNewOpen(true)}>{t('newReport', 'New report')}</Button> : null}
      headerSecondaryActions={<CrewsLink />}
      // The file holds every report of the current filter, read page by page when Export is chosen; a page that fails fails the export.
      exportImport={{
        content: (
          <>
            <ExportAllButton fetchRows={() => readEveryWindow((i) => repositories.dailySiteReport.list({ ...filter, pageSize: 200 }, i))} hasRows={(list.data?.rows.length ?? 0) > 0} columns={exportColumns} entity={t('title', 'Site reports')} />
            <ScheduleThisReport kind="daily_progress" />
          </>
        ),
      }}
      viewsConfig={{
        options: siteReportViewOptions(t, counts, checkStep),
        value: status ?? '',
        onChange: (next) => setParam('status', next || null),
        ariaLabel: t('list.status', 'Status'),
        semantics: 'menu',
        pending: stepsRead.isPending,
      }}
      filterBuilder={crewOptions.length === 0 ? undefined : (
        <ListFilterChips
          defs={siteReportFilterDefs(t, crewOptions)}
          values={{ crew: crewId }}
          onChange={(next) => setParam('crew', next.crew || null)}
          testId="dsr-filter-chips"
        />
      )}
      groupConfig={{
        label: t('list.groupBy', { defaultValue: 'Group by' }),
        value: groupMode,
        onChange: (next) => setGroupMode(next),
        options: siteReportGroupOptions(t),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      mobileToolbarTestId="dsr-mobile-toolbar"
      desktopToolbarTestId="dsr-toolbar-row"
      mobileCountTestId="dsr-mobile-count"
    >
      <div className="space-y-3">
      {stepsRead.isError && !steps && (
        <StatusNotice tone="warning" role="alert" data-testid="dsr-steps-failed">
          <p className="font-medium text-foreground">{t('check.settingsFailedTitle', 'The check settings did not load')}</p>
          <p>{t('check.settingsFailedListDetail', 'Without them, the Waiting for check view and the New report action may be missing. Check the connection and try again.')}</p>
          <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => void stepsRead.refetch()}>{t('check.settingsRetry', 'Try again')}</Button></div>
        </StatusNotice>
      )}
      <section aria-label={t('list.title', 'Reports')} className="space-y-3">
        {list.isPending ? (
          <ListState variant="loading" rows={4} />
        ) : list.isError ? (
          <ListState variant="error" title={t('list.error', 'Reports could not be loaded.')} onRetry={() => void list.refetch()} />
        ) : list.data.rows.length === 0 ? (
          page > 0 ? (
            <ListState variant="empty" icon="reports" title={t('list.emptyPage', 'No reports on this page')}
              action={{ label: t('list.firstPage', 'First page'), onClick: () => setParam('page', null) }} />
          ) : status || crewId ? (
            <ListState variant="empty" icon="reports" title={t('list.noMatches', 'No reports match these filters')}
              action={{ label: t('list.showAll', 'Show all reports'), onClick: showAll }} />
          ) : (
            <ListState variant="empty" icon="reports" title={t('list.empty', 'No site reports yet')}
              action={mayEnter ? { label: t('newReport', 'New report'), onClick: () => setNewOpen(true), create: true } : undefined} />
          )
        ) : (
          <>
            <div data-testid="dsr-list">
              <DataTable
                tableId="site-report-list"
                rows={list.data.rows}
                rowKey={(r) => r.id}
                rowHref={(r) => `/site-reports/${r.id}`}
                onActivate={(r) => navigate(`/site-reports/${r.id}`)}
                rowLabel={(r) => r.work_order_label}
                columns={columns}
                hiddenColumns={columnVisibility.hiddenColumns}
                groupBy={groupMode === 'none' ? undefined : (r) => siteReportGroupOf(groupMode, r, t) ?? ''}
                groupLabel={groupMode === 'none' ? undefined : (key) => <span className="whitespace-normal break-words">
                  {key}<span className="ml-2 font-normal text-muted-foreground">{list.data.rows.filter((r) => (siteReportGroupOf(groupMode, r, t) ?? '') === key).length}</span>
                </span>}
              />
            </div>
          </>
        )}
        {!list.isPending && !list.isError && list.data && <WindowPaginationFooter page={page + 1} pageSize={pageSize} shown={list.data.rows.length}
          total={exactTotal} hasMore={list.data.hasMore} onPageChange={(next) => setParam('page', String(next - 1))} onPageSizeChange={setPageSize} />}
      </section>

      {newOpen && <NewSiteReportDialog onClose={() => setNewOpen(false)} onCreated={(id) => navigate(`/site-reports/${id}`)} />}
      </div>
    </ListPage>
  );
};

export default SiteReports;
