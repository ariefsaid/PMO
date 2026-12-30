import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useProjectSearch } from '@/src/hooks/useProjectSearch';
import { useProjectIdentityById } from '@/src/hooks/useProjectIdentities';
import { useAuth } from '@/src/auth/useAuth';
import type { ProjectStatus } from '@/src/lib/db/projectTransitions';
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
  /** Only projects in these stages are searched (default: the active on-hand and internal stages). */
  statuses?: readonly ProjectStatus[];
  /** Offer every project, any stage and archived too: for a field whose original list was the whole identity list. */
  anyStage?: boolean;
  /** Keep the label for assistive tech only (a filter bar). */
  hideLabel?: boolean;
  /** On a phone, open the list in the page flow so the field below stays in view. */
  inlineOnPhone?: boolean;
  /** The 30px control, to sit beside other compact controls. */
  compact?: boolean;
  /** The chosen project's name as the closed field draws it ("Project: Name"). The open list keeps the bare names. */
  selectedLabel?: (name: string) => string;
  error?: React.ReactNode;
}

/** Searchable project picker for a growing list (#3553): the binding other forms copy. Optional "no project" via clear. */
export const ProjectSearchField: React.FC<ProjectSearchFieldProps> = ({ label, id, value, selected, onChange, noneLabel, disabled, required, statuses, anyStage, hideLabel, inlineOnPhone, compact, selectedLabel, error }) => {
  const { t } = useTranslation('meetingCreate');
  const orgId = useAuth().currentUser?.org_id;
  const search = useProjectSearch({ statuses, anyStage });
  const options = useMemo(() => search.rows.map(toOption), [search.rows]);
  // The choice just made is remembered here (per org and id), so a parent that keeps only the id never shows it blank
  // and never needs a second read to name it. It survives search text changes because it is not read from the list.
  const [remembered, setRemembered] = useState<{ orgId: string | undefined; choice: ProjectChoice } | null>(null);
  const mine = remembered && remembered.orgId === orgId && remembered.choice.id === value ? remembered.choice : null;
  const saved = value && selected && selected.id === value ? selected : null;
  const known = saved ?? mine;
  // Only a value nobody has named yet (a link or a saved record) is looked up: one bounded read of that project's name.
  const lookup = useProjectIdentityById(value || undefined, Boolean(value) && !known);
  const named = known ?? lookup.data ?? null;
  const lookupState = !value || named ? null : lookup.isError ? 'error' : lookup.data === null ? 'missing' : 'pending';
  const selectedOption: ComboboxOption | null = named ? (selectedLabel ? { ...toOption(named), label: selectedLabel(projectDisplayName(named)) } : toOption(named))
    : lookupState ? { value, label: lookupState === 'pending' ? t('projectSearch.loadingName', 'Loading project…') : lookupState === 'missing' ? t('projectSearch.missing', 'Project not available') : t('projectSearch.nameError', 'Project name not loaded') }
    : null;
  const retry = lookupState === 'error'
    ? <span role="status">{t('projectSearch.nameErrorHelp', "This project's name could not be loaded.")}{' '}
        <button type="button" disabled={lookup.isFetching} onClick={() => { if (!lookup.isFetching) void lookup.refetch(); }} className="font-semibold text-primary-text">{t('projectSearch.retry', 'Retry')}</button></span>
    : undefined;
  return (
    <Combobox searchSurface="project-picker" module="projects"
      id={id}
      label={label}
      value={value || null}
      selectedOption={selectedOption}
      onChange={(v) => { const row = search.rows.find((r) => r.id === v) ?? null; if (row) setRemembered({ orgId, choice: row }); onChange(v, row); }}
      required={required}
      hideLabel={hideLabel}
      inlineOnPhone={inlineOnPhone}
      compact={compact}
      clearable={!required}
      onClear={() => { setRemembered(null); onChange('', null); }}
      disabled={disabled}
      error={error}
      helper={retry}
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
