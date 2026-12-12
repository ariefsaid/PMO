import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { pageWindow } from '@/src/lib/ui/pageWindow';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { formatNumberWhole } from '@/src/lib/format';
import { NativeSelect } from '@/src/components/shadcn/native-select';

export interface PaginationState {
  /** 1-based current page. */
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  /** When the list can change its page size, offer the common choices in the footer. */
  onPageSizeChange?: (pageSize: number) => void;
  /** Pages on the server when the shown total is narrowed in the browser (a filter over one server page). */
  pageCount?: number;
  /** Label a partial loaded total without implying the server has counted all rows. */
  rangeLabel?: (range: { from: string; to: string; total: string }) => string;
}

/**
 * The shared table foot for a paged list (#843): "Showing 1–50 of 205" at the left, numbered pages with
 * Previous/Next at the right. The page itself is owned by the caller (the address), not by this control.
 */
export const PaginationFooter: React.FC<{ pagination: PaginationState; total: number; shown: number; note?: React.ReactNode }> = ({ pagination, total, shown, note }) => {
  const { t } = useTranslation(['projects', 'ui']);
  const wide = useIsDesktop();
  const { page, pageSize, onPageChange } = pagination;
  const pageCount = pagination.pageCount ?? Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null; // nothing to count: the empty message stands alone
  const from = shown === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = (page - 1) * pageSize + shown;
  // A dead end (Previous on page 1, Next on the last) wears the disabled ink, not the live one (#843).
  const dead = 'text-text-disabled disabled:text-text-disabled';
  const cell = 'min-h-11 min-w-11 px-2 sm:min-h-8 sm:min-w-8 tabular-nums';
  return (
    <div className="flex flex-col gap-2 border-t px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{t('ui:listPage.rowsPerPage', 'Rows per page')}</span>
        {pagination.onPageSizeChange ? (
          <NativeSelect size="sm" aria-label={t('ui:listPage.rowsPerPage', 'Rows per page')} value={pageSize} onChange={(event) => pagination.onPageSizeChange?.(Number(event.target.value))}>
            {[...new Set([10, 25, 50, 100, pageSize])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{size}</option>)}
          </NativeSelect>
        ) : <span className="rounded-md border px-2 py-1 tabular-nums">{pageSize}</span>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <p role="status" className="text-xs text-muted-foreground tabular-nums">
        {pagination.rangeLabel?.({ from: formatNumberWhole(from), to: formatNumberWhole(to), total: formatNumberWhole(total) }) ?? t('listPage.showingRange', { defaultValue: 'Showing {{from}}–{{to}} of {{total}}', from: formatNumberWhole(from), to: formatNumberWhole(to), total: formatNumberWhole(total) })}
      </p>
      {note && <span className="text-control text-muted-foreground">{note}</span>}
      {pageCount > 1 && (
        <nav aria-label={t('pagination.label', 'Pagination')} className="flex items-center sm:gap-1">
          <Button variant="ghost" size="sm" className={`${cell} ${page <= 1 ? dead : ''}`} disabled={page <= 1}
            aria-label={t('pagination.previousAria', 'Previous page')} onClick={() => onPageChange(page - 1)}>
            <Icon name="chev" aria-hidden className="size-3.5 rotate-180" />
          </Button>
          {pageWindow(page, pageCount, wide ? 1 : 0).map((p, i) => p === 'gap'
            ? <span key={`gap-${i}`} aria-hidden="true" className="px-1 text-muted-foreground">…</span>
            : (
              <Button key={p} variant={p === page ? 'outline' : 'ghost'} size="sm" className={cell}
                aria-label={t('pagination.page', { defaultValue: 'Page {{page}}', page: p })}
                aria-current={p === page ? 'page' : undefined} onClick={() => onPageChange(p)}>
                {p}
              </Button>
            ))}
          <Button variant="ghost" size="sm" className={`${cell} ${page >= pageCount ? dead : ''}`} disabled={page >= pageCount}
            aria-label={t('pagination.nextAria', 'Next page')} onClick={() => onPageChange(page + 1)}>
            <Icon name="chev" aria-hidden className="size-3.5" />
          </Button>
        </nav>
      )}
      </div>
    </div>
  );
};
