import React from 'react';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';

/** Marks a field whose value is held by the section save bar: the library status chip, with its dot. */
export function SettingsChangedMark({ changed }: { changed: boolean }) {
  const { t } = useTranslation('administration');
  return changed ? <StatusBadge tone="info">{t('pageSave.changed', 'Changed')}</StatusBadge> : null;
}
