import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useProjectSearch } from '@/src/hooks/useProjectSearch';
import { projectDisplayName, projectOptionSub, type ProjectDisplayIdentity } from '@/src/lib/projectDisplayName';

export type ProjectChoice = ProjectDisplayIdentity & { id: string; code?: string | null };

const toOption = (p: ProjectChoice): ComboboxOption => ({
  value: p.id, label: projectDisplayName(p), sub: projectOptionSub(p), wrapLabel: true,
});

export interface ProjectSearchFieldProps {
  label: React.ReactNode;
  id?: string;
  /** Saved project id, or '' for none. Only an id found by the search (or the saved `selected`) is ever reported. */
  value: string;
  /** The saved project as already loaded (a closed or archived one stays shown and keepable); no extra read. */
  selected?: ProjectChoice | null;
  /** Called with the chosen project id, or '' when cleared. */
  onChange: (projectId: string, project: ProjectChoice | null) => void;
  /** Text of the optional empty choice, shown as the placeholder and the clear label. */
  noneLabel: string;
  disabled?: boolean;
  /** A required picker has no empty choice: no clear button. */
  required?: boolean;
  error?: React.ReactNode;
}

/** Searchable project picker for a growing list (#3553): the binding other forms copy. Optional "no project" via clear. */
export const ProjectSearchField: React.FC<ProjectSearchFieldProps> = ({ label, id, value, selected, onChange, noneLabel, disabled, required, error }) => {
  const { t } = useTranslation('meetingCreate');
  const search = useProjectSearch();
  const options = useMemo(() => search.rows.map(toOption), [search.rows]);
  const selectedOption = value && selected && selected.id === value ? toOption(selected) : null;
  return (
    <Combobox
      id={id}
      label={label}
      value={value || null}
      selectedOption={selectedOption}
      onChange={(v) => onChange(v, search.rows.find((r) => r.id === v) ?? null)}
      required={required}
      clearable={!required}
      onClear={() => onChange('', null)}
      disabled={disabled}
      error={error}
      placeholder={noneLabel}
      searchPlaceholder={t('projectSearch.placeholder', 'Search by title or code')}
      noun="project"
      serverSearch={{
        options,
        status: search.status,
        onQueryChange: search.onQueryChange,
        onOpenChange: search.onOpenChange,
        onRetry: search.onRetry,
        hasMore: search.hasMore,
        onLoadMore: search.onLoadMore,
        moreLabel: t('projectSearch.more', 'Show more projects'),
        announcement: search.status === 'ready' ? t('projectSearch.found', { count: options.length, defaultValue_one: '{{count}} project found', defaultValue_other: '{{count}} projects found' }) : undefined,
      }}
    />
  );
};
