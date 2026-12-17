import React, { useEffect, useRef, useState } from 'react';
import { useInRouterContext, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { parsePageParam } from '@/src/hooks/usePageParam';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type DataTableProps } from './DataTable';

/** Page an in-memory list, optionally following its existing cursor when the next page is needed. */
type AutoPagedProps<Row> = DataTableProps<Row> & {
  pageKey?: string;
  /** A failed continuation, distinct from a failed first read. */
  loadMoreError?: { title: string; sub?: string; retryLabel?: string };
};

export function AutoPagedDataTable<Row>(props: AutoPagedProps<Row>) {
  const inRouter = useInRouterContext();
  return inRouter ? <RoutePagedTable {...props} /> : <LocalPagedTable {...props} />;
}

function RoutePagedTable<Row>({ pageKey = 'page', ...props }: AutoPagedProps<Row>) {
  const [params, setParams] = useSearchParams();
  const requestedPage = parsePageParam(params.get(pageKey) ?? '');
  const setPage = (next: number) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (next > 1) updated.set(pageKey, String(next)); else updated.delete(pageKey);
    return updated;
  });
  return <PagedTable {...props} requestedPage={requestedPage} setPage={setPage} />;
}

function LocalPagedTable<Row>(props: AutoPagedProps<Row>) {
  const [requestedPage, setPage] = useState(1);
  return <PagedTable {...props} requestedPage={requestedPage} setPage={setPage} />;
}

function PagedTable<Row>({ loadMoreError, ...props }: AutoPagedProps<Row> & { requestedPage: number; setPage: (page: number) => void }) {
  const { rows, total, hasMore = false, onLoadMore, isLoadingMore = false, requestedPage, setPage } = props;
  const { t } = useTranslation('ui');
  const [pageSize, setPageSize] = useState(50);
  const loadedPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(requestedPage, loadedPages);
  const requestedCursor = useRef('');
  const failed = Boolean(loadMoreError);
  const loadRef = useRef(onLoadMore);
  loadRef.current = onLoadMore;
  // A link to a later page follows the cursor as data arrives. A failed fetch is not retried in a loop.
  useEffect(() => {
    const key = `${requestedPage}:${rows.length}`;
    if (requestedPage > loadedPages && hasMore && !isLoadingMore && !failed && loadRef.current && requestedCursor.current !== key) {
      requestedCursor.current = key;
      loadRef.current();
    }
  }, [requestedPage, loadedPages, rows.length, hasMore, isLoadingMore, failed]);
  const changePage = (next: number) => {
    if (next > loadedPages && hasMore && onLoadMore && !isLoadingMore) {
      requestedCursor.current = `${next}:${rows.length}`;
      onLoadMore();
    }
    // Retry keeps the requested URL. A duplicate history entry would trap Back on this page.
    if (next !== requestedPage) setPage(next);
  };
  return <>
    <DataTable {...props} tableId={props.tableId} total={total ?? rows.length} paginateRows
      pagination={{ page, pageSize, allowEmpty: hasMore, pageCount: loadedPages + (hasMore ? 1 : 0), onPageChange: changePage,
        rangeLabel: hasMore && total === undefined ? (range) => t('listPage.showingLoaded', { ...range, defaultValue: 'Showing {{from}} to {{to}} of {{total}} loaded' }) : undefined,
        onPageSizeChange: (size) => { setPageSize(size); setPage(1); } }}
      footerNote={hasMore ? undefined : props.footerNote} />
    {/* Keep the pager in place as the message changes or wraps. */}
    {hasMore && (
      <div className="flex min-h-11 items-center px-3 text-control text-muted-foreground">
        {loadMoreError && onLoadMore ? (
          <ListState variant="error" quiet {...loadMoreError} retrying={isLoadingMore}
            onRetry={() => changePage(Math.max(requestedPage, loadedPages + 1))} />
        ) : (
          <span role={isLoadingMore ? "status" : undefined}>{isLoadingMore
            ? t('listPage.loadingNext', 'Loading the next page…')
            : t('listPage.moreAvailable', 'More entries are available')}</span>
        )}
      </div>
    )}
  </>;
}
