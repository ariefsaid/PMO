import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { SelectionActionBar } from '@/src/components/blocks/SelectionActionBar';

export interface BulkBarProps {
  count: number;
  onClear: () => void;
  children?: React.ReactNode;
}

/** Replaces the list's export control while one or more visible records are selected. */
export function BulkBar({ count, onClear, children }: BulkBarProps) {
  const { t } = useTranslation();
  return (
    <SelectionActionBar label={t('finance:bulk.actions', 'Selected records')} summary={t('finance:bulk.selected', '{{count}} selected', { count })}>
      {children}
      <Button type="button" variant="ghost" onClick={onClear}>{t('finance:bulk.clear', 'Clear')}</Button>
    </SelectionActionBar>
  );
}
