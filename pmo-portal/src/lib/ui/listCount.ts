import type { TFunction } from 'i18next';

/**
 * The count at the right end of a list toolbar (approved list picture): the total and its noun, or "shown of total noun"
 * while a filter narrows the list. The caller passes the noun already in the right number ("incident", "incidents").
 */
export function listCountText(t: TFunction, { shown, total, noun }: { shown: number; total: number; noun: string }): string {
  return shown === total
    ? t('common:ui.listPage.countAll', { total, noun, defaultValue: '{{total}} {{noun}}' })
    : t('common:ui.listPage.countOf', { shown, total, noun, defaultValue: '{{shown}} of {{total}} {{noun}}' });
}
