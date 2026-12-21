import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectableTile } from '@/src/components/blocks/SelectableTile';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Button } from '@/src/components/blocks/ActionButton';
import { Badge } from '@/src/components/blocks/StatusPill';
import { cn } from '@/src/components/shadcn/cn';
import { formatNumberWhole } from '@/src/lib/format';
import { pageWindow } from '@/src/lib/ui/pageWindow';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { PAGE_SIZE_CHOICES } from '@/src/hooks/usePageSize';
import { weekLabel, type BulkController } from '../timesheets/TimesheetBulkApprove';
import type { ProcurementBulkController } from './useProcurementBulkApprove';
import type { DecisionQueueItem } from './decisionQueueItems';

export interface DecisionQueueRowProps {
  item: DecisionQueueItem;
  selected: boolean;
  onSelect: () => void;
  emphasizeWait: boolean;
  bulk?: BulkController;
  procurementBulk?: ProcurementBulkController;
}

export const DecisionQueueRow: React.FC<DecisionQueueRowProps> = ({
  item,
  selected,
  onSelect,
  emphasizeWait,
  bulk,
  procurementBulk,
}) => {
  const { t } = useTranslation();
  const ruleId = React.useId();
  const overdue = emphasizeWait && item.urgency === 'overdue';
  const ageText = item.ageDays === null
    ? '—'
    : item.ageDays === 0
      ? t('approvalInbox:row.today', 'Today')
      : t('approvalInbox:row.waitingDays', {
          count: item.ageDays,
          defaultValue_one: '{{count}} day',
          defaultValue_other: '{{count}} days',
        });

  const requesterText = item.requester
    ?? (item.kind === 'procurement' ? t('approvalInbox:row.unknownRequester', 'Unknown requester') : null);
  const metaParts = [
    requesterText,
    item.projectName && item.projectName !== requesterText ? item.projectName : null,
  ].filter(Boolean);

  const rowButton = (
    <SelectableTile
      fullWidth
      selected={selected}
      onClick={onSelect}
      data-queue-key={item.key}
      data-queue-kind={item.kind}
    >
      <div className="min-w-0">
        <div className="line-clamp-2 break-words text-sm font-medium text-foreground" title={item.title}>
          {item.title}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-control text-muted-foreground">
          <Badge data-testid="queue-row-kind">{item.kindLabel}</Badge>
          {item.code && (
            <span data-testid="queue-row-code" className="record-id">
              {item.code}
            </span>
          )}
          <span
            data-testid="queue-row-age"
            className={
              overdue
                ? 'ml-auto text-xs font-medium tabular-nums text-destructive-text'
                : 'ml-auto text-xs tabular-nums text-muted-foreground'
            }
          >
            {ageText}
          </span>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-control text-muted-foreground">
        <span data-testid="queue-row-requester" className="min-w-0 break-words">
          {metaParts.length > 0 ? metaParts.join(' · ') : '—'}
        </span>
        <span data-testid="queue-row-amount" className="ml-auto shrink-0 break-words text-right tabular-nums text-foreground">
          {item.amountLabel ?? '—'}
        </span>
      </div>
    </SelectableTile>
  );

  if (item.payload.kind === 'procurement' && procurementBulk && procurementBulk.approvableIds.has(item.payload.row.id)) {
    const row = item.payload.row;
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          checked={procurementBulk.selected.has(row.id)}
          onChange={() => procurementBulk.toggleSelected(row.id)}
          label={t('procurement:procurementBulk.rowSelect', 'Select {{title}}', { title: row.title })}
          disabled={procurementBulk.running}
        />
        {rowButton}
      </div>
    );
  }

  if (item.payload.kind === 'timesheets' && bulk && bulk.approvableIds.has(item.payload.row.id)) {
    const row = item.payload.row;
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          checked={bulk.selected.has(row.id)}
          onChange={() => bulk.toggleSelected(row.id)}
          disabled={bulk.running}
          label={t('approvals.bulk.rowSelect', "Select {{owner}}'s {{week}}", {
            owner: row.owner?.full_name ?? t('approvals.unknownOwner', 'Unknown'),
            week: weekLabel(row.week_start_date, t),
          })}
        />
        {rowButton}
      </div>
    );
  }

  if (item.kind === 'procurement' || item.kind === 'timesheets') return rowButton;

  return (
    <div className="flex items-center gap-2">
      <Checkbox
        disabled
        checked={false}
        onChange={() => undefined}
        label={t('approvalInbox:row.selectItem', 'Select {{title}}', { title: item.title })}
        describedBy={ruleId}
      />
      <div className="min-w-0 flex-1">
        {rowButton}
        <p id={ruleId} className="mt-1 px-3 text-control text-muted-foreground">
          {item.kind === 'expense'
            ? t('approvalInbox:row.reviewReceipt', 'Check each claim’s receipt separately.')
            : t('approvalInbox:row.reviewIndividually', 'Review each item separately.')}
        </p>
      </div>
    </div>
  );
};

export interface QueuePaginationProps {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  onPageChange: (page: number) => void;
  /** The rows-per-page choice. Without a handler the queue keeps its fixed size. */
  pageSize?: number;
  defaultPageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
}

export const QueuePagination: React.FC<QueuePaginationProps> = ({
  page,
  pageCount,
  from,
  to,
  total,
  onPageChange,
  pageSize,
  defaultPageSize,
  onPageSizeChange,
}) => {
  const { t } = useTranslation('approvalInbox');
  const { t: tUi } = useTranslation('ui');
  const navRef = useRef<HTMLElement | null>(null);
  // One page at the list's own size has nothing to page. A chosen size stays reachable so it can be changed back.
  if (total <= 0 || (pageCount <= 1 && (pageSize === undefined || pageSize === defaultPageSize))) return null;

  const changePage = (nextPage: number, focusActiveAfter = false) => {
    onPageChange(nextPage);
    if (focusActiveAfter) {
      requestAnimationFrame(() => {
        navRef.current?.querySelector<HTMLButtonElement>('button[aria-current="page"]')?.focus();
      });
    }
  };

  return (
    <div
      data-testid="approvals-queue-pagination"
      className="mt-3 flex flex-col gap-2 border-t border-border pt-3"
    >
      <p
        role="status"
        data-testid="approvals-queue-pagination-summary"
        className="text-xs tabular-nums text-muted-foreground"
      >
        {t('pagination.showing', 'Showing {{from}} to {{to}} of {{total}}', {
          from: formatNumberWhole(from),
          to: formatNumberWhole(to),
          total: formatNumberWhole(total),
        })}
      </p>
      {onPageSizeChange && pageSize !== undefined && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{tUi('listPage.rowsPerPage', 'Rows per page')}</span>
          <NativeSelect size="sm" value={pageSize} aria-label={tUi('listPage.rowsPerPage', 'Rows per page')} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
            {[...new Set([...PAGE_SIZE_CHOICES, pageSize])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{size}</option>)}
          </NativeSelect>
        </label>
      )}
      {pageCount > 1 && <nav
        ref={navRef}
        aria-label={t('pagination.label', 'Queue pages')}
        className="flex flex-wrap items-center gap-1"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={page <= 1}
          onClick={() => changePage(page - 1, page - 1 <= 1)}
          className="min-h-11 px-2 sm:min-h-8"
        >
          {t('pagination.previous', 'Previous')}
        </Button>
        {pageWindow(page, pageCount, 1).map((entry, index) =>
          entry === 'gap' ? (
            <span key={`gap-${index}`} aria-hidden="true" className="px-1 text-xs text-muted-foreground">
              …
            </span>
          ) : (
            <Button
              key={entry}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('pagination.page', 'Page {{page}}', { page: entry })}
              aria-current={entry === page ? 'page' : undefined}
              onClick={() => changePage(entry)}
              className={cn(
                'min-h-11 min-w-11 px-2 tabular-nums sm:min-h-8 sm:min-w-8',
                entry === page && 'bg-muted font-medium text-foreground',
              )}
            >
              {entry}
            </Button>
          ),
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={page >= pageCount}
          onClick={() => changePage(page + 1, page + 1 >= pageCount)}
          className="min-h-11 px-2 sm:min-h-8"
        >
          {t('pagination.next', 'Next')}
        </Button>
      </nav>}
    </div>
  );
};
