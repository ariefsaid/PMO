import React from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Icon } from '@/src/components/blocks/Icon';
import { formatNumberWhole } from '@/src/lib/format';

/** One line above the queue: select all, the waiting count and the sort order. It replaces the separate count card. */
export const DecisionQueueHeader: React.FC<{
  count: number | undefined;
  eligible: number;
  selected: number;
  onSelectAll: () => void;
  showSort: boolean;
  running?: boolean;
}> = ({ count, eligible, selected, onSelectAll, showSort, running = false }) => {
  const { t } = useTranslation('approvalInbox');
  return (
    <div data-testid="approvals-waiting-summary" className="flex min-h-11 flex-nowrap items-center gap-x-2 border-b border-border px-2 pb-2 max-sm:px-1">
      {eligible > 0 && (
        <Checkbox
          checked={selected === 0 ? false : selected === eligible ? true : 'mixed'}
          onChange={onSelectAll}
          disabled={running}
          label={t('bulk.selectAll', 'Select all eligible items')}
        />
      )}
      {selected > 0 ? (
        // While rows are ticked the line says only how many: "2 of 11 selected".
        <h2 data-testid="approvals-waiting-selected" className="whitespace-nowrap text-sm font-medium text-foreground tabular-nums">
          {t('bulk.selectedOf', '{{selected}} of {{total}} selected', { selected: formatNumberWhole(selected), total: formatNumberWhole(count ?? eligible) })}
        </h2>
      ) : (
        <>
          <h2 className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap text-sm font-medium text-foreground">
            <span data-testid="approvals-waiting-count" className="tabular-nums">{count === undefined ? '—' : formatNumberWhole(count)}</span>{' '}
            <span>{t('queue.waitingShort', 'waiting')}</span>
          </h2>
          {eligible > 0 && (
            // The count of items that can be ticked stays for screen readers; the line holds the count and the sort only.
            <span className="sr-only">{t('bulk.eligible', '{{count}} eligible', { count: eligible })}</span>
          )}
        </>
      )}
      {showSort && selected === 0 && (
        <span className="ml-auto inline-flex min-w-0 shrink items-center gap-1 text-label text-muted-foreground">
          <Icon name="sort" className="size-3 shrink-0" />
          <span className="truncate">{t('sortCaption', 'Oldest waiting first, then largest')}</span>
        </span>
      )}
    </div>
  );
};
