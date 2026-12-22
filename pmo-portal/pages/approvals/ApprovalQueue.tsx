import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectableTile } from '@/src/components/blocks/SelectableTile';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { Button } from '@/src/components/blocks/ActionButton';
import { cn } from '@/src/components/shadcn/cn';
import { formatNumberWhole } from '@/src/lib/format';
import { pageWindow } from '@/src/lib/ui/pageWindow';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { PAGE_SIZE_CHOICES } from '@/src/hooks/usePageSize';
import { weekLabel, type BulkController } from '../timesheets/TimesheetBulkApprove';
import type { ProcurementBulkController } from './useProcurementBulkApprove';
import type { DecisionQueueItem, DecisionQueueKind } from './decisionQueueItems';
import { isBulkKind } from './isBulkKind';

export interface DecisionQueueRowProps {
  item: DecisionQueueItem;
  selected: boolean;
  onSelect: () => void;
  emphasizeWait: boolean;
  bulk?: BulkController;
  procurementBulk?: ProcurementBulkController;
  /** Id of the one rule line above a single-kind view; the row then shows no rule line of its own. */
  ruleId?: string;
}

/** A flat row: the chosen one has a tint and a left accent line, the others a divider from their list. */
// The accent is a selection mark the approved picture draws on the chosen row, not a status stripe on a card.
const rowShell = (selected: boolean) => cn('relative flex items-center gap-2 pl-2', selected && 'bg-secondary/70 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary');

export const DecisionQueueRow: React.FC<DecisionQueueRowProps> = ({
  item,
  selected,
  onSelect,
  bulk,
  procurementBulk,
  ruleId: sharedRuleId,
}) => {
  const { t } = useTranslation();
  const ruleId = React.useId();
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
  const metaParts = [requesterText].filter(Boolean);

  const rowButton = (
    <SelectableTile
      fullWidth
      selected={selected}
      onClick={onSelect}
      className="rounded-none border-0 bg-transparent px-3 py-2.5 hover:border-0 hover:bg-transparent"
      data-queue-key={item.key}
      data-queue-kind={item.kind}
    >
      <div data-testid="queue-row-head" className="flex min-w-0 items-baseline justify-between gap-3">
        <span className="line-clamp-2 min-w-0 break-words text-sm font-medium text-foreground" title={item.title}>{item.title}</span>
        <span data-testid="queue-row-amount" className="shrink-0 text-right text-sm tabular-nums text-foreground">
          {item.amountLabel ?? '—'}
        </span>
      </div>
      <div data-testid="queue-row-meta" className="mt-0.5 flex min-w-0 items-baseline justify-between gap-3 text-xs text-muted-foreground">
        <span className="min-w-0 truncate" title={[metaParts.join(' · '), item.code, item.kindLabel].filter(Boolean).join(' · ')}>
          <span data-testid="queue-row-requester">{metaParts.length > 0 ? metaParts.join(' · ') : '—'}</span>
          {item.code && <>{' · '}<span data-testid="queue-row-code" className="record-id">{item.code}</span></>}
          {' · '}<span data-testid="queue-row-kind">{item.kindLabel}</span>
        </span>
        <span data-testid="queue-row-age" className="shrink-0 tabular-nums">
          {ageText}
        </span>
      </div>
    </SelectableTile>
  );

  if (item.payload.kind === 'procurement' && procurementBulk && procurementBulk.approvableIds.has(item.payload.row.id)) {
    const row = item.payload.row;
    return (
      <div className={rowShell(selected)}>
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
      <div className={rowShell(selected)}>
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

  if (isBulkKind(item.kind)) return <div className={rowShell(selected)}>{rowButton}</div>;

  const describedBy = sharedRuleId ?? ruleId;
  const rule = bulkRuleText(item.kind, t);
  return (
    <div className={rowShell(selected)}>
      <Tooltip content={rule}>
        <Checkbox
          disabled
          checked={false}
          onChange={() => undefined}
          label={t('approvalInbox:row.selectItem', 'Select {{title}}', { title: item.title })}
          describedBy={describedBy}
        />
      </Tooltip>
      {/* In the mixed queue the sentence is the box's description and tooltip only; one line above names it when one kind is filtered. */}
      {!sharedRuleId && <span id={ruleId} className="sr-only">{rule}</span>}
      <div className="min-w-0 flex-1">{rowButton}</div>
    </div>
  );
};

type RuleTranslate = (key: string, fallback: string) => string;
const bulkRuleText = (kind: DecisionQueueKind, t: RuleTranslate) => kind === 'expense'
  ? t('approvalInbox:row.reviewReceipt', 'Check each claim’s receipt separately.')
  : t('approvalInbox:row.reviewIndividually', 'Review each item separately.');

/** The one line that names the rule when the queue shows a single kind that is not decided in bulk. */
export const DecisionKindRule: React.FC<{ id: string; kind: DecisionQueueKind }> = ({ id, kind }) => {
  const { t } = useTranslation();
  return <p id={id} data-testid="decision-kind-rule" className="border-b border-border px-2 py-2 text-control text-muted-foreground">{bulkRuleText(kind, t)}</p>;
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
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-2 py-3"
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
            {PAGE_SIZE_CHOICES.map((size) => <option key={size} value={size}>{size}</option>)}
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
