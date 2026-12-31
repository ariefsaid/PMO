import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, personOption, type ComboboxOption } from '@/src/components/blocks/fields';

/** The rows a picker needs, already read by the caller: no read happens here. */
export interface CrewRow { id: string; code: string; name: string }
export interface PersonRow { id: string; name: string; code?: string | null }
interface ReadState { pending: boolean; error: boolean; retry: () => void }

const matches = (o: ComboboxOption, q: string) => {
  const needle = q.trim().toLowerCase();
  return !needle || [o.label, o.sub, ...(o.searchTerms ?? [])].some((s) => (s ?? '').toLowerCase().includes(needle));
};

/** Search over a list that is already in memory, in the same Combobox the long server lists use, so keyboard, focus and the drawer behave alike. */
function useLocalSearch(options: ComboboxOption[], read: ReadState, onOpen?: () => void) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => options.filter((o) => matches(o, query)), [options, query]);
  return { options: shown, status: read.error ? 'error' as const : read.pending ? 'loading' as const : 'ready' as const, onQueryChange: setQuery, onOpenChange: (open: boolean) => { if (open) onOpen?.(); }, onRetry: read.retry };
}

/**
 * Crew choice. "No crew" is the cleared state (empty id). A selected crew stays selected while
 * its name is being read, when that read fails, and when a settled list no longer offers it.
 */
export const CrewPicker: React.FC<{
  id?: string; value: string; onChange: (crewId: string) => void; crews: readonly CrewRow[]; read: ReadState; disabled?: boolean;
  /** Called when the list opens, for a caller that reads the crews only then. */
  onOpen?: () => void;
}> = ({ id, value, onChange, crews, read, disabled, onOpen }) => {
  const { t } = useTranslation('siteReport');
  const options = useMemo(() => crews.map((c) => ({ value: c.id, label: `${c.name} · ${c.code}`, searchTerms: [c.code, c.name] })), [crews]);
  const selectedOption = value ? options.find((option) => option.value === value) ?? {
    value,
    label: read.error
      ? t('who.crewUnavailable', 'Saved crew (could not load details)')
      : read.pending
        ? t('new.loadingCrew', 'Loading crew…')
        : t('who.crewGone', 'Saved crew (no longer on the list)'),
  } : null;
  const search = useLocalSearch(options, read, onOpen);
  return (
    <Combobox searchSurface="crew-picker" module="crews" id={id} label={t('who.crew', 'Crew')} value={value || null} selectedOption={selectedOption} disabled={disabled}
      onChange={(v) => onChange(v)} clearable onClear={() => onChange('')}
      placeholder={t('who.noCrew', 'No crew')} searchPlaceholder={t('who.crewSearch', 'Search by crew code or name')} noun="crew"
      serverSearch={search} />
  );
};

/** Person choice for a report that names no crew. The staff code and context come from the roster row already read (the shared `personOption`). */
export const PersonPicker: React.FC<{
  id?: string; label?: React.ReactNode; value: string; onChange: (personId: string) => void; people: readonly PersonRow[]; read: ReadState; disabled?: boolean; helper?: React.ReactNode;
  /** The choice is refused: the field takes the error border (the message is drawn elsewhere). */
  invalid?: boolean;
  /** Called when the list opens, for a caller that reads the people only then. */
  onOpen?: () => void;
}> = ({ id, label, value, onChange, people, read, disabled, helper, invalid, onOpen }) => {
  const { t } = useTranslation('siteReport');
  const options = useMemo(() => people.map((p) => personOption(p, t('who.unnamedPerson', 'Unnamed person'))), [people, t]);
  const gone = Boolean(value) && !read.pending && !read.error && !options.some((o) => o.value === value);
  const selectedOption = !value ? null : options.find((o) => o.value === value) ?? { value, label: gone ? t('who.personGone', 'Saved person (no longer on the list)') : t('new.loadingPeople', 'Loading people…') };
  const search = useLocalSearch(options, read, onOpen);
  return (
    <Combobox searchSurface="site-person-picker" module="people" id={id} label={label ?? t('who.person', 'Person (when no crew applies)')} value={value || null} selectedOption={selectedOption} disabled={disabled} helper={helper} error={invalid || undefined} errorElsewhere
      onChange={(v) => onChange(v)} clearable onClear={() => onChange('')}
      placeholder={t('who.noPerson', 'No person')} searchPlaceholder={t('who.personSearch', 'Search by name or staff code')} noun="person" nounPlural="people"
      serverSearch={search} />
  );
};
