import React, { useMemo } from 'react';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';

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
}

/** ONE searchable crew choice (#3560): the code leads the name, both are searchable, the stored value is the crew id. */
export const CrewChoice: React.FC<CrewChoiceProps> = ({ crews, value, onChange, optional = false, ...rest }) => {
  const options = useMemo<ComboboxOption[]>(() => crews.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}`, wrapLabel: true, searchTerms: [c.code, c.name] })), [crews]);
  return (
    <Combobox searchSurface="crew-picker" module="crews" {...rest} value={value || null} selectedOption={options.find((o) => o.value === value) ?? null}
      onChange={onChange} loadOptions={() => Promise.resolve(options)} clearable={optional} onClear={() => onChange('')} noun="crew" />
  );
};
