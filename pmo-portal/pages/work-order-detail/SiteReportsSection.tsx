import { IndividualDecisionNotice } from '@/src/components/blocks/IndividualDecisionNotice';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips, type ListFilterDef, type ListFilterValues } from '@/pages/lists/ListFilterChips';
import { AuthContext } from '@/src/auth/AuthContext';
import { useDailySiteReports } from '@/src/hooks/useDailySiteReports';
import type { DsrReportListRow } from '@/src/lib/db/dailySiteReports';
import { formatDay, formatWeekdayLongDayMonth } from '@/src/lib/format';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
/** "Wednesday, 30 Dec" for a work date; a value that is not a day stays as it is. */
const dayHeading = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? formatWeekdayLongDayMonth(new Date(+m[1], +m[2] - 1, +m[3])) : iso;
};
/** The block keeps the columns chooser per person; a page rendered outside a session has no per-person key. */
const useColumnViewerId = (): string | undefined => React.useContext(AuthContext)?.currentUser?.id;

/**
 * The work order's own daily site reports as the shared list block (#3282): each report with the crew
 * or person it names, searchable, filterable by status, groupable, with the columns chooser and Export.
 * The full register stays one link away.
 */
export const SiteReportsSection: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const { t } = useTranslation('siteReport');
  const currentUserId = useColumnViewerId();
  const navigate = useNavigate();
  const list = useDailySiteReports({ workOrderId }, 0);
  const rows = useMemo(() => list.data?.rows ?? [], [list.data]);
  /** Counts and ranges stay unknown until the read answers, so a pending or failed read never reads as zero. */
  const settled = !list.isPending && !list.isError;
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ListFilterValues>({});
  const [group, setGroup] = useState<'none' | 'status' | 'day'>('day');

  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status).filter(Boolean))].sort(), [rows]);

  const defs: ListFilterDef[] = useMemo(() => (statuses.length === 0 ? [] : [{
    key: 'status',
    label: t('woSection.filter.status', 'Filter by status'),
    kind: 'select' as const,
    options: statuses.map((value) => ({ value, label: t(`status:siteReport.${value}`, value) })),
  }]), [statuses, t]);

  const who = useCallback((r: DsrReportListRow) => r.crew_name
    ? t('list.crewLabel', { defaultValue: 'Crew {{name}}', name: r.crew_name })
    : r.person_name ? t('list.personLabel', { defaultValue: 'Person {{name}}', name: r.person_name }) : '—', [t]);

  /** Hours as the day group shows them: the minutes of the rows the list already read, no read for each day. */
  const hm = useCallback((m: number) => t('woSection.hm', { defaultValue: '{{h}}h {{m}}m', h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') }), [t]);
  const dayCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.work_date, (counts.get(r.work_date) ?? 0) + 1);
    return counts;
  }, [rows]);

  const columns: Column<DsrReportListRow>[] = useMemo(() => [
    {
      key: 'work_date',
      header: t('woSection.col.date', 'Date'),
      kind: 'date',
      // Each row repeats the day group, so the column is not shown while the list is grouped by day. It stays in the exported file.
      exportOnly: group === 'day',
      cell: (r) => group === 'day' ? null : <span className="tabular-nums text-foreground">{formatDay(r.work_date)}</span>,
      exportValue: (r) => r.work_date,
    },
    {
      key: 'foreman_name',
      header: t('woSection.col.foreman', 'Foreman'),
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-foreground" data-testid="wo-report-foreman">{r.foreman_name ?? '—'}</span>
          {r.author_name && <span className="truncate text-muted-foreground" data-testid="wo-report-typed-by">{t('woSection.typedBy', { defaultValue: 'Typed by {{name}}', name: r.author_name })}</span>}
        </span>
      ),
      exportValue: (r) => r.foreman_name ?? '',
    },
    {
      key: 'who',
      header: t('woSection.col.who', 'Crew or person'),
      // Shown only when a listed report has a crew or a person; it stays in the exported file.
      exportOnly: !rows.some((r) => r.crew_name || r.person_name),
      cell: (r) => <span className="min-w-0 truncate text-foreground">{who(r)}</span>,
      exportValue: (r) => r.crew_name ?? r.person_name ?? '',
    },
    {
      key: 'total_minutes',
      header: t('woSection.col.hours', 'Hours'),
      cell: (r) => <span className="tabular-nums text-foreground">{r.total_minutes == null ? '—' : hm(r.total_minutes)}</span>,
      exportValue: (r) => r.total_minutes ?? '',
    },
    // The picture moves the typist under the foreman; the data stays in the exported file as its own column.
    {
      key: 'author_name',
      header: t('woSection.col.author', 'Author'),
      exportOnly: true,
      cell: () => null,
      exportValue: (r) => r.author_name ?? '',
    },
    {
      key: 'status',
      header: t('woSection.col.status', 'Status'),
      cell: (r) => <StatusPill record="siteReport" state={r.status} />,
      exportValue: (r) => r.status,
    },
  ], [t, who, hm, group, rows]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return rows.filter((r) => {
      if (filters.status && r.status !== filters.status) return false;
      if (!query) return true;
      return [r.foreman_name, r.crew_name, r.person_name, r.author_name, formatDay(r.work_date)]
        .some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [filters, rows, search]);

  const columnVisibility = useColumnVisibility('work-order-site-reports', columns, currentUserId);

  return (
    <div data-testid="wo-site-reports">
    <ListPage
      embedded
      title={t('woSection.title', 'Site reports')}
      description={t('workOrders:recordFrame.reports', 'Daily reports for this work order.')}
      count={settled ? rows.length : undefined}
      headerSecondaryActions={<Link to="/site-reports" className="text-control text-primary-text hover:underline">{t('woSection.open', 'Open reports')}</Link>}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('woSection.search.placeholder', 'Search site reports…'),
        ariaLabel: t('woSection.search.ariaLabel', 'Search site reports'),
        searchSurface: 'work-order-site-reports',
        module: 'workOrders',
        resultCount: settled ? filtered.length : undefined,
      }}
      filterBuilder={defs.length > 0
        ? <ListFilterChips defs={defs} values={filters} onChange={setFilters} testId="wo-site-reports-filter-chips" />
        : undefined}
      groupConfig={{
        label: t('woSection.group.label', 'Group by'),
        value: group,
        onChange: (next) => setGroup(next as typeof group),
        options: [
          { value: 'none', label: t('woSection.group.none', 'Group: None') },
          { value: 'day', label: t('woSection.group.day', 'Group: Day') },
          { value: 'status', label: t('woSection.group.status', 'Group: Status') },
        ],
      }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{
        content: <ExportButton rows={filtered} columns={columns} entity={t('woSection.title', 'Site reports')} disabled={filtered.length === 0} />,
      }}
      showing={settled ? { shown: filtered.length, total: rows.length } : undefined}
      desktopToolbarTestId="wo-site-reports-toolbar"
      mobileToolbarTestId="wo-site-reports-mobile-toolbar"
    >
      <IndividualDecisionNotice />
      {list.isPending && <ListState variant="loading" shape="table" rows={2} />}
      {list.isError && <ListState variant="error" title={t('woSection.error', 'The site reports could not be loaded.')} onRetry={() => void list.refetch()} />}
      {!list.isPending && !list.isError && rows.length === 0 && (
        <ListState variant="empty" icon="doc" title={t('woSection.empty', 'No site reports on this work order yet.')} />
      )}
      {!list.isPending && !list.isError && rows.length > 0 && (
        <DataTable<DsrReportListRow>
          rows={filtered}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/site-reports/${r.id}`}
          rowLabel={(r) => t('woSection.openRow', 'Open the report of {{day}}', { day: formatDay(r.work_date) })}
          onActivate={(r) => navigate(`/site-reports/${r.id}`)}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={group === 'none' ? undefined : group === 'day' ? (r) => r.work_date : (r) => t(`status:siteReport.${r.status}`, r.status)}
          groupLabel={group === 'day' ? (key) => <>{dayHeading(key)}<span className="ml-2 font-normal text-muted-foreground">{t('woSection.dayReports', { defaultValue_one: '{{count}} report', defaultValue_other: '{{count}} reports', count: dayCounts.get(key) ?? 0 })}</span></> : undefined}
          groupHeader={group === 'day' ? (_label, dayRows) => {
            const hasHours = dayRows.some((r) => r.total_minutes != null);
            const worked = dayRows.reduce((sum, r) => sum + (r.total_minutes ?? 0), 0);
            const idle = dayRows.reduce((sum, r) => sum + (r.idle_minutes ?? 0), 0);
            const parts = [hasHours ? t('woSection.dayTotal', { defaultValue: 'Total time {{worked}}', worked: hm(worked) }) : null, idle > 0 ? t('woSection.dayIdle', { defaultValue: 'idle {{idle}} min', idle }) : null].filter(Boolean);
            return parts.length > 0 ? <span className="tabular-nums">{parts.join(' · ')}</span> : null;
          } : undefined}
          tableId="wo-site-reports"
          state={filtered.length === 0 ? 'empty' : undefined}
          emptyTitle={t('woSection.noMatchTitle', 'No site reports match these filters.')}
          emptySub={t('woSection.noMatchSub', 'Try a different status or clear the search.')}
          emptyAction={{ label: t('woSection.clearFilters', 'Clear all filters'), onClick: () => { setSearch(''); setFilters({}); } }}
        />
      )}
    </ListPage>
    </div>
  );
};
