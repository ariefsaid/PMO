import type React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { SelectField, type SelectOption } from '@/src/components/blocks/fields/SelectField';
import type { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { lookupRecovery } from '@/src/lib/lookupRecovery';

export type ProjectsRead = Pick<ReturnType<typeof useProjectPickerOptions>,
  'isPending' | 'isError' | 'isFetching' | 'isFetched' | 'refetch' | 'data'>;

/** The native project control. A selection the list cannot name keeps a truthful label while choices load,
 *  fail or omit it; retry repeats only the project read and is ignored while that read runs. */
export const ProjectSelect: React.FC<{
  id: string; label: string; noneLabel: string; value: string; onChange: (value: string) => void;
  projects: SelectOption[]; savedLabel?: string | null; read?: ProjectsRead; disabled?: boolean;
}> = ({ id, label, noneLabel, value, onChange, projects, savedLabel, read, disabled }) => {
  const { t } = useTranslation('meetings');
  const listed = projects.some((item) => item.value === value);
  const extra = !value || listed ? null : {
    value,
    label: savedLabel ?? (read?.isPending ? t('projectLookup.loadingOne', 'Loading project…') : t('projectLookup.unavailable', 'Project unavailable')),
  };
  const retry = read && lookupRecovery(read);
  const note = retry?.visible && read?.data === undefined ? (
    <span role="alert" className="flex flex-wrap items-center gap-x-2">
      {t('projectLookup.failed', 'Projects could not be loaded.')}
      <Button variant="ghost" size="sm" {...retry.button}>
        {t('projectLookup.retry', 'Retry projects')}
      </Button>
    </span>
  ) : read?.isPending ? <span role="status">{t('projectLookup.loading', 'Loading projects…')}</span> : undefined;
  return (
    <SelectField
      id={id} label={label} value={value} onChange={onChange} disabled={disabled} helper={note}
      options={[{ value: '', label: noneLabel }, ...(extra ? [extra] : []), ...projects]}
    />
  );
};
