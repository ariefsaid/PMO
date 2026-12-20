import React from 'react';
import { useTranslation } from 'react-i18next';

/** Marks a field whose value is held by the section save bar. */
export function SettingsChangedMark({ changed }: { changed: boolean }) {
  const { t } = useTranslation('administration');
  return changed ? <p className="text-control text-muted-foreground">{t('pageSave.changed', 'Changed')}</p> : null;
}
