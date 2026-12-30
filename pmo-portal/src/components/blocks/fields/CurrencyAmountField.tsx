import React from 'react';
import { NumberField } from './NumberField';
import { SelectField } from './SelectField';
import { Button } from '@/src/components/blocks/ActionButton';
import { supportedCurrencies, type GoverningCurrency } from '@/src/hooks/useGoverningCurrency';

/** Words the caller supplies from its own feature locale, so this shared part adds no key to `common`. */
export interface CurrencyText { loading: string; unavailable: string; retry: string; other: string; choose: string; back: string; otherLabel: string }

/**
 * An amount with its currency shown beside it as a fixed unit (the library input-group shape), never typed. Where the source has
 * not resolved the amount stays editable and the helper says why a save waits. `allowOther` adds a deliberate choice of another ISO
 * currency (a legitimate foreign rental); until one is picked nothing is saved.
 */
export const CurrencyAmountField: React.FC<{
  id?: string; label: string; value: string; onChange: (v: string) => void; governing: GoverningCurrency;
  chosen?: string | null; onChoose?: (code: string | null) => void; text: CurrencyText; onBlur?: () => void; error?: string; required?: boolean; fullWidth?: boolean; helper?: React.ReactNode;
  placeholder?: string;
  /** How the unit is written; the plain code unless the form writes its other amounts another way. */
  formatUnit?: (code: string) => string;
}> = ({ id, label, value, onChange, governing, chosen, onChoose, text, onBlur, error, required, fullWidth, helper, placeholder, formatUnit }) => {
  const unit = chosen ? chosen : governing.status === 'ready' ? governing.currency : undefined;
  const note = chosen != null ? helper : governing.status === 'loading' ? text.loading : governing.status === 'error'
    ? <span>{text.unavailable} <Button type="button" size="sm" variant="ghost" onClick={governing.retry}>{text.retry}</Button></span> : helper;
  const canOther = onChoose && governing.status === 'ready' && governing.source !== 'existing';
  return (
    <>
      <NumberField id={id} label={label} localeAware value={value} onChange={onChange} prefix={unit && formatUnit ? formatUnit(unit) : unit} placeholder={placeholder} onBlur={onBlur} error={error} required={required} fullWidth={fullWidth} helper={note} />
      {canOther && chosen == null && <Button type="button" size="sm" variant="ghost" onClick={() => onChoose('')}>{text.other}</Button>}
      {canOther && chosen != null && (
        <div className="flex flex-wrap items-end gap-2">
          <SelectField label={text.otherLabel} value={chosen} onChange={(v) => onChoose(v)}
            options={[{ value: '', label: text.choose }, ...supportedCurrencies().map((c) => ({ value: c, label: c }))]} />
          <Button type="button" size="sm" variant="ghost" onClick={() => onChoose(null)}>{text.back}</Button>
        </div>
      )}
    </>
  );
};
