import { useDsrStockFlags, useDsrStockSettings } from '@/src/hooks/useDsrStockIssue';
import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, DataTable, ListPage, ListState, StatusPill } from '@/src/components/ui';
import { useColumnVisibility } from '@/src/components/ui/useColumnVisibility';
import { ExportButton } from '@/src/components/export';
import { ScheduleThisReport } from '@/src/components/emailNotifications/ScheduleThisReport';
import { ListFilterChips } from '../lists/ListFilterChips';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useDailySiteReports, useDsrValidationQueue } from '@/src/hooks/useDailySiteReports';
import { useDailyReportValidateRoles } from '@/src/hooks/useDailyReportValidateRoles';
import { useCrews } from '@/src/hooks/useCrews';
import { formatDay } from '@/src/lib/format';
import { NewSiteReportDialog } from './NewSiteReportDialog';
import { CrewsLink } from './CrewsLink';
import {
  SITE_REPORT_STATUSES, siteReportColumns, siteReportFilterDefs, siteReportGroupOf, siteReportGroupOptions, siteReportViewOptions,
} from './list/siteReportListConfig';
import type { DsrListFilter, DsrStatus } from '@/src/lib/db/dailySiteReports';

/**
 * `/site-reports` (#1522) on the assembled list block (#3278, #3284 phase B): the block draws the header, the
 * view pills, the chips, the Group control, the Columns chooser, the Export & import menu and "Showing n of
 * N"; the QS validation queue (what waits on the viewer first, oldest first, FR-DSR-017) stays page content
 * above the list. Reads are RLS-scoped; the list itself is filtered by status and paged (FR-DSR-021).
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
  const [newOpen, setNewOpen] = useState(false);
  const [groupMode, setGroupMode] = useState('none');
  const status = (SITE_REPORT_STATUSES as string[]).includes(params.get('status') ?? '')
    ? (params.get('status') as DsrStatus)
    : undefined;

  // A PM's own-project check happens per record; at list level the role decides whether the doorway shows.
  const asOwnPm = { realRole, builtInRoleKey, dailyReportValidateRoles, currentUserId: userId, record: { project_manager_id: userId } };
  const mayEnter = can('create', 'dailySiteReport', asOwnPm);
  const mayValidate = can('approve', 'dailySiteReport', { ...asOwnPm, record: { ...asOwnPm.record, author_id: null } });
  const filter = useMemo<DsrListFilter>(() => ({ ...(status ? { status } : {}), ...(crewId ? { crewId } : {}) }), [status, crewId]);
  const list = useDailySiteReports(filter, page);
  const queue = useDsrValidationQueue(mayValidate);
  const stockOn = useDsrStockSettings().data?.enabled === true;
  const stockFlags = useDsrStockFlags((list.data?.rows ?? []).filter((r) => r.status === 'validated').map((r) => r.id), stockOn).data;

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null || value === '') next.delete(key); else next.set(key, value);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  const queueRows = queue.data ?? [];
  // The list's one description (columns, view pills, chip fields, group options) lives in one module so the
  // block's toolbar and this table read the same definition (#3284).
  const crewOptions = useMemo(
    () => (crews.data ?? []).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    [crews.data],
  );
  const columns = useMemo(() => siteReportColumns(t, stockFlags), [t, stockFlags]);
  const columnVisibility = useColumnVisibility('siteReports', columns, userId ?? undefined);
  // The read is one bounded page with `hasMore` and no exact total, so "Showing n of N" only speaks
  // when the page in hand IS the whole list; while more pages exist the pager carries the continuation.
  const completeOnOnePage = !list.isPending && !list.isError && !!list.data && !list.data.hasMore;

  return (
    <ListPage
      title={t('title', 'Site reports')}
      primaryAction={mayEnter ? <Button variant="primary" onClick={() => setNewOpen(true)}>{t('newReport', 'New report')}</Button> : null}
      headerSecondaryActions={<ScheduleThisReport kind="daily_progress" />}
      // The read is one bounded page with `hasMore`: there is no export-everything read yet (exception 2).
      exportImport={{
        content: <ExportButton rows={list.data?.rows ?? []} columns={columns} entity={t('title', 'Site reports')} />,
      }}
      viewsConfig={{
        options: siteReportViewOptions(t),
        value: status ?? '',
        onChange: (next) => setParam('status', next || null),
        ariaLabel: t('list.status', 'Status'),
        semantics: 'toggle',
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
      showing={completeOnOnePage && list.data ? { shown: list.data.rows.length, total: list.data.rows.length } : undefined}
      mobileToolbarTestId="dsr-mobile-toolbar"
      desktopToolbarTestId="dsr-toolbar-row"
      mobileCountTestId="dsr-mobile-count"
    >
      <div className="space-y-6">
      <CrewsLink />

      {mayValidate && queue.isPending && <ListState variant="loading" />}
      {mayValidate && queue.isError && <ListState variant="error" title={t("common:ui.errorBoundary.title", "Something went wrong")} onRetry={() => void queue.refetch()} />}
      {mayValidate && !queue.isPending && !queue.isError && queueRows.length > 0 && (
        <section aria-labelledby="dsr-queue" className="rounded-lg border border-warning/30 bg-waiting-surface p-4" data-testid="dsr-queue">
          <h2 id="dsr-queue" className="text-base font-semibold text-foreground">
            {t('queue.title', 'To validate')} <span className="tabular-nums">{queueRows.length}</span>
          </h2>
          <ul className="mt-3 divide-y divide-border">
            {queueRows.map((q) => (
              <li key={q.report_id} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <Link to={`/site-reports/${q.report_id}`} className="font-medium text-primary-text hover:underline">
                  {q.work_order_label} · {formatDay(q.work_date)}
                </Link>
                <span className="text-muted-foreground">{q.author_name ?? '—'}</span>
                {q.age_days > 0 && <span>{t('queue.due', { defaultValue: 'Due {{count}} days', count: q.age_days })}</span>}
                {q.unrated_lines > 0 && <StatusPill variant="warn">{t('queue.unrated', { defaultValue: '{{count}} without rate', count: q.unrated_lines })}</StatusPill>}
                {q.waiting_for_validator && <span>{t('queue.noValidator', 'Waiting for a validator')}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label={t('list.title', 'Reports')} className="space-y-3">
        {list.isPending ? (
          <ListState variant="loading" rows={4} />
        ) : list.isError ? (
          <ListState variant="error" title={t('list.error', "Couldn't load reports")} onRetry={() => void list.refetch()} />
        ) : list.data.rows.length === 0 ? (
          <ListState variant="empty" icon="reports" title={t('list.empty', 'No site reports yet')}
            action={mayEnter ? { label: t('newReport', 'New report'), onClick: () => setNewOpen(true) } : undefined} />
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
              />
            </div>
            {(page > 0 || list.data.hasMore) && (
              <nav className="flex items-center justify-end gap-2" aria-label={t('list.pages', 'Pages')}>
                <Button variant="ghost" disabled={page === 0} onClick={() => setParam('page', String(page - 1))}>{t('list.previous', 'Previous')}</Button>
                <Button variant="ghost" disabled={!list.data.hasMore} onClick={() => setParam('page', String(page + 1))}>{t('list.next', 'Next')}</Button>
              </nav>
            )}
          </>
        )}
      </section>

      {newOpen && <NewSiteReportDialog onClose={() => setNewOpen(false)} onCreated={(id) => navigate(`/site-reports/${id}`)} />}
      </div>
    </ListPage>
  );
};

export default SiteReports;
