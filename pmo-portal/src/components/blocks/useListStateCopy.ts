import { useTranslation } from 'react-i18next';

/**
 * The shared empty and no-match lines (approved list picture): the record name is the only parameter.
 * "No <record> match these filters." with "Clear all filters", and "No <record> yet.".
 */
export function useListStateCopy() {
  const { t } = useTranslation('ui');
  return {
    noMatch: (record: string) => t('listState.noMatch', { record, defaultValue: 'No {{record}} match these filters.' }),
    empty: (record: string) => t('listState.empty', { record, defaultValue: 'No {{record}} yet.' }),
    clearAll: t('listState.clearAllFilters', 'Clear all filters'),
  };
}
