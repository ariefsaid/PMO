import type { TextFieldProps } from "@/src/components/blocks/fields/TextField";
import { formControlShell } from '@/src/components/shadcn/input';
import React from 'react';
import { cn } from './cn';
import { useMoneyInputMask } from './useMoneyInputMask';

// ---------------------------------------------------------------------------
// Shared form field primitives (crud-components §2.1 / §2.2). Strictly
// DESIGN.md-tokened: the `input` shell (background bg, 1px `input` border,
// `rounded-md`, 38px tall, 12px horizontal padding), the global `:focus-visible` ring,
// 14px/600 labels, the darkened-red AA error text, and
// the destructive-tinted error summary. None reinvents a native control.
//
// a11y (the single source of field accessibility): every field renders a
// visible <label htmlFor>, wires aria-required/aria-invalid/aria-describedby,
// and surfaces errors as role="alert" with a leading icon (state never by
// color alone). Read-only is rendered as a static value row by the caller, NOT
// as a greyed input — disabled here is a transient state only.
// ---------------------------------------------------------------------------

export { FieldError, FormErrorStrip, FormGrid, FormSection } from '@/src/components/blocks/form';
export type { FieldErrorProps, FormErrorStripProps, FormGridProps, FormSectionProps } from '@/src/components/blocks/form';

// eslint-disable-next-line react-refresh/only-export-components -- temporary re-export for the part moves (#3478)
export { FieldShell, formControlInvalid, compactControlShell, type FieldShellProps } from '@/src/components/blocks/form/FieldShell';
import { FieldShell, formControlInvalid } from '@/src/components/blocks/form/FieldShell';

export { FileInput, type FileInputProps } from '@/src/components/blocks/FileInput';

// ---- NumberField ----------------------------------------------------------

export interface NumberFieldProps extends Omit<TextFieldProps, 'code' | 'type'> {
  /** Leading adornment (e.g. "$"). */
  prefix?: string;
  /** Group valid money drafts using the active number locale while preserving partial decimals. */
  localeAware?: boolean;
}

/**
 * Numeric field — right-aligned, tabular figures, `inputMode="decimal"`. Kept
 * as text (not `type=number`) so formatted thousands separators survive and
 * the spinner chrome stays off (ui-ux-pro-max `number-tabular`).
 */
export const NumberField: React.FC<NumberFieldProps> = ({
  label,
  value,
  onChange,
  required,
  helper,
  error,
  fullWidth,
  hideLabel,
  prefix,
  localeAware,
  className,
  ...rest
}) => {
  const mask = useMoneyInputMask(value, onChange, !!localeAware);

  return (
    <FieldShell
      id={rest.id}
      label={label}
      required={required}
      helper={helper}
      error={error}
      fullWidth={fullWidth}
      hideLabel={hideLabel}
    >
      {(ctl) => (
        <div className="relative">
          {prefix && (
            <span
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-control text-muted-foreground"
            >
              {prefix}
            </span>
          )}
          <input
            {...rest}
            {...ctl}
            ref={mask.ref}
            name={rest.name ?? ctl.id}
            type="text"
            inputMode="decimal"
            autoComplete={rest.autoComplete ?? 'off'}
            spellCheck={rest.spellCheck ?? false}
            value={value}
            onChange={mask.onChange}
            className={cn(
              formControlShell,
              'tabular text-right',
              prefix && 'pl-6',
              error && formControlInvalid,
              className,
            )}
            // A currency CODE adornment ("IDR") is wider than a single glyph ("$"): reserve room
            // per character so a long value never runs under it (#694).
            style={prefix && prefix.length > 1 ? { paddingLeft: `${14 + prefix.length * 8}px`, ...rest.style } : rest.style}
          />
        </div>
      )}
    </FieldShell>
  );
};

// ---- FormRow / FormGrid / FormSection -------------------------------------

export { FormActions, type FormActionsProps } from '@/src/components/blocks/form/FormActions';

export { TextField, type TextFieldProps } from '@/src/components/blocks/fields/TextField';
export { TextArea, type TextAreaProps } from '@/src/components/blocks/fields/TextArea';
export { SelectField, type SelectFieldProps, type SelectOption } from '@/src/components/blocks/fields/SelectField';
