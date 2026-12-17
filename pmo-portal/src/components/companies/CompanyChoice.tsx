import React, { useMemo } from 'react';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';

export interface CompanyChoiceRow { id: string; name: string; short_name?: string | null }

export interface CompanyChoiceProps {
  label: React.ReactNode;
  id?: string;
  helper?: React.ReactNode;
  /** The companies the caller is allowed to offer, already filtered by type. The directory read traverses every page, so search is local. */
  companies: ReadonlyArray<CompanyChoiceRow>;
  value: string;
  onChange: (id: string) => void;
  noun: string;
  placeholder?: string;
  required?: boolean;
  error?: React.ReactNode;
  disabled?: boolean;
  status?: 'loading' | 'error';
  onRetry?: () => void;
}

/** ONE searchable company choice (#3560): the name leads, the short name is shown and searchable, the stored value is the company id. */
export const CompanyChoice: React.FC<CompanyChoiceProps> = ({ companies, value, onChange, status, ...rest }) => {
  const options = useMemo<ComboboxOption[]>(() => companies.map((c) => {
    const short = c.short_name && c.short_name !== c.name ? c.short_name : undefined;
    return { value: c.id, label: c.name, sub: short, searchTerms: short ? [short] : undefined, wrapLabel: true };
  }), [companies]);
  return (
    <Combobox searchSurface="company-picker" module="companies" {...rest} value={value || null} selectedOption={options.find((o) => o.value === value) ?? null}
      onChange={onChange} loadOptions={() => Promise.resolve(options)} statusOverride={status} />
  );
};
