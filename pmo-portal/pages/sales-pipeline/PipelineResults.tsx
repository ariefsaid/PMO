import React, { useContext, useLayoutEffect, useState } from 'react';
import { useOptionalPageParam } from '@/src/hooks/usePageParam';
import { PaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { ListFooterContext } from '@/src/components/templates/table/ListFooterContext';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import type { PipelineProject } from '@/src/lib/db/dashboard';
import SalesKanbanBoard from '../../components/SalesKanbanBoard';
import DraggableSalesBoard from './DraggableSalesBoard';
import type { PipelineView } from '@/src/hooks/usePipelineView';
import { ATTENTION_THRESHOLD_DAYS, type OpenFunnelStage } from '../../components/salesPipeline';
import type { DealScope } from './pipelineListModel';

import { type Column, type SortState } from '@/src/components/templates/table';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
export interface PipelineResultsProps {
  state: 'loading' | 'empty' | 'error' | undefined;
  view: PipelineView;
  isDesktop: boolean;
  scope: DealScope;
  scopeCount: number;
  filtered: PipelineProject[];
  kanbanFiltered: PipelineProject[];
  tableColumns: Column<PipelineProject>[];
  hiddenColumns?: ReadonlySet<string>;
  sort?: SortState;
  onSort?: (key: string) => void;
  groupBy?: (row: PipelineProject) => string;
  onOpen: (p: PipelineProject) => void;
  stageIndex: number | null;
  selectedStatus: OpenFunnelStage | null;
  wonPending?: boolean;
  lostPending?: boolean;
  wonError: boolean;
  lostError: boolean;
  refetchPipeline: () => void;
  refetchWon: () => void;
  refetchLost: () => void;
  clearFilters: () => void;
  filtersActive: boolean;
  narrowedWithinScope: boolean;
  classificationsActive: boolean;
  search: string;
}

export const PipelineResults: React.FC<PipelineResultsProps> = ({
  state,
  view,
  isDesktop,
  scope,
  scopeCount,
  filtered,
  kanbanFiltered,
  tableColumns,
  hiddenColumns,
  sort,
  onSort,
  groupBy,
  onOpen,
  stageIndex,
  selectedStatus,
  wonPending = false,
  lostPending = false,
  wonError,
  lostError,
  refetchPipeline,
  refetchWon,
  refetchLost,
  clearFilters,
  filtersActive,
  narrowedWithinScope,
  classificationsActive,
  search,
}) => {
  const { t } = useTranslation();
  const [requestedPage, setPage] = useOptionalPageParam();
  const [pageSize, setPageSize] = useState(50);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const mobileRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const register = useContext(ListFooterContext)?.registerTableFooter;
  const hasMobileFooter = view === 'kanban' && !isDesktop && state === undefined && filtered.length > 0;
  useLayoutEffect(() => {
    if (hasMobileFooter && register) return register();
  }, [hasMobileFooter, register]);

  if (state === 'loading') {
    return (
      <div className="rounded-lg border border-border bg-card">
        <ListState variant="loading" rows={6} />
      </div>
    );
  }

  // A scope that is made only of a still-pending read has no rows yet: skeleton that body alone.
  if ((scope === 'Won' && wonPending) || ((scope === 'Lost' || scope === 'Needs attention') && lostPending)) {
    return (
      <div className="rounded-lg border border-border bg-card">
        <ListState variant="loading" rows={6} />
      </div>
    );
  }

  if (state === 'error') {
    return (
      <ListState
        variant="error"
        title={t('sales.error.title', "Couldn't load the sales pipeline")}
        sub={t('sales.error.sub', 'Something went wrong fetching your pipeline.')}
        onRetry={refetchPipeline}
      />
    );
  }

  if (state === 'empty') {
    return (
      <ListState
        variant="empty"
        title={t('sales.empty.title', 'No projects yet')}
        sub={t('sales.empty.sub', 'Add a project to start tracking the pipeline.')}
      />
    );
  }

  // Desktop Board Presentation
  if (view === 'kanban' && isDesktop) {
    const boardZeroMatch = kanbanFiltered.length === 0;

    if (boardZeroMatch && !wonError && !lostError && !wonPending && !lostPending) {
      return (
        <ListState
          variant="empty"
          title={
            classificationsActive && search.trim() === ''
              ? t('sales.boardEmpty.classification.title', 'No projects match these classifications')
              : t('sales.tableEmpty.search.title', 'No projects match your search')
          }
          sub={
            classificationsActive && search.trim() === ''
              ? t('sales.boardEmpty.classification.sub', 'Clear a classification filter to see more projects.')
              : t('sales.tableEmpty.search.sub', 'Try a different name or customer.')
          }
          action={{ label: t('sales.tableEmpty.clearFilters', 'Clear filters'), onClick: clearFilters }}
        />
      );
    }

    return (
      <>
        {wonError && (
          <ListState
            variant="error"
            title={t('sales:wonError.title', "Couldn't load won projects")}
            sub={t('sales:wonError.sub', 'Something went wrong fetching won projects.')}
            onRetry={refetchWon}
          />
        )}
        {lostError && (
          <ListState
            variant="error"
            title={t('sales.lostError.title', "Couldn't load lost projects")}
            sub={t('sales.lostError.sub', 'Something went wrong fetching lost projects.')}
            onRetry={refetchLost}
          />
        )}
        <DraggableSalesBoard projects={kanbanFiltered} onOpen={onOpen} selectedStageIndex={stageIndex} pendingColumns={[...(wonPending ? ['stage-Won'] : []), ...(lostPending ? ['stage-Lost'] : [])]} />
      </>
    );
  }

  // Mobile Board/List Presentation
  if (view === 'kanban' && !isDesktop) {
    if (wonError && (scope === 'Won' || scope === 'All')) {
      return (
        <ListState
          variant="error"
          title={t('sales:wonError.title', "Couldn't load won projects")}
          sub={t('sales:wonError.sub', 'Something went wrong fetching won projects.')}
          onRetry={refetchWon}
        />
      );
    }

    if (lostError && (scope === 'Lost' || scope === 'Needs attention' || scope === 'All')) {
      return (
        <ListState
          variant="error"
          title={t('sales.lostError.title', "Couldn't load lost projects")}
          sub={t('sales.lostError.sub', 'Something went wrong fetching lost projects.')}
          onRetry={refetchLost}
        />
      );
    }

    const pendingTail = scope === 'All' && (wonPending || lostPending);
    if (filtered.length === 0 && !pendingTail) {
      return (
        <ListState
          variant="empty"
          title={
            scope === 'Won' && !narrowedWithinScope
              ? t('sales:tableEmpty.won.title', 'No won projects')
              : scope === 'Lost' && !narrowedWithinScope
                ? t('sales.tableEmpty.lost.title', 'No lost projects')
                : scope === 'Needs attention' && !narrowedWithinScope
                  ? t('sales.tableEmpty.needsAttention.title', 'No projects need attention')
                  : t('uxs24.stageEmptyTitle', 'No projects in this stage')
          }
          sub={
            scope === 'Won' && !narrowedWithinScope
              ? t('sales:tableEmpty.won.sub', 'Projects marked won will appear here.')
              : scope === 'Lost' && !narrowedWithinScope
                ? t('sales.tableEmpty.lost.sub', 'Projects marked lost will appear here.')
                : scope === 'Needs attention' && !narrowedWithinScope
                  ? t(
                      'sales.tableEmpty.needsAttention.sub',
                      'No project has been untouched for {{days}}+ days. Pipeline is active.',
                      { days: String(ATTENTION_THRESHOLD_DAYS) },
                    )
                  : t('uxs24.stageEmptyBody', 'Choose another stage or clear filters to see more projects.')
          }
          action={
            filtersActive
              ? { label: t('sales.tableEmpty.clearFilters', 'Clear filters'), onClick: clearFilters }
              : undefined
          }
        />
      );
    }

    return (
      <>
        <SalesKanbanBoard
          projects={mobileRows}
          onOpen={onOpen}
          presentation="list"
          selectedStatus={selectedStatus}
          pendingTail={pendingTail}
        />
        <PaginationFooter total={filtered.length} shown={mobileRows.length} pagination={{ page, pageSize, onPageChange: setPage,
          onPageSizeChange: (size) => { setPageSize(size); setPage(1); } }} />
      </>
    );
  }

  // Table Presentation
  if (wonError && (scope === 'Won' || scope === 'All')) {
    return (
      <ListState
        variant="error"
        title={t('sales:wonError.title', "Couldn't load won projects")}
        sub={t('sales:wonError.sub', 'Something went wrong fetching won projects.')}
        onRetry={refetchWon}
      />
    );
  }

  if (lostError && (scope === 'Lost' || scope === 'Needs attention' || scope === 'All')) {
    return (
      <ListState
        variant="error"
        title={t('sales.lostError.title', "Couldn't load lost projects")}
        sub={t('sales.lostError.sub', 'Something went wrong fetching lost projects.')}
        onRetry={refetchLost}
      />
    );
  }

  return (
    <>
      <p
        className="mb-2 px-[var(--space-content-inset)] text-sm text-muted-foreground"
        role="status"
        data-testid="pipeline-result-count"
      >
        {filtered.length === scopeCount
          ? scopeCount === 1
            ? t('sales:results.one', '{{count}} project', { count: scopeCount })
            : t('sales:results.many', '{{count}} projects', { count: scopeCount })
          : scopeCount === 1
            ? t('sales:results.showingOne', 'Showing {{shown}} of {{total}} project', {
                shown: filtered.length,
                total: scopeCount,
              })
            : t('sales:results.showing', 'Showing {{shown}} of {{total}} projects', {
                shown: filtered.length,
                total: scopeCount,
              })}
      </p>
      <DataTable<PipelineProject>
        embedded
        rows={filtered}
        columns={tableColumns}
        hiddenColumns={hiddenColumns}
        sort={sort}
        onSort={onSort}
        groupBy={groupBy}
        rowKey={(r) => r.id}
        onActivate={onOpen}
        rowLabel={(r) => `${t('sales.openRow', 'Open')} ${r.name}`}
        state={filtered.length === 0 ? 'empty' : undefined}
        emptyTitle={
          !narrowedWithinScope && scope === 'Won'
            ? t('sales:tableEmpty.won.title', 'No won projects')
            : !narrowedWithinScope && scope === 'Lost'
              ? t('sales.tableEmpty.lost.title', 'No lost projects')
              : !narrowedWithinScope && scope === 'Needs attention'
                ? t('sales.tableEmpty.needsAttention.title', 'No projects need attention')
                : t('sales.tableEmpty.search.title', 'No projects match your search')
        }
        emptySub={
          !narrowedWithinScope && scope === 'Won'
            ? t('sales:tableEmpty.won.sub', 'Projects marked won will appear here.')
            : !narrowedWithinScope && scope === 'Lost'
              ? t('sales.tableEmpty.lost.sub', 'Projects marked lost will appear here.')
              : !narrowedWithinScope && scope === 'Needs attention'
                ? t(
                    'sales.tableEmpty.needsAttention.sub',
                    'No project has been untouched for {{days}}+ days. Pipeline is active.',
                    { days: String(ATTENTION_THRESHOLD_DAYS) },
                  )
                : t('sales.tableEmpty.search.sub', 'Try a different name or customer.')
        }
        emptyAction={
          filtersActive
            ? { label: t('sales.tableEmpty.clearFilters', 'Clear filters'), onClick: clearFilters }
            : undefined
        }
        tableId="salespipeline-table"
      />
    </>
  );
};
