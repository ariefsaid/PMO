import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportAllButton } from '@/src/components/export';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { useMaterialRequestHeaders, useMaterialRequestPages, useWaitingForMe } from '@/src/hooks/useMaterialRequests';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useAllWorkOrders } from '@/src/hooks/useWorkOrders';
import { materialRequestRepository } from '@/src/lib/repositories/materialRequests';
import { MATERIAL_REQUEST_PAGE_SIZE, type MaterialRequestHeaderRow, type MaterialRequestListRow, type MaterialRequestStatus, type WaitingStep } from '@/src/lib/repositories/materialRequests';
import { formatDay } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { RequestStatusPill, RequestWorkOrder } from './materialRequests/shared';
import { useLabels } from './materialRequests/useMaterialRequestText';
import { lateDaysOf } from './materialRequests/traceRules';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { MATERIAL_REQUESTS_LIST_ID, waitingMaterialRequestSearchMatches } from './my-work/materialRequestsList';
import { ListFilterChips } from './lists/ListFilterChips';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
const STATUSES: MaterialRequestStatus[] = ['draft', 'pending', 'approved', 'fulfilled', 'rejected', 'cancelled'];
type View = 'waiting' | 'all';
type GroupBy = 'none' | 'status' | 'workOrder' | 'project';
type WaitingListRow = WaitingStep & { header: MaterialRequestHeaderRow | undefined };

/** The needed-by day, with the days late in words under it when the request is still open past it (#3589). */
const NeededBy: React.FC<{ neededBy: string | null; late: number | null }> = ({ neededBy, late }) => {
  const { t } = useTranslation('materialTrace');
  return <>{formatDay(neededBy)}{late !== null && <span className="block text-control font-medium text-warning-foreground" data-testid="mrq-list-late">
    {t('list.late', { count: late, defaultValue_one: 'Late {{count}} day', defaultValue_other: 'Late {{count}} days' })}</span>}</>;
};

/** Material requests (#2524): every request the caller can see, and the steps waiting for them. */
const MaterialRequestsPage: React.FC = () => {
  const { t } = useTranslation('materialRequests');
  const navigate = useNavigate();
  const may = usePermission();
  const labels = useLabels();
  const today = useOrgToday();
  const { values, setFilters, search: searchInput, setSearch } = useDebouncedUrlFilters(['view', 'status', 'workOrderId', 'neededFrom', 'neededTo', 'q', 'page'], { page: '' });
  // #3589: with no view chosen, the list opens on "Waiting for me" only when something waits; otherwise on every request, so a
  // requester's own draft is never hidden behind an empty queue. A view named in the address always wins.
  const chosenView: View | undefined = values.view === 'all' ? 'all' : values.view === 'waiting' ? 'waiting' : undefined;
  const status = STATUSES.find((candidate) => candidate === values.status) ?? '';
  const workOrderId = values.workOrderId;
  const neededFrom = values.neededFrom;
  const neededTo = values.neededTo;
  const search = values.q ?? '';
  const hasActiveFilters = Boolean(search.trim() || status || workOrderId || neededFrom || neededTo);
  const page = parsePageParam(values.page);
  const [pageSize, setPageSize] = usePageSize(MATERIAL_REQUEST_PAGE_SIZE);
  const setPage = useCallback((next: number, options?: { replace?: boolean }) =>
    setFilters({ page: next > 1 ? String(next) : '' }, options), [setFilters]);
  const setView = useCallback((next: View) => setFilters({ view: next, status: '', workOrderId: '', neededFrom: '', neededTo: '', page: '' }), [setFilters]);
  const filter = useMemo(() => ({
    ...(status ? { statuses: [status] as MaterialRequestStatus[] } : {}),
    ...(workOrderId ? { workOrderId } : {}),
    ...(neededFrom ? { neededFrom } : {}),
    ...(neededTo ? { neededTo } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  }), [status, workOrderId, neededFrom, neededTo, search]);
  const waiting = useWaitingForMe(chosenView !== 'all');
  const nothingWaits = !waiting.isPending && !waiting.isError && (waiting.data ?? []).length === 0;
  const view: View = chosenView ?? (nothingWaits ? 'all' : 'waiting');
  const list = useMaterialRequestPages(filter, page, view === 'all', pageSize === MATERIAL_REQUEST_PAGE_SIZE ? undefined : pageSize);
  // The work order choices are read when the filter menu is first touched, or when the address already holds a work order filter (its chip needs the label).
  const [filterMenuTouched, setFilterMenuTouched] = useState(false);
  const workOrdersQuery = useAllWorkOrders(view === 'all' && (filterMenuTouched || Boolean(workOrderId)));
  const projectsQuery = useProjectPickerOptions();
  const workOrderOptions = useMemo(() => (workOrdersQuery.data ?? []).map((workOrder) => ({
    value: workOrder.id,
    label: [workOrder.wo_number, workOrder.title].filter(Boolean).join(' · '),
  })), [workOrdersQuery.data]);
  const projectNames = useMemo(() => new Map((projectsQuery.data ?? []).map((project) => [project.id, projectDisplayName(project)])), [projectsQuery.data]);
  const waitingIds = useMemo(() => [...new Set((waiting.data ?? []).map((row) => row.requestId))], [waiting.data]);
  const headers = useMaterialRequestHeaders(waitingIds);
  const headerById = useMemo(() => new Map((headers.data ?? []).map((row) => [row.id, row])), [headers.data]);
  const waitingReady = !waiting.isPending && !waiting.isError && waiting.data !== undefined;
  const missingHeaders = waitingIds.some((id) => !headerById.has(id));
  const loadingDetails = waitingReady && waitingIds.length > 0 && headers.isPending;
  const detailError = waitingReady && waitingIds.length > 0 && !headers.isPending && (headers.isError || missingHeaders);
  const detailsReady = waitingReady && !loadingDetails && !detailError;

  const waitingRows = useMemo<WaitingListRow[]>(() => (waiting.data ?? [])
    .map((row) => ({ ...row, header: headerById.get(row.requestId) }))
    .filter((row) => waitingMaterialRequestSearchMatches({
      number: row.header?.number,
      workOrder: row.header?.workOrder,
    }, search)), [waiting.data, headerById, search]);
  const waitingPageRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return waitingRows.slice(start, start + pageSize);
  }, [waitingRows, page, pageSize]);
  const allRows = list.data?.rows ?? [];
  // A search needs the request numbers and work orders. Do not reset a deep link
  // or report zero matches while that batch is incomplete.
  const partialSearch = Boolean(search.trim()) && !detailsReady;
  const waitingCount = !waitingReady || partialSearch ? undefined : waitingRows.length;
  useClampPage(page, view === 'all' ? list.total : waitingCount, pageSize, setPage);

  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const groupOptions = [
    { value: 'none', label: t('ui:listPage.noGrouping', 'No grouping') },
    { value: 'status', label: t('list.columns.status', 'Status') },
    { value: 'workOrder', label: t('list.columns.workOrder', 'Work order') },
    { value: 'project', label: t('list.columns.project', 'Project') },
  ];

  const waitingColumns = useMemo<Column<WaitingListRow>[]>(() => [
    { key: 'number', header: t('list.columns.number', 'Request'), kind: 'primary', rowHeader: true,
      cell: (row) => <span className="font-semibold">{row.header?.number ?? t('inbox.open', 'Open request')}</span>,
      sortValue: (row) => row.header?.number, exportValue: (row) => row.header?.number ?? '' },
    { key: 'step', header: t('list.columns.step', 'Your step'),
      cell: (row) => <>{t('list.stepOf', 'Step {{n}}: {{label}}', { n: row.stepPosition, label: row.label })}
        {row.actingFor && <span className="ml-2 text-muted-foreground">{t('list.standingIn', 'standing in')}</span>}</>,
      sortValue: (row) => row.stepPosition, exportValue: (row) => t('list.stepOf', 'Step {{n}}: {{label}}', { n: row.stepPosition, label: row.label }) },
    { key: 'workOrder', header: t('list.columns.workOrder', 'Work order'),
      cell: (row) => row.header ? <RequestWorkOrder workOrderId={row.header.workOrderId} projectId={row.header.projectId} workOrder={row.header.workOrder} compact /> : '—',
      sortValue: (row) => row.header?.workOrder?.wo_number ?? row.header?.workOrder?.title,
      exportValue: (row) => row.header?.workOrder ? [row.header.workOrder.wo_number, row.header.workOrder.title].filter(Boolean).join(' · ') : '' },
    { key: 'needed', header: t('list.columns.neededBy', 'Needed by'), cell: (row) => <NeededBy neededBy={row.header?.neededBy ?? null} late={row.header ? lateDaysOf(row.header.status, row.header.neededBy, today) : null} />,
      sortValue: (row) => row.header?.neededBy, exportValue: (row) => row.header?.neededBy ?? '', exportType: 'date' },
    { key: 'sent', header: t('list.columns.submitted', 'Sent'), cell: (row) => formatDay(row.submittedAt),
      sortValue: (row) => row.submittedAt, exportValue: (row) => row.submittedAt ?? '', exportType: 'date' },
  ], [t, today]);
  const columns = useMemo<Column<MaterialRequestListRow>[]>(() => [
    { key: 'number', header: t('list.columns.number', 'Request'), kind: 'primary', rowHeader: true,
      cell: (row) => <span className="font-semibold">{row.number}</span>, sortValue: (row) => row.number, exportValue: (row) => row.number },
    { key: 'workOrder', header: t('list.columns.workOrder', 'Work order'),
      cell: (row) => <RequestWorkOrder workOrderId={row.workOrderId} projectId={row.projectId} workOrder={row.workOrder} compact />,
      sortValue: (row) => row.workOrder?.wo_number ?? row.workOrder?.title,
      exportValue: (row) => row.workOrder ? [row.workOrder.wo_number, row.workOrder.title].filter(Boolean).join(' · ') : '' },
    { key: 'status', header: t('list.columns.status', 'Status'), cell: (row) => <span className="flex flex-wrap items-center gap-2">
      <RequestStatusPill status={row.status} />
      {waitingIds.includes(row.id) && <span className="text-control text-primary-text">{t('list.waitingForYou', 'Waiting for you')}</span>}</span>,
      sortValue: (row) => row.status, exportValue: (row) => labels.status[row.status] },
    { key: 'needed', header: t('list.columns.neededBy', 'Needed by'), cell: (row) => <NeededBy neededBy={row.neededBy} late={lateDaysOf(row.status, row.neededBy, today)} />,
      sortValue: (row) => row.neededBy, exportValue: (row) => row.neededBy, exportType: 'date' },
    { key: 'created', header: t('list.columns.raised', 'Raised'), cell: (row) => formatDay(row.createdAt),
      sortValue: (row) => row.createdAt, exportValue: (row) => row.createdAt, exportType: 'date' },
  ], [t, labels.status, waitingIds, today]);
  const waitingVisibility = useColumnVisibility(`${MATERIAL_REQUESTS_LIST_ID}-waiting`, waitingColumns);
  const allVisibility = useColumnVisibility(MATERIAL_REQUESTS_LIST_ID, columns);
  const activeColumns = view === 'waiting' ? waitingColumns : columns;
  const exportMenu = view === 'waiting'
    ? <ExportAllButton fetchRows={async () => waitingRows} columns={waitingColumns} hasRows={detailsReady && waitingRows.length > 0} entity={t('list.title', 'Material requests')} />
    : <ExportAllButton fetchRows={() => materialRequestRepository.listAll(filter)} columns={columns} hasRows={(list.total ?? allRows.length) > 0} entity={t('list.title', 'Material requests')} />;
  const emptyView = view === 'waiting'
    ? detailsReady && waitingRows.length === 0
    : Boolean(list.data) && allRows.length === 0;
  const newRequest = may('create', 'materialRequest')
    ? { label: t('list.new', 'New request'), onClick: () => navigate('/material-requests/new'), create: true } : undefined;

  return (
    <ListPage
      title={t('list.title', 'Material requests')}
      count={view === 'waiting' ? waitingCount : list.total ?? allRows.length}
      countLine={view === 'waiting' && waitingCount === undefined ? '\u00A0' : undefined}
      primaryAction={<CanWrite entity="materialRequest" action="create">
        <Button variant="primary" onClick={() => navigate('/material-requests/new')}><Icon name="plus" />{t('list.new', 'New request')}</Button>
      </CanWrite>}
      headerSecondaryActions={<Link to="/material-requests/settings" className={buttonClasses('outline')}><Icon name="admin" />{t('list.settings', 'Approval settings')}</Link>}
      searchConfig={{ value: searchInput, onChange: setSearch, placeholder: t('list.searchPlaceholder', 'Search material requests…'),
        ariaLabel: t('list.search', 'Search material requests'), searchSurface: 'material-requests-list', module: 'material-requests',
        resultCount: view === 'all' ? list.total : waitingCount }}
      viewsConfig={{
        options: [
          { value: 'waiting', label: t('list.waiting', 'Waiting for me'), count: waitingCount },
          { value: 'all', label: t('list.all', 'All requests'), count: list.total },
        ], value: view, onChange: setView, ariaLabel: t('list.viewsLabel', 'Request views'), semantics: 'tabs',
      }}
      filterBuilder={view === 'all' ? <>
        <div onPointerDownCapture={() => setFilterMenuTouched(true)} onKeyDownCapture={() => setFilterMenuTouched(true)}>
        <ListFilterChips
          defs={[
            { key: 'status', label: t('list.columns.status', 'Status'), kind: 'select', options: STATUSES.map((value) => ({ value, label: labels.status[value] })) },
            { key: 'workOrderId', label: t('list.columns.workOrder', 'Work order'), kind: 'select', options: workOrderOptions.map((option) => ({ ...option, disabled: workOrdersQuery.isPending || workOrdersQuery.isError })) },
            { key: 'neededFrom', label: t('list.filters.neededFrom', 'Needed from'), kind: 'date', max: neededTo || undefined },
            { key: 'neededTo', label: t('list.filters.neededTo', 'Needed to'), kind: 'date', min: neededFrom || undefined },
          ]}
          values={{ ...(status ? { status } : {}), ...(workOrderId ? { workOrderId } : {}), ...(neededFrom ? { neededFrom } : {}), ...(neededTo ? { neededTo } : {}) }}
          onChange={(next) => setFilters({ status: next.status ?? '', workOrderId: next.workOrderId ?? '', neededFrom: next.neededFrom ?? '', neededTo: next.neededTo ?? '', page: '' })}
        />
        </div>
        {workOrdersQuery.isError && <ListState quiet variant="error" title={t('list.workOrdersFilterError', "Couldn't load work-order filters")} onRetry={() => void workOrdersQuery.refetch()} />}
        {projectsQuery.isError && <ListState quiet variant="error" title={t('list.projectNamesError', 'Project names could not be loaded.')} onRetry={() => void projectsQuery.refetch()} />}
      </> : undefined}
      groupConfig={{ label: t('ui:listPage.groupBy', 'Group by'), value: groupBy,
        onChange: (value) => setGroupBy(value as GroupBy), options: groupOptions }}
      columnsConfig={view === 'waiting' ? waitingVisibility.columnsConfig : allVisibility.columnsConfig}
      showing={view === 'waiting'
        ? (waitingCount !== undefined ? { shown: waitingPageRows.length, total: waitingCount } : undefined)
        : (list.data ? { shown: allRows.length, total: list.total ?? allRows.length } : undefined)}
      exportImport={{ label: t('ui:table.export', 'Export'), content: exportMenu }}
    >
      {view === 'waiting' ? <>
        {waiting.isPending && <ListState variant="loading" shape="table" rows={3} />}
        {!waiting.isPending && waiting.isError && <ListState variant="error" title={t('list.waitingError', 'Your approvals could not be loaded.')}
          sub={t('list.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void waiting.refetch()} />}
        {loadingDetails && <p role="status" className="py-2 text-control text-muted-foreground">
          {t('inbox.loadingDetails', 'Loading request details…')}
        </p>}
        {detailError && <ListState variant="error" quiet
          title={missingHeaders
            ? t('inbox.missingDetails', 'Some request details are unavailable.')
            : t('inbox.refreshFailed', 'Could not update request details.')}
          retrying={headers.isFetching} onRetry={() => void headers.refetch({ cancelRefetch: false })} />}
        {emptyView && <>
          <ListState variant="empty" title={search ? t('list.filteredWaitingEmpty', 'No waiting requests match this search') : t('list.waitingEmpty', 'Nothing is waiting for you')} action={search ? undefined : newRequest} />
          <PaginationFooter total={0} shown={0} pagination={{ page: 1, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }} />
        </>}
        {waitingReady && waitingPageRows.length > 0 && <DataTable<WaitingListRow> rows={waitingPageRows} columns={activeColumns as Column<WaitingListRow>[]} rowKey={(row) => `${row.requestId}:${row.stepPosition}`}
          onActivate={(row) => navigate(`/material-requests/${row.requestId}`)}
          rowLabel={(row) => row.header
            ? t('list.rowLabel', 'Open {{number}}', { number: row.header.number })
            : t('inbox.open', 'Open request')}
          cardFootColumn="workOrder"
          tableId="material-requests-waiting" hiddenColumns={waitingVisibility.hiddenColumns}
          groupBy={groupBy === 'none' ? undefined : (row) => !row.header ? '—' : groupBy === 'status'
            ? row.header?.status ?? '—'
            : groupBy === 'workOrder'
              ? row.header?.workOrder?.title ?? t('list.noWorkOrder', 'No work order')
              : row.header?.projectId ?? '__no_project__'}
          groupLabel={(key) => groupBy === 'project' ? key === '__no_project__' ? t('list.noProject', 'No project') : projectNames.get(key) ?? key : key}
          groupHeaderSpan total={waitingRows.length} pagination={{
            page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize,
            rangeLabel: partialSearch ? (range) => t('ui:listPage.showingLoaded', { ...range, defaultValue: 'Showing {{from}}–{{to}} of {{total}} loaded' }) : undefined,
          }} />}
      </> : <>
        {list.isPending && <ListState variant="loading" shape="table" rows={4} />}
        {!list.isPending && list.isError && <ListState variant="error" title={t('list.error', 'Material requests could not be loaded.')}
          sub={t('list.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void list.refetch()} />}
        {list.data && (allRows.length === 0
          ? <>
              <ListState variant="empty" title={hasActiveFilters ? t('list.filteredEmpty', 'No material requests match these filters') : t('list.empty', 'No material requests yet')} action={hasActiveFilters ? undefined : newRequest} />
              <PaginationFooter total={list.total ?? 0} shown={0} pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }} />
            </>
          : <DataTable<MaterialRequestListRow> rows={allRows} columns={activeColumns as Column<MaterialRequestListRow>[]} rowKey={(row) => row.id}
              onActivate={(row) => navigate(`/material-requests/${row.id}`)}
              rowLabel={(row) => t('list.rowLabel', 'Open {{number}}', { number: row.number })}
              cardFootColumn="workOrder"
              tableId="material-requests-table" hiddenColumns={allVisibility.hiddenColumns}
              groupBy={groupBy === 'none' ? undefined : (row) => groupBy === 'status'
                ? labels.status[row.status]
                : groupBy === 'workOrder'
                  ? row.workOrder?.title ?? t('list.noWorkOrder', 'No work order')
                  : row.projectId ?? '__no_project__'}
              groupLabel={(key) => groupBy === 'project' ? key === '__no_project__' ? t('list.noProject', 'No project') : projectNames.get(key) ?? key : key}
              groupHeaderSpan total={list.total ?? allRows.length} pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }} />)}
      </>}
    </ListPage>
  );
};

export default MaterialRequestsPage;
