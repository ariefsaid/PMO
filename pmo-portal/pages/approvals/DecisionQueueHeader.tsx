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
    <div data-testid="approvals-waiting-summary" className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-2 pb-2">
      {eligible > 0 && (
        <Checkbox
          checked={selected === 0 ? false : selected === eligible ? true : 'mixed'}
          onChange={onSelectAll}
          disabled={running}
          label={t('bulk.selectAll', 'Select all eligible items')}
        />
      )}
      <h2 className="flex min-w-0 items-baseline gap-1.5 text-sm font-medium text-foreground">
        <span data-testid="approvals-waiting-count" className="tabular-nums">{count === undefined ? '—' : formatNumberWhole(count)}</span>{' '}
        <span>{t('queue.waitingOnYou', 'waiting on your decision')}</span>
      </h2>
      {selected > 0 ? (
        <span className="text-control text-muted-foreground">
          {t('bulk.selectedOf', '{{selected}} of {{eligible}} selected', { selected: formatNumberWhole(selected), eligible: formatNumberWhole(eligible) })}
        </span>
      ) : eligible > 0 && (
        <span className="text-control text-muted-foreground">{t('bulk.eligible', '{{count}} eligible', { count: eligible })}</span>
      )}
      {showSort && (
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Icon name="sort" className="size-3" />
          {t('sortCaption', 'Oldest waiting first, then largest')}
        </span>
      )}
    </div>
  );
};
