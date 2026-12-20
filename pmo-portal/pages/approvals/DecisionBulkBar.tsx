import React from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Button } from '@/src/components/blocks/ActionButton';

export function DecisionSelectionHeader({ eligible, selected, onSelectAll, running = false }: {
  eligible: number; selected: number; onSelectAll: () => void; running?: boolean;
}) {
  const { t } = useTranslation('approvalInbox');
  return <div className="flex min-h-11 items-center gap-3 px-2">
    <Checkbox checked={selected === 0 ? false : selected === eligible ? true : 'mixed'}
      onChange={onSelectAll} disabled={eligible === 0 || running} label={t('bulk.selectAll', 'Select all eligible items')} />
    <span className="text-control text-muted-foreground">{t('bulk.eligible', '{{count}} eligible', { count: eligible })}</span>
  </div>;
}

export function DecisionBulkBar({ count, amounts, onApprove, onClear, running }: {
  count: number; amounts: string[]; onApprove: () => void; onClear: () => void; running: boolean;
}) {
  const { t } = useTranslation('approvalInbox');
  return <div role="group" aria-label={t('bulk.label', 'Bulk approve')} className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
    <span className="text-control font-medium tabular-nums">{t('bulk.selected', '{{count}} selected', { count })}{amounts.map((amount, index) => <span key={index} className="ml-2 inline-block">{amount}</span>)}</span>
    <span className="flex-1" />
    <Button variant="outline" size="sm" disabled={running} onClick={onClear}>{t('bulk.clear', 'Clear')}</Button>
    <Button variant="primary" size="sm" disabled={running} loading={running} onClick={onApprove}>{t('bulk.approve', 'Approve {{count}} items', { count })}</Button>
  </div>;
}
