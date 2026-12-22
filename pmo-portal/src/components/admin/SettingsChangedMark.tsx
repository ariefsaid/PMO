import React from 'react';
import { useTranslation } from 'react-i18next';

/** Marks a field whose value is held by the section save bar: a small dot and plain text, as drawn. */
export function SettingsChangedMark({ changed }: { changed: boolean }) {
  const { t } = useTranslation('administration');
  return changed ? <span data-slot="changed-mark" className="inline-flex items-center gap-1.5 text-label text-muted-foreground"><span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />{t('pageSave.changed', 'Changed')}</span> : null;
}
