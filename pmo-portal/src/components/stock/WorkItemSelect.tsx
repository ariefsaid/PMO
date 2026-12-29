import React from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox } from '@/src/components/blocks/fields';
import { useIssuableWorkItems } from '@/src/hooks/useStock';

export interface WorkItemSelectProps { projectId: string; value: string; onChange: (v: string) => void; label: string; error?: string; helper?: string; id?: string }

/** Work-item picker for one stock line; its own component so the query is keyed by the chosen project and read only where a line asks for it. */
export const WorkItemSelect: React.FC<WorkItemSelectProps> = ({ projectId, value, onChange, label, error, helper, id }) => {
  const { t } = useTranslation('stock');
  const q = useIssuableWorkItems(projectId || undefined);
  const options = (q.data ?? []).map((w) => ({ value: w.id, label: `${w.item_code} - ${w.description}`, wrapLabel: true }));
  return (
    <Combobox searchSurface="work-item-picker" module="stock"
      id={id}
      label={label}
      noun="work item"
      required
      value={value || null}
      selectedOption={options.find((o) => o.value === value) ?? null}
      onChange={onChange}
      loadOptions={() => Promise.resolve(options)}
      placeholder={q.isPending && projectId ? t('form.loading') : t('form.workItemPlaceholder')}
      disabled={!projectId}
      helper={helper}
      error={error ?? (q.isError ? t('form.loadFailed') : undefined)}
    />
  );
};
