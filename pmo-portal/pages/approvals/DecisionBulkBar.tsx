import React from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Button } from '@/src/components/blocks/ActionButton';
import { SelectionActionBar } from '@/src/components/blocks/SelectionActionBar';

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

export function DecisionBulkBar({ count, amounts, hours, onApprove, onClear, running }: {
  count: number; amounts: string[]; /** Ticked timesheet hours, kept apart from the money: "22 h". */ hours?: string; onApprove: () => void; onClear: () => void; running: boolean;
}) {
  const { t } = useTranslation('approvalInbox');
  return <SelectionActionBar className="sm:flex-nowrap" label={t('bulk.label', 'Bulk approve')} summary={<>
    <span className="block whitespace-nowrap">{t('bulk.selected', '{{count}} selected', { count })}{amounts.map((amount, index) => <span key={index} className="inline-block"><span aria-hidden="true" className="mx-1.5">·</span>{amount}</span>)}{hours && <span className="inline-block">{amounts.length > 0 ? <span className="mx-1.5">{t('bulk.and', 'and')}</span> : <span aria-hidden="true" className="mx-1.5">·</span>}{hours}</span>}</span>
    <span className="block text-xs font-normal text-muted-foreground">{t('bulk.independent', 'Each item is decided on its own. A failed item does not hold the others.')}</span>
  </>}>
    <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
      <Button variant="outline" size="sm" disabled={running} onClick={onClear}>{t('bulk.clear', 'Clear')}</Button>
      <Button variant="primary" size="sm" disabled={running} loading={running} onClick={onApprove}>{t('bulk.approve', 'Approve {{count}} items', { count })}</Button>
    </div>
  </SelectionActionBar>;
}
