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
import { formatDay } from '@/src/lib/format';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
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
  const [group, setGroup] = useState<'none' | 'status'>('none');

  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status).filter(Boolean))].sort(), [rows]);

  const defs: ListFilterDef[] = useMemo(() => (statuses.length === 0 ? [] : [{
    key: 'status',
    label: t('woSection.filter.status', 'Filter by status'),
    kind: 'select' as const,
    options: statuses.map((value) => ({ value, label: value })),
  }]), [statuses, t]);

  const who = useCallback((r: DsrReportListRow) => r.crew_name
    ? t('list.crewLabel', { defaultValue: 'Crew {{name}}', name: r.crew_name })
    : r.person_name ? t('list.personLabel', { defaultValue: 'Person {{name}}', name: r.person_name }) : '—', [t]);

  const columns: Column<DsrReportListRow>[] = useMemo(() => [
    {
      key: 'work_date',
      header: t('woSection.col.date', 'Date'),
      kind: 'date',
      cell: (r) => <span className="tabular-nums text-foreground">{formatDay(r.work_date)}</span>,
      exportValue: (r) => r.work_date,
    },
    {
      key: 'who',
      header: t('woSection.col.who', 'Crew or person'),
      cell: (r) => <span className="min-w-0 truncate text-foreground">{who(r)}</span>,
      exportValue: (r) => r.crew_name ?? r.person_name ?? '',
    },
    {
      key: 'author_name',
      header: t('woSection.col.author', 'Author'),
      cell: (r) => <span className="truncate text-muted-foreground">{r.author_name ?? '—'}</span>,
      exportValue: (r) => r.author_name ?? '',
      colClassName: 'hidden sm:table-cell',
    },
    {
      key: 'status',
      header: t('woSection.col.status', 'Status'),
      cell: (r) => <StatusPill record="siteReport" state={r.status} />,
      exportValue: (r) => r.status,
    },
  ], [t, who]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return rows.filter((r) => {
      if (filters.status && r.status !== filters.status) return false;
      if (!query) return true;
      return [r.crew_name, r.person_name, r.author_name, formatDay(r.work_date)]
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
          groupBy={group === 'none' ? undefined : (r) => r.status}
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
