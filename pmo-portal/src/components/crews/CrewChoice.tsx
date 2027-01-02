import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption, type ComboboxProps } from '@/src/components/blocks/fields';
import { useCrewAvailability } from '@/src/hooks/useCrews';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { availabilityOf, availabilityState } from '@/src/lib/crewAvailability';
import { ISO_DAY } from '@/src/lib/parseDayInput';
import { AvailabilityUnknown, CrewBusy, NoPeoplePlaced } from './CrewAvailability';

export interface CrewChoiceRow { id: string; code: string; name: string }

export interface CrewChoiceProps {
  label: React.ReactNode;
  /** The crews the caller already decided to offer (live, not the excluded one). The crews read pages through every crew, so search is local. */
  crews: ReadonlyArray<CrewChoiceRow>;
  value: string;
  onChange: (id: string) => void;
  /** Set for an optional crew ("Any crew"): shows a clear button that returns ''. */
  optional?: boolean;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  helper?: React.ReactNode;
  error?: React.ReactNode;
  id?: string;
  className?: string;
  /** A small tag after the chosen crew ("Your crew"). */
  valueTag?: React.ReactNode;
  /** Show head count and free or busy, free crews first, for these days (`to` null = no end). Read while the list is open. */
  availableOn?: 'today' | { from: string; to: string | null };
}

/** ONE searchable crew choice (#3560): the name leads the code, both are searchable, the stored value is the crew id. */
export const CrewChoice: React.FC<CrewChoiceProps> = ({ availableOn, ...props }) =>
  (availableOn ? <AvailableCrewChoice {...props} availableOn={availableOn} /> : <PlainCrewChoice {...props} />);

type PlainProps = Omit<CrewChoiceProps, 'availableOn'>;
const crewOption = (c: CrewChoiceRow): ComboboxOption => ({ value: c.id, label: `${c.name} · ${c.code}`, wrapLabel: true, searchTerms: [c.code, c.name] });

const PlainCrewChoice: React.FC<PlainProps> = ({ crews, ...rest }) => {
  const options = useMemo(() => crews.map(crewOption), [crews]);
  return <CrewCombobox {...rest} options={options} loadOptions={() => Promise.resolve(options)} />;
};

const AvailableCrewChoice: React.FC<PlainProps & { availableOn: NonNullable<CrewChoiceProps['availableOn']> }> = ({ crews, availableOn, ...rest }) => {
  const { t } = useTranslation('crews');
  const today = useOrgToday();
  const [open, setOpen] = useState(false);
  // A half-filled form still gets an answer: no start reads from today, an end before the start reads the start day.
  const asked = availableOn === 'today' ? { from: today, to: today } : availableOn;
  const from = ISO_DAY.test(asked.from) ? asked.from : today;
  const to = !asked.to || !ISO_DAY.test(asked.to) ? null : asked.to < from ? from : asked.to;
  const read = useCrewAvailability(from, to, open);
  const { failed, checking, retrying, retry } = availabilityState(read);
  const all = read.data;
  const options = useMemo(() => {
    if (!all) return crews.map((c) => ({ ...crewOption(c), detail: <AvailabilityUnknown /> }));
    const rows = crews.map((c) => ({ c, a: availabilityOf(all, c.id) }));
    return [...rows.filter((r) => !r.a.busy), ...rows.filter((r) => r.a.busy)].map(({ c, a }) => ({
      ...crewOption(c),
      detail: <><CrewBusy busy={a.busy} />{' '}{a.people === 0 ? <><span className="text-muted-foreground">·</span>{' '}<NoPeoplePlaced /></>
        : <span className="text-muted-foreground">· {t('crews:availability.people', { count: a.people, defaultValue_one: '{{count}} person', defaultValue_other: '{{count}} people' })}</span>}</>,
    }));
  }, [all, crews, t]);
  // The list waits for the first answer, so its order does not change under the pointer. A failed read lists the crews at once.
  const loadOptions = useCallback(() => (checking ? new Promise<ComboboxOption[]>(() => undefined) : Promise.resolve(options)), [checking, options]);
  return (
    <CrewCombobox {...rest} options={options} loadOptions={loadOptions} onOpenChange={setOpen}
      listWarning={failed ? { text: t('crews:availability.failed', 'Availability could not be loaded. Crews are listed without it.'), retrying, onRetry: retry } : undefined} />
  );
};

const CrewCombobox: React.FC<Omit<PlainProps, 'crews'> & Pick<ComboboxProps, 'loadOptions' | 'onOpenChange' | 'listWarning'> & { options: ComboboxOption[] }> = ({ options, value, onChange, optional = false, ...rest }) => {
  return (
    <Combobox searchSurface="crew-picker" module="crews" {...rest} value={value || null} selectedOption={options.find((o) => o.value === value) ?? null}
      onChange={onChange} clearable={optional} onClear={() => onChange('')} noun="crew" />
  );
};
